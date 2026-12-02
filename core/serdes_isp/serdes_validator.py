"""Deterministic validator for automotive SerDes, MIPI CSI-2, and I2C bring-up configs."""

from __future__ import annotations

from typing import Any

from .common import make_finding, normalize_status, round_num, sort_findings

PROTOCOL_SPECS: dict[str, dict[str, Any]] = {
    "GMSL2": {"max_forward_mbps": 6000.0, "payload_efficiency": 0.86, "max_vc_id": 15},
    "GMSL3": {"max_forward_mbps": 12000.0, "payload_efficiency": 0.90, "max_vc_id": 15},
    "FPD-Link III": {"max_forward_mbps": 4160.0, "payload_efficiency": 0.80, "max_vc_id": 15},
    "FPD-Link IV": {"max_forward_mbps": 13500.0, "payload_efficiency": 0.89, "max_vc_id": 15},
    "ASA-ML": {"max_forward_mbps": 16000.0, "payload_efficiency": 0.92, "max_vc_id": 15},
}

_PROTOCOL_ALIASES: dict[str, str] = {
    "gmsl2": "GMSL2",
    "gmsl-2": "GMSL2",
    "gmsl_2": "GMSL2",
    "gmsl3": "GMSL3",
    "gmsl-3": "GMSL3",
    "gmsl_3": "GMSL3",
    "fpd-link iii": "FPD-Link III",
    "fpd-link-iii": "FPD-Link III",
    "fpdlink3": "FPD-Link III",
    "fpd_link_iii": "FPD-Link III",
    "fpd-link iv": "FPD-Link IV",
    "fpd-link-iv": "FPD-Link IV",
    "fpdlink4": "FPD-Link IV",
    "fpd_link_iv": "FPD-Link IV",
    "asa-ml": "ASA-ML",
    "asaml": "ASA-ML",
    "asa_ml": "ASA-ML",
}

_OWNER_SERDES = "SerDes / Camera Module Hardware & Link Bring-up Team"
_OWNER_BSP = "Camera Driver / Device-Tree & CSI-2 Bring-up Team"


def normalize_protocol(raw: str | None) -> str:
    """Normalize SerDes protocol names into canonical labels."""
    if not raw:
        return "UNKNOWN"
    cleaned = raw.strip().lower()
    return _PROTOCOL_ALIASES.get(cleaned, raw.strip())


def _extract_part_info(node: Any) -> tuple[str, str | None]:
    """Return (part_name, optional_protocol) from either string or dict component."""
    if isinstance(node, dict):
        part = str(node.get("part") or node.get("name") or "Unknown")
        proto = node.get("protocol")
        return part, str(proto) if proto else None
    if isinstance(node, str):
        return node, None
    return "Unknown", None


def _parse_int_val(val: Any) -> int | None:
    """Parse int or hex string (e.g., '0xE4') for register readback checks."""
    if isinstance(val, bool):
        return None
    if isinstance(val, int):
        return val
    if isinstance(val, str):
        s = val.strip().lower()
        try:
            return int(s, 16) if s.startswith("0x") else int(s, 10)
        except ValueError:
            return None
    return None


def _extract_expected_configured(
    container: dict[str, Any], key: str
) -> tuple[int | float | None, int | float | None]:
    """Extract (expected, configured) from nested dict or flat keys."""
    value = container.get(key)
    if isinstance(value, dict):
        expected = value.get("expected")
        configured = value.get("configured", value.get("actual"))
        return expected, configured

    expected = container.get(f"expected_{key}", container.get(f"{key}_expected"))
    configured = container.get(
        f"configured_{key}", container.get(f"{key}_configured", value if expected is not None else None)
    )
    return expected, configured


def _validate_protocol_pair(
    raw_proto: str | None,
    ser_node: Any,
    des_node: Any,
    backward_compat: bool,
    findings: list[dict[str, Any]],
    *,
    allow_multi_aggregator: bool = False,
    id_prefix: str = "SERDES",
    label_prefix: str = "",
) -> dict[str, Any]:
    """Validate protocol catalog membership and serializer/deserializer pairing."""
    protocol = normalize_protocol(raw_proto)
    ser_part, ser_proto_raw = _extract_part_info(ser_node)
    des_part, des_proto_raw = _extract_part_info(des_node)

    is_multi_agg = allow_multi_aggregator and protocol.upper() in {"MULTI", "MIXED"}
    if not is_multi_agg and (protocol == "UNKNOWN" or protocol not in PROTOCOL_SPECS):
        findings.append(
            make_finding(
                finding_id=f"{id_prefix}-PROTO-001",
                domain="serdes",
                severity="WARNING",
                rule="unsupported_or_unknown_protocol",
                title=f"{label_prefix}Unrecognized SerDes link protocol".strip(),
                message=f"{label_prefix}Link protocol '{raw_proto}' is not in supported catalog {sorted(PROTOCOL_SPECS)}.",
                expected=sorted(PROTOCOL_SPECS),
                actual=raw_proto,
                recommendation="Specify a supported SerDes protocol (GMSL2, GMSL3, FPD-Link III, FPD-Link IV, ASA-ML).",
                owner=_OWNER_SERDES,
            )
        )

    ser_proto = normalize_protocol(ser_proto_raw) if ser_proto_raw else protocol
    des_proto = normalize_protocol(des_proto_raw) if des_proto_raw else protocol
    compat_pairs = {("GMSL2", "GMSL3"), ("FPD-Link III", "FPD-Link IV")}

    if not is_multi_agg and ser_proto != des_proto and not (backward_compat and (ser_proto, des_proto) in compat_pairs):
        findings.append(
            make_finding(
                finding_id=f"{id_prefix}-PROTO-002",
                domain="serdes",
                severity="CRITICAL",
                rule="serdes_protocol_mismatch",
                title=f"{label_prefix}Serializer and deserializer protocol mismatch".strip(),
                message=(
                    f"{label_prefix}Serializer '{ser_part}' uses {ser_proto}, which is incompatible with "
                    f"deserializer '{des_part}' configured for {des_proto}."
                ),
                expected=ser_proto,
                actual=des_proto,
                recommendation="Align serializer/deserializer link standard or enable supported backward-compatibility mode.",
                owner=_OWNER_SERDES,
            )
        )

    return {
        "protocol": "MULTI" if is_multi_agg else protocol,
        "serializer": ser_part,
        "deserializer": des_part,
    }


def _check_protocol_and_hardware(
    config: dict[str, Any], findings: list[dict[str, Any]], *, has_multi_links: bool = False
) -> dict[str, Any]:
    """Validate SerDes link protocol identity and serializer/deserializer compatibility."""
    raw_proto = config.get("link_protocol") or config.get("protocol")
    sensor_part, _ = _extract_part_info(config.get("sensor"))
    soc_part, _ = _extract_part_info(config.get("soc_receiver"))
    pair = _validate_protocol_pair(
        raw_proto,
        config.get("serializer"),
        config.get("deserializer"),
        bool(config.get("backward_compatible_mode", False)),
        findings,
        allow_multi_aggregator=has_multi_links,
    )
    return {
        "protocol": pair["protocol"],
        "sensor": sensor_part,
        "serializer": pair["serializer"],
        "deserializer": pair["deserializer"],
        "soc_receiver": soc_part,
    }


def _check_lanes_and_bandwidth(
    config: dict[str, Any], protocol: str, findings: list[dict[str, Any]], *, has_multi_links: bool = False
) -> dict[str, Any]:
    """Validate MIPI CSI-2 lane counts, lane rates, and aggregate bandwidth vs pixel payload."""
    csi2 = config.get("csi2", {}) if isinstance(config.get("csi2"), dict) else {}
    sensor = config.get("sensor", {}) if isinstance(config.get("sensor"), dict) else {}

    tx_lanes = int(csi2.get("tx_lanes", config.get("tx_lanes", 4)))
    rx_lanes = int(csi2.get("rx_lanes", config.get("rx_lanes", tx_lanes)))
    tx_rate = float(csi2.get("tx_lane_rate_mbps", config.get("tx_lane_rate_mbps", 1500.0)))
    rx_rate = float(csi2.get("rx_lane_rate_mbps", config.get("rx_lane_rate_mbps", tx_rate)))
    phy_type = str(csi2.get("phy_type", config.get("phy_type", "D-PHY"))).upper()

    if "protocol_overhead_factor" in csi2:
        overhead_factor = float(csi2["protocol_overhead_factor"])
    elif "protocol_overhead_factor" in config:
        overhead_factor = float(config["protocol_overhead_factor"])
    elif "protocol_overhead_pct" in csi2:
        overhead_factor = 1.0 + float(csi2["protocol_overhead_pct"]) / 100.0
    else:
        overhead_factor = 1.20

    if tx_lanes != rx_lanes:
        findings.append(
            make_finding(
                finding_id="SERDES-CSI-001",
                domain="serdes",
                severity="CRITICAL",
                rule="csi_lane_count_mismatch",
                title="MIPI CSI-2 TX/RX lane count mismatch",
                message=(
                    f"Deserializer CSI-2 TX outputs {tx_lanes} lanes, while SoC receiver "
                    f"is configured for {rx_lanes} lanes."
                ),
                expected=tx_lanes,
                actual=rx_lanes,
                recommendation="Match SoC Device-Tree `bus-width`/`num-lanes` to deserializer CSI-2 TX lane count.",
                owner=_OWNER_BSP,
            )
        )

    valid_lanes = {1, 2, 4, 8}
    if tx_lanes not in valid_lanes or rx_lanes not in valid_lanes:
        findings.append(
            make_finding(
                finding_id="SERDES-CSI-002",
                domain="serdes",
                severity="CRITICAL",
                rule="invalid_csi_lane_count",
                title="Non-standard MIPI CSI-2 lane count",
                message=f"CSI-2 lane configuration (TX={tx_lanes}, RX={rx_lanes}) must be in {sorted(valid_lanes)}.",
                expected=sorted(valid_lanes),
                actual={"tx_lanes": tx_lanes, "rx_lanes": rx_lanes},
                recommendation="Configure standard 1, 2, 4, or 8 CSI-2 lanes on both deserializer and SoC.",
                owner=_OWNER_BSP,
            )
        )

    rate_tolerance = max(1.0, tx_rate * 0.01)
    if abs(tx_rate - rx_rate) > rate_tolerance:
        findings.append(
            make_finding(
                finding_id="SERDES-CSI-003",
                domain="serdes",
                severity="CRITICAL",
                rule="csi_lane_rate_mismatch",
                title="MIPI CSI-2 TX/RX lane rate mismatch",
                message=(
                    f"Deserializer CSI-2 TX lane rate ({tx_rate:.1f} Mbps) does not match "
                    f"SoC RX lane rate ({rx_rate:.1f} Mbps)."
                ),
                expected=tx_rate,
                actual=rx_rate,
                recommendation="Synchronize D-PHY/C-PHY lane Mbps settings across deserializer PLL and SoC CSI-2 PHY.",
                owner=_OWNER_BSP,
            )
        )

    streams = csi2.get("virtual_channels") or csi2.get("streams") or config.get("virtual_channels") or []
    raw_pixel_rate_mbps = 0.0
    if isinstance(streams, list) and streams:
        for stream in streams:
            if not isinstance(stream, dict):
                continue
            if "pixel_rate_mbps" in stream:
                raw_pixel_rate_mbps += float(stream["pixel_rate_mbps"])
            elif all(k in stream for k in ("width", "height", "fps", "bpp")):
                raw_pixel_rate_mbps += (
                    float(stream["width"]) * float(stream["height"]) * float(stream["fps"]) * float(stream["bpp"])
                ) / 1_000_000.0

    if raw_pixel_rate_mbps == 0.0:
        if "pixel_rate_mbps" in sensor:
            raw_pixel_rate_mbps = float(sensor["pixel_rate_mbps"])
        elif "pixel_rate_mbps" in config:
            raw_pixel_rate_mbps = float(config["pixel_rate_mbps"])
        elif all(k in sensor for k in ("width", "height", "fps", "bpp")):
            raw_pixel_rate_mbps = (
                float(sensor["width"]) * float(sensor["height"]) * float(sensor["fps"]) * float(sensor["bpp"])
            ) / 1_000_000.0

    required_csi_bw = raw_pixel_rate_mbps * overhead_factor
    eff_lanes = min(tx_lanes, rx_lanes)
    eff_rate = min(tx_rate, rx_rate)
    cphy_factor = 2.28 if "C-PHY" in phy_type or "CPHY" in phy_type else 1.0
    aggregate_csi_bw = eff_lanes * eff_rate * cphy_factor
    utilization_pct = (required_csi_bw / aggregate_csi_bw * 100.0) if aggregate_csi_bw > 0 else 0.0

    if required_csi_bw > 0 and required_csi_bw > aggregate_csi_bw:
        findings.append(
            make_finding(
                finding_id="SERDES-BW-001",
                domain="serdes",
                severity="CRITICAL",
                rule="csi_bandwidth_oversubscribed",
                title="CSI-2 aggregate link bandwidth exceeded",
                message=(
                    f"Required CSI-2 bandwidth ({required_csi_bw:.1f} Mbps incl. {overhead_factor:.2f}x overhead) "
                    f"exceeds aggregate link capacity ({aggregate_csi_bw:.1f} Mbps across {eff_lanes}x{eff_rate:.0f} Mbps)."
                ),
                expected=f"<= {aggregate_csi_bw:.1f} Mbps",
                actual=f"{required_csi_bw:.1f} Mbps ({utilization_pct:.1f}%)",
                recommendation="Increase CSI-2 lane rate or lane count, reduce frame rate/BPP, or enable sensor compression.",
                owner=_OWNER_SERDES,
            )
        )
    elif required_csi_bw > 0 and utilization_pct > 90.0:
        findings.append(
            make_finding(
                finding_id="SERDES-BW-002",
                domain="serdes",
                severity="WARNING",
                rule="csi_bandwidth_low_headroom",
                title="Low MIPI CSI-2 bandwidth headroom",
                message=(
                    f"CSI-2 link utilization is {utilization_pct:.1f}% "
                    f"({required_csi_bw:.1f} / {aggregate_csi_bw:.1f} Mbps), leaving <10% blanking margin."
                ),
                expected="<= 90.0% utilization",
                actual=f"{utilization_pct:.1f}%",
                recommendation="Increase CSI-2 lane speed to maintain >=10% blanking and jitter margin.",
                owner=_OWNER_SERDES,
            )
        )

    serdes_rate_mbps = config.get("serdes_link_rate_mbps")
    if serdes_rate_mbps is None and config.get("serdes_link_rate_gbps") is not None:
        serdes_rate_mbps = float(config["serdes_link_rate_gbps"]) * 1000.0
    if not has_multi_links and serdes_rate_mbps is not None and raw_pixel_rate_mbps > 0:
        spec = PROTOCOL_SPECS.get(protocol, {"payload_efficiency": 0.85})
        eff_serdes_mbps = float(serdes_rate_mbps) * float(spec["payload_efficiency"])
        if raw_pixel_rate_mbps > eff_serdes_mbps:
            findings.append(
                make_finding(
                    finding_id="SERDES-BW-003",
                    domain="serdes",
                    severity="CRITICAL",
                    rule="serdes_forward_bandwidth_exceeded",
                    title="SerDes forward-channel bandwidth exceeded",
                    message=(
                        f"Sensor pixel payload ({raw_pixel_rate_mbps:.1f} Mbps) exceeds effective {protocol} "
                        f"forward-channel capacity ({eff_serdes_mbps:.1f} Mbps)."
                    ),
                    expected=f"<= {eff_serdes_mbps:.1f} Mbps",
                    actual=f"{raw_pixel_rate_mbps:.1f} Mbps",
                    recommendation="Step up SerDes forward link gear/rate or reduce sensor pixel throughput.",
                    owner=_OWNER_SERDES,
                )
            )

    return {
        "phy_type": phy_type,
        "tx_lanes": tx_lanes,
        "rx_lanes": rx_lanes,
        "tx_lane_rate_mbps": round_num(tx_rate, 1),
        "rx_lane_rate_mbps": round_num(rx_rate, 1),
        "raw_pixel_rate_mbps": round_num(raw_pixel_rate_mbps, 2),
        "required_bandwidth_mbps": round_num(required_csi_bw, 2),
        "aggregate_bandwidth_mbps": round_num(aggregate_csi_bw, 2),
        "bandwidth_utilization_pct": round_num(utilization_pct, 1),
    }


def _check_virtual_channels(config: dict[str, Any], protocol: str, findings: list[dict[str, Any]]) -> dict[str, Any]:
    """Validate MIPI CSI-2 virtual channel (vc_id) range, TX->RX mapping, and collisions."""
    csi2 = config.get("csi2", {}) if isinstance(config.get("csi2"), dict) else {}
    max_vc = int(csi2.get("max_vc_id", PROTOCOL_SPECS.get(protocol, {}).get("max_vc_id", 15)))
    raw_streams = csi2.get("virtual_channels") or csi2.get("streams") or config.get("virtual_channels")

    streams: list[dict[str, Any]] = []
    if isinstance(raw_streams, list) and raw_streams:
        streams = [s for s in raw_streams if isinstance(s, dict)]
    elif any(k in csi2 or k in config for k in ("vc_id", "tx_vc_id", "rx_vc_id")):
        streams = [
            {
                "stream_id": "primary",
                "csi_port": csi2.get("csi_port", config.get("csi_port", "CSI0")),
                "tx_vc_id": csi2.get("tx_vc_id", csi2.get("vc_id", config.get("tx_vc_id", config.get("vc_id", 0)))),
                "rx_vc_id": csi2.get("rx_vc_id", config.get("rx_vc_id")),
            }
        ]

    seen_ports: dict[tuple[str, int], list[str]] = {}
    vc_collisions = 0
    vc_mismatches = 0

    for idx, stream in enumerate(streams):
        label = str(stream.get("stream_id") or stream.get("name") or f"stream_{idx}")
        port = str(stream.get("csi_port") or "CSI0")
        tx_vc = stream.get("tx_vc_id", stream.get("vc_id", stream.get("expected_vc_id")))
        rx_vc = stream.get("rx_vc_id", stream.get("configured_vc_id"))

        for role, vc_val in (("TX", tx_vc), ("RX", rx_vc)):
            if vc_val is not None and (int(vc_val) < 0 or int(vc_val) > max_vc):
                findings.append(
                    make_finding(
                        finding_id=f"SERDES-VC-RANGE-{idx}",
                        domain="serdes",
                        severity="CRITICAL",
                        rule="vc_id_out_of_range",
                        title="CSI-2 virtual channel ID out of range",
                        message=f"Stream '{label}' {role} vc_id={vc_val} exceeds allowed range [0, {max_vc}].",
                        expected=f"0..{max_vc}",
                        actual=vc_val,
                        recommendation="Assign valid CSI-2 virtual channel ID within hardware capabilities.",
                        owner=_OWNER_BSP,
                    )
                )

        if tx_vc is not None and rx_vc is not None and int(tx_vc) != int(rx_vc):
            vc_mismatches += 1
            findings.append(
                make_finding(
                    finding_id=f"SERDES-VC-MAP-{idx}",
                    domain="serdes",
                    severity="CRITICAL",
                    rule="vc_id_mapping_mismatch",
                    title="CSI-2 virtual channel mapping mismatch",
                    message=(
                        f"Stream '{label}' on {port} maps TX vc_id={tx_vc}, but SoC receiver "
                        f"expects/configures RX vc_id={rx_vc}."
                    ),
                    expected=int(tx_vc),
                    actual=int(rx_vc),
                    recommendation="Align deserializer VC routing registers with SoC V4L2/CSI-2 stream `vc-id`.",
                    owner=_OWNER_BSP,
                )
            )

        effective_vc = tx_vc if tx_vc is not None else rx_vc
        if effective_vc is not None:
            key = (port, int(effective_vc))
            seen_ports.setdefault(key, []).append(label)

    for (port, vc_id), owners in sorted(seen_ports.items()):
        if len(owners) > 1:
            vc_collisions += 1
            findings.append(
                make_finding(
                    finding_id=f"SERDES-VC-COL-{port}-{vc_id}",
                    domain="serdes",
                    severity="CRITICAL",
                    rule="vc_id_collision",
                    title="MIPI CSI-2 virtual channel collision",
                    message=(
                        f"Multiple streams ({', '.join(owners)}) share vc_id={vc_id} on CSI port '{port}', "
                        f"causing frame interleaving corruption."
                    ),
                    expected="Unique vc_id per stream on same CSI-2 port",
                    actual={"csi_port": port, "vc_id": vc_id, "streams": owners},
                    recommendation="Remap colliding streams to distinct CSI-2 virtual channels (VC0..VC3+) in deserializer.",
                    owner=_OWNER_SERDES,
                )
            )

    return {
        "vc_count": len(streams),
        "vc_collisions": vc_collisions,
        "vc_mismatches": vc_mismatches,
    }


def _check_embedded_metadata(config: dict[str, Any], findings: list[dict[str, Any]]) -> dict[str, Any]:
    """Validate embedded metadata lines and byte offset against expected sensor framing."""
    csi2 = config.get("csi2", {}) if isinstance(config.get("csi2"), dict) else {}
    meta = config.get("embedded_metadata") or config.get("metadata") or csi2.get("embedded_metadata") or config
    if not isinstance(meta, dict):
        meta = {}

    metrics: dict[str, Any] = {}
    checks = (
        ("embedded_lines_top", "SERDES-META-001", "Embedded top metadata line count mismatch"),
        ("embedded_lines_bottom", "SERDES-META-002", "Embedded bottom metadata line count mismatch"),
        ("metadata_offset_bytes", "SERDES-META-003", "Embedded metadata byte offset mismatch"),
    )

    for field, fid, title in checks:
        expected, configured = _extract_expected_configured(meta, field)
        if expected is None or configured is None:
            csi_exp, csi_cfg = _extract_expected_configured(csi2, field)
            if expected is None:
                expected = csi_exp
            if configured is None:
                configured = csi_cfg
        metrics[f"{field}_expected"] = expected
        metrics[f"{field}_configured"] = configured
        if expected is not None and configured is not None and expected != configured:
            findings.append(
                make_finding(
                    finding_id=fid,
                    domain="serdes",
                    severity="CRITICAL",
                    rule=f"{field}_mismatch",
                    title=title,
                    message=(
                        f"{field} configured as {configured}, but sensor framing requires {expected}; "
                        f"causes ISP metadata parser misalignment or corrupted active pixel start."
                    ),
                    expected=expected,
                    actual=configured,
                    recommendation=f"Update SoC/V4L2 and deserializer framing config so {field} == {expected}.",
                    owner=_OWNER_BSP,
                )
            )
    return metrics


def _check_i2c_and_power(
    config: dict[str, Any],
    findings: list[dict[str, Any]],
    *,
    id_prefix: str = "SERDES",
    label_prefix: str = "",
) -> dict[str, Any]:
    """Validate reset-to-I2C delay, I2C clock frequency, soft-reset sleep, power rails, and registers."""
    i2c = config.get("i2c") or config.get("i2c_init") or config
    if not isinstance(i2c, dict):
        i2c = {}

    reset_to_i2c = i2c.get("reset_to_i2c_ms", config.get("reset_to_i2c_ms"))
    min_boot_delay = i2c.get("min_boot_delay_ms", config.get("min_boot_delay_ms"))
    i2c_freq = i2c.get("i2c_freq_khz", config.get("i2c_freq_khz"))
    max_i2c_freq = i2c.get("max_i2c_freq_khz", config.get("max_i2c_freq_khz"))

    if reset_to_i2c is not None and min_boot_delay is not None and float(reset_to_i2c) < float(min_boot_delay):
        findings.append(
            make_finding(
                finding_id=f"{id_prefix}-I2C-001",
                domain="serdes",
                severity="CRITICAL",
                rule="reset_to_i2c_boot_delay_violation",
                title=f"{label_prefix}I2C accessed before SerDes/sensor boot delay elapsed",
                message=(
                    f"{label_prefix}First I2C transaction issued at {float(reset_to_i2c):.2f} ms after reset de-assertion, "
                    f"violating minimum boot/PLL lock time of {float(min_boot_delay):.2f} ms."
                ),
                expected=f">= {float(min_boot_delay):.2f} ms",
                actual=f"{float(reset_to_i2c):.2f} ms",
                recommendation=f"Insert >= {float(min_boot_delay):.1f} ms delay after PWDNB/RESETB high before I2C init.",
                owner=_OWNER_BSP,
            )
        )

    if i2c_freq is not None and max_i2c_freq is not None and float(i2c_freq) > float(max_i2c_freq):
        findings.append(
            make_finding(
                finding_id=f"{id_prefix}-I2C-002",
                domain="serdes",
                severity="CRITICAL",
                rule="i2c_frequency_exceeded",
                title=f"{label_prefix}I2C bus frequency exceeds slave/tunnel maximum",
                message=(
                    f"{label_prefix}I2C bus configured at {float(i2c_freq):.0f} kHz, exceeding max supported "
                    f"{float(max_i2c_freq):.0f} kHz across SerDes control channel."
                ),
                expected=f"<= {float(max_i2c_freq):.0f} kHz",
                actual=f"{float(i2c_freq):.0f} kHz",
                recommendation=f"Lower I2C controller clock to <= {float(max_i2c_freq):.0f} kHz in Device Tree.",
                owner=_OWNER_BSP,
            )
        )

    seq = i2c.get("init_sequence") or i2c.get("i2c_init_sequence") or config.get("i2c_init_sequence") or []
    missing_reset_sleeps = 0
    if isinstance(seq, list):
        for idx, step in enumerate(seq):
            if not isinstance(step, dict):
                continue
            op = str(step.get("op") or step.get("type") or "").lower()
            comment = str(step.get("comment") or step.get("description") or "").lower()
            is_soft_reset = bool(step.get("is_soft_reset", False)) or op == "soft_reset" or "soft reset" in comment
            if not is_soft_reset:
                continue

            min_sleep = float(step.get("min_post_reset_sleep_ms", 1.0))
            inline_sleep = step.get("sleep_ms")
            accumulated_sleep = float(inline_sleep) if inline_sleep is not None else 0.0
            has_sleep_field = inline_sleep is not None
            has_following_ops = False

            for next_step in seq[idx + 1 :]:
                if not isinstance(next_step, dict):
                    continue
                next_op = str(next_step.get("op") or next_step.get("type") or "").lower()
                if next_op in ("sleep", "delay", "wait"):
                    has_sleep_field = True
                    accumulated_sleep += float(next_step.get("sleep_ms", next_step.get("delay_ms", 0.0)))
                else:
                    has_following_ops = True
                    break

            if (not has_sleep_field and (has_following_ops or inline_sleep is None)) or accumulated_sleep < min_sleep:
                missing_reset_sleeps += 1
                findings.append(
                    make_finding(
                        finding_id=f"{id_prefix}-I2C-RESET-{idx}",
                        domain="serdes",
                        severity="CRITICAL",
                        rule="missing_post_soft_reset_sleep",
                        title=f"{label_prefix}Missing or insufficient post-soft-reset I2C sleep",
                        message=(
                            f"{label_prefix}Soft-reset step #{idx} ({step.get('device', 'device')} reg {step.get('reg', 'N/A')}) "
                            f"has {accumulated_sleep:.2f} ms post-reset sleep (requires >= {min_sleep:.2f} ms) before continuing init."
                        ),
                        expected=f"sleep_ms >= {min_sleep:.2f} ms",
                        actual=f"{accumulated_sleep:.2f} ms",
                        recommendation="Add explicit post-soft-reset delay (`sleep_ms`) before subsequent I2C register writes.",
                        owner=_OWNER_BSP,
                    )
                )

    rails = config.get("power_rails") or i2c.get("power_rails") or []
    power_violations = 0
    if isinstance(rails, list) and rails:
        dict_rails = [r for r in rails if isinstance(r, dict)]
        expected_order_list = config.get("expected_rail_order")

        # Check explicit order_expected vs order_actual or turn_on_ms ordering
        for r in dict_rails:
            name = str(r.get("rail") or r.get("name") or "unknown_rail")
            ord_exp = r.get("order_expected")
            ord_act = r.get("order_actual")
            if ord_exp is not None and ord_act is not None and int(ord_exp) != int(ord_act):
                power_violations += 1
                findings.append(
                    make_finding(
                        finding_id=f"{id_prefix}-PWR-ORD-{name}",
                        domain="serdes",
                        severity="CRITICAL",
                        rule="power_rail_order_violation",
                        title=f"{label_prefix}Power-rail sequencing order violation",
                        message=f"{label_prefix}Rail '{name}' energized at sequence slot {ord_act}, expected slot {ord_exp}.",
                        expected=f"order {ord_exp}",
                        actual=f"order {ord_act}",
                        recommendation="Reprogram PMIC/GPIO power-up sequencer to match sensor & SerDes datasheet rail order.",
                        owner=_OWNER_SERDES,
                    )
                )

        if any("turn_on_ms" in r for r in dict_rails):
            ordered_by_time = sorted(dict_rails, key=lambda r: float(r.get("turn_on_ms", 0.0)))
            if expected_order_list:
                actual_names = [str(r.get("rail") or r.get("name")) for r in ordered_by_time]
                if actual_names != list(expected_order_list):
                    power_violations += 1
                    findings.append(
                        make_finding(
                            finding_id=f"{id_prefix}-PWR-ORD-LIST",
                            domain="serdes",
                            severity="CRITICAL",
                            rule="power_rail_order_violation",
                            title=f"{label_prefix}Power-rail turn-on timestamp order violation",
                            message=f"{label_prefix}Actual rail turn-on order {actual_names} violates expected {list(expected_order_list)}.",
                            expected=list(expected_order_list),
                            actual=actual_names,
                            recommendation="Adjust PMIC rail enable delays so rails rise in datasheet order.",
                            owner=_OWNER_SERDES,
                        )
                    )
            elif all("order_expected" in r for r in ordered_by_time):
                expected_sorted = sorted(dict_rails, key=lambda r: int(r["order_expected"]))
                if [r.get("rail") for r in ordered_by_time] != [r.get("rail") for r in expected_sorted]:
                    if power_violations == 0:
                        power_violations += 1
                        findings.append(
                            make_finding(
                                finding_id=f"{id_prefix}-PWR-ORD-TIME",
                                domain="serdes",
                                severity="CRITICAL",
                                rule="power_rail_order_violation",
                                title=f"{label_prefix}Power-rail timestamp sequence mismatch",
                                message=f"{label_prefix}Measured rail `turn_on_ms` timestamps do not follow `order_expected`.",
                                expected=[r.get("rail") for r in expected_sorted],
                                actual=[r.get("rail") for r in ordered_by_time],
                                recommendation="Correct PMIC timing delays so each rail powers up in `order_expected` sequence.",
                                owner=_OWNER_SERDES,
                            )
                        )

            for i in range(1, len(ordered_by_time)):
                prev_r = ordered_by_time[i - 1]
                curr_r = ordered_by_time[i]
                gap_ms = float(curr_r.get("turn_on_ms", 0.0)) - float(prev_r.get("turn_on_ms", 0.0))
                min_gap = float(curr_r.get("min_gap_after_prev_ms", curr_r.get("min_gap_ms", 0.0)))
                if gap_ms < min_gap:
                    power_violations += 1
                    curr_name = str(curr_r.get("rail") or curr_r.get("name"))
                    prev_name = str(prev_r.get("rail") or prev_r.get("name"))
                    findings.append(
                        make_finding(
                            finding_id=f"{id_prefix}-PWR-GAP-{curr_name}",
                            domain="serdes",
                            severity="CRITICAL",
                            rule="power_rail_gap_violation",
                            title=f"{label_prefix}Insufficient inter-rail power-up delay",
                            message=(
                                f"{label_prefix}Delay between '{prev_name}' and '{curr_name}' is {gap_ms:.2f} ms, "
                                f"below minimum required gap of {min_gap:.2f} ms."
                            ),
                            expected=f">= {min_gap:.2f} ms",
                            actual=f"{gap_ms:.2f} ms",
                            recommendation=f"Increase power-on stagger between {prev_name} and {curr_name} to >= {min_gap:.2f} ms.",
                            owner=_OWNER_SERDES,
                        )
                    )

    readbacks = config.get("register_readbacks") or i2c.get("register_readbacks") or []
    reg_mismatches = 0
    if isinstance(readbacks, list):
        for idx, entry in enumerate(readbacks):
            if not isinstance(entry, dict):
                continue
            exp_raw = entry.get("expected")
            act_raw = entry.get("actual")
            mask_raw = entry.get("mask")
            if exp_raw is None or act_raw is None:
                continue
            exp_int = _parse_int_val(exp_raw)
            act_int = _parse_int_val(act_raw)
            mask_int = _parse_int_val(mask_raw) if mask_raw is not None else None
            if exp_int is not None and act_int is not None:
                if mask_int is not None:
                    mismatch = (exp_int & mask_int) != (act_int & mask_int)
                else:
                    mismatch = exp_int != act_int
            else:
                mismatch = str(exp_raw).strip().lower() != str(act_raw).strip().lower()

            if mismatch:
                reg_mismatches += 1
                dev = str(entry.get("device") or "SerDes")
                reg = str(entry.get("reg") or f"reg_{idx}")
                name = str(entry.get("name") or reg)
                findings.append(
                    make_finding(
                        finding_id=f"{id_prefix}-REG-{idx}",
                        domain="serdes",
                        severity="CRITICAL",
                        rule="register_readback_diff",
                        title=f"{label_prefix}SerDes/Sensor register readback mismatch",
                        message=f"{label_prefix}{dev} {name} ({reg}) readback '{act_raw}' does not match expected '{exp_raw}'.",
                        expected=exp_raw,
                        actual=act_raw,
                        recommendation=f"Verify I2C write ACK and reset sequencing for {dev} register {reg} ({name}).",
                        owner=_OWNER_BSP,
                    )
                )

    return {
        "reset_to_i2c_ms": float(reset_to_i2c) if reset_to_i2c is not None else None,
        "min_boot_delay_ms": float(min_boot_delay) if min_boot_delay is not None else None,
        "i2c_freq_khz": float(i2c_freq) if i2c_freq is not None else None,
        "max_i2c_freq_khz": float(max_i2c_freq) if max_i2c_freq is not None else None,
        "missing_post_reset_sleeps": missing_reset_sleeps,
        "power_rail_violations": power_violations,
        "register_mismatches": reg_mismatches,
    }


def _check_link_margin_and_thermal(
    config: dict[str, Any],
    findings: list[dict[str, Any]],
    *,
    id_prefix: str = "SERDES",
    label_prefix: str = "",
) -> dict[str, Any]:
    """Validate SerDes link margin (dB), thermal soak levels, and AEQ lock stability."""
    health = config.get("link_health") or config
    if not isinstance(health, dict):
        health = {}

    link_margin_db = health.get("link_margin_db", config.get("link_margin_db"))
    temperature_c = health.get("temperature_c", config.get("temperature_c"))
    thermal_warn_c = float(health.get("thermal_warn_c", 95.0))
    aeq_locked = health.get("aeq_locked", config.get("aeq_locked"))
    aeq_oscillation = bool(health.get("aeq_oscillation", config.get("aeq_oscillation", False)))
    aeq_retrain_count = health.get("aeq_retrain_count", config.get("aeq_retrain_count"))
    link_locked = health.get("link_locked", config.get("link_locked", True))

    if link_locked is False:
        findings.append(
            make_finding(
                finding_id=f"{id_prefix}-LINK-003",
                domain="serdes",
                severity="CRITICAL",
                rule="serdes_link_unlocked",
                title=f"{label_prefix}SerDes physical link lock lost",
                message=f"{label_prefix}Deserializer LOCK pin/register reports unlocked state on forward channel.",
                expected=True,
                actual=False,
                recommendation="Inspect coaxial/STP harness impedance, PoC filter inductor, and SerDes link lock registers.",
                owner=_OWNER_SERDES,
            )
        )

    if link_margin_db is not None:
        margin = float(link_margin_db)
        if margin < 3.0:
            findings.append(
                make_finding(
                    finding_id=f"{id_prefix}-LINK-001",
                    domain="serdes",
                    severity="CRITICAL",
                    rule="link_margin_critical",
                    title=f"{label_prefix}Critical SerDes eye/link margin collapse",
                    message=(
                        f"{label_prefix}Measured SerDes link margin is {margin:.1f} dB, below the 3.0 dB CRITICAL floor "
                        f"for bit-error-free automotive operation."
                    ),
                    expected=">= 5.0 dB (>= 3.0 dB hard floor)",
                    actual=f"{margin:.1f} dB",
                    recommendation=(
                        "Audit coax/connector insertion loss at temperature, tune pre-emphasis/AEQ settings, "
                        "and check PoC power ripple."
                    ),
                    owner=_OWNER_SERDES,
                )
            )
        elif margin < 5.0:
            findings.append(
                make_finding(
                    finding_id=f"{id_prefix}-LINK-002",
                    domain="serdes",
                    severity="WARNING",
                    rule="link_margin_warning",
                    title=f"{label_prefix}Degraded SerDes link margin warning",
                    message=f"{label_prefix}SerDes link margin is {margin:.1f} dB (< 5.0 dB automotive production target).",
                    expected=">= 5.0 dB",
                    actual=f"{margin:.1f} dB",
                    recommendation="Characterize channel insertion loss and margin over full -40C..105C thermal sweep.",
                    owner=_OWNER_SERDES,
                )
            )

    if temperature_c is not None and float(temperature_c) >= thermal_warn_c:
        temp_val = float(temperature_c)
        findings.append(
            make_finding(
                finding_id=f"{id_prefix}-THERM-001",
                domain="serdes",
                severity="WARNING",
                rule="thermal_soak_warning",
                title=f"{label_prefix}Elevated SerDes/camera thermal soak temperature",
                message=(
                    f"{label_prefix}Module operating at {temp_val:.1f} C (>= {thermal_warn_c:.1f} C warning threshold), "
                    f"increasing cable attenuation and serializer jitter."
                ),
                expected=f"< {thermal_warn_c:.1f} C",
                actual=f"{temp_val:.1f} C",
                recommendation="Verify thermal dissipation path and validate AEQ tracking across 105C soak.",
                owner=_OWNER_SERDES,
            )
        )

    if aeq_oscillation or aeq_locked is False or (aeq_retrain_count is not None and int(aeq_retrain_count) > 2):
        findings.append(
            make_finding(
                finding_id=f"{id_prefix}-AEQ-001",
                domain="serdes",
                severity="WARNING",
                rule="aeq_lock_instability",
                title=f"{label_prefix}Adaptive equalizer (AEQ) oscillation / lock warning",
                message=(
                    f"{label_prefix}AEQ state unstable (aeq_locked={aeq_locked}, aeq_oscillation={aeq_oscillation}, "
                    f"retrains={aeq_retrain_count}), inducing periodic bit errors."
                ),
                expected="aeq_locked=True, aeq_oscillation=False, retrains<=2",
                actual={
                    "aeq_locked": aeq_locked,
                    "aeq_oscillation": aeq_oscillation,
                    "aeq_retrain_count": aeq_retrain_count,
                },
                recommendation="Lock manual AEQ floor or update SerDes firmware AEQ hysteresis for high-temperature soak.",
                owner=_OWNER_SERDES,
            )
        )

    return {
        "link_margin_db": round_num(float(link_margin_db), 2) if link_margin_db is not None else None,
        "temperature_c": round_num(float(temperature_c), 1) if temperature_c is not None else None,
        "aeq_locked": aeq_locked,
        "aeq_oscillation": aeq_oscillation,
        "aeq_retrain_count": int(aeq_retrain_count) if aeq_retrain_count is not None else 0,
        "link_locked": bool(link_locked),
    }


def _check_multi_links(config: dict[str, Any], findings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Validate each camera SerDes link chain when `links[]` is present in multi-camera configs."""
    raw_links = config.get("links")
    if not isinstance(raw_links, list) or not raw_links:
        return []

    link_summaries: list[dict[str, Any]] = []
    for idx, link in enumerate(raw_links):
        if not isinstance(link, dict):
            continue
        link_id = str(link.get("link_id") or f"link_{idx}")
        label = str(link.get("label") or link_id)
        prefix = f"SERDES-{link_id}"
        label_prefix = f"[{label}] "

        link_findings: list[dict[str, Any]] = []
        pair = _validate_protocol_pair(
            link.get("link_protocol") or link.get("protocol"),
            link.get("serializer"),
            link.get("deserializer"),
            bool(link.get("backward_compatible_mode", False)),
            link_findings,
            allow_multi_aggregator=False,
            id_prefix=prefix,
            label_prefix=label_prefix,
        )
        sensor_part, _ = _extract_part_info(link.get("sensor"))
        sensor_obj = link.get("sensor") if isinstance(link.get("sensor"), dict) else {}

        raw_pixel_rate_mbps = 0.0
        if "pixel_rate_mbps" in link:
            raw_pixel_rate_mbps = float(link["pixel_rate_mbps"])
        elif "pixel_rate_mbps" in sensor_obj:
            raw_pixel_rate_mbps = float(sensor_obj["pixel_rate_mbps"])
        elif all(k in sensor_obj for k in ("width", "height", "fps", "bpp")):
            raw_pixel_rate_mbps = (
                float(sensor_obj["width"]) * float(sensor_obj["height"]) * float(sensor_obj["fps"]) * float(sensor_obj["bpp"])
            ) / 1_000_000.0

        serdes_rate_mbps = link.get("serdes_link_rate_mbps")
        if serdes_rate_mbps is None and link.get("serdes_link_rate_gbps") is not None:
            serdes_rate_mbps = float(link["serdes_link_rate_gbps"]) * 1000.0
        if serdes_rate_mbps is not None and raw_pixel_rate_mbps > 0:
            eff = PROTOCOL_SPECS.get(pair["protocol"], {"payload_efficiency": 0.85})["payload_efficiency"]
            eff_serdes_mbps = float(serdes_rate_mbps) * float(eff)
            if raw_pixel_rate_mbps > eff_serdes_mbps:
                link_findings.append(
                    make_finding(
                        finding_id=f"{prefix}-BW-003",
                        domain="serdes",
                        severity="CRITICAL",
                        rule="serdes_forward_bandwidth_exceeded",
                        title=f"{label_prefix}SerDes forward-channel bandwidth exceeded",
                        message=(
                            f"{label_prefix}Sensor pixel payload ({raw_pixel_rate_mbps:.1f} Mbps) exceeds effective "
                            f"{pair['protocol']} forward-channel capacity ({eff_serdes_mbps:.1f} Mbps)."
                        ),
                        expected=f"<= {eff_serdes_mbps:.1f} Mbps",
                        actual=f"{raw_pixel_rate_mbps:.1f} Mbps",
                        recommendation="Step up SerDes forward link gear/rate or reduce sensor pixel throughput.",
                        owner=_OWNER_SERDES,
                    )
                )

        if any(k in link for k in ("i2c", "i2c_init", "power_rails", "register_readbacks", "reset_to_i2c_ms")):
            _check_i2c_and_power(link, link_findings, id_prefix=prefix, label_prefix=label_prefix)

        lh_metrics = _check_link_margin_and_thermal(link, link_findings, id_prefix=prefix, label_prefix=label_prefix)
        findings.extend(link_findings)

        link_status = normalize_status(link_findings)
        link_summaries.append(
            {
                "link_id": link_id,
                "label": label,
                "protocol": pair["protocol"],
                "sensor": sensor_part,
                "serializer": pair["serializer"],
                "deserializer": pair["deserializer"],
                "csi_port": str(link.get("csi_port") or "CSI0"),
                "tx_vc_id": link.get("tx_vc_id", link.get("vc_id", 0)),
                "rx_vc_id": link.get("rx_vc_id", link.get("tx_vc_id", link.get("vc_id", 0))),
                "raw_pixel_rate_mbps": round_num(raw_pixel_rate_mbps, 2),
                "serdes_link_rate_mbps": round_num(float(serdes_rate_mbps), 1) if serdes_rate_mbps is not None else None,
                "link_margin_db": lh_metrics["link_margin_db"],
                "temperature_c": lh_metrics["temperature_c"],
                "aeq_locked": lh_metrics["aeq_locked"],
                "aeq_oscillation": lh_metrics["aeq_oscillation"],
                "aeq_retrain_count": lh_metrics["aeq_retrain_count"],
                "link_locked": lh_metrics["link_locked"],
                "status": link_status,
                "finding_count": len(link_findings),
            }
        )
    return link_summaries


def validate_serdes(config: dict[str, Any]) -> dict[str, Any]:
    """Run deterministic SerDes, MIPI CSI-2, metadata, I2C, and link-margin checks."""
    findings: list[dict[str, Any]] = []
    has_multi_links = isinstance(config.get("links"), list) and len(config["links"]) > 0

    hw_metrics = _check_protocol_and_hardware(config, findings, has_multi_links=has_multi_links)
    bw_metrics = _check_lanes_and_bandwidth(
        config, hw_metrics["protocol"], findings, has_multi_links=has_multi_links
    )
    vc_metrics = _check_virtual_channels(config, hw_metrics["protocol"], findings)
    meta_metrics = _check_embedded_metadata(config, findings)
    i2c_metrics = _check_i2c_and_power(config, findings)

    link_summaries = _check_multi_links(config, findings)
    if has_multi_links and link_summaries:
        margins = [l["link_margin_db"] for l in link_summaries if l["link_margin_db"] is not None]
        temps = [l["temperature_c"] for l in link_summaries if l["temperature_c"] is not None]
        link_metrics = {
            "link_margin_db": round_num(min(margins), 2) if margins else None,
            "temperature_c": round_num(max(temps), 1) if temps else None,
            "aeq_locked": all(l["aeq_locked"] is not False for l in link_summaries),
            "aeq_oscillation": any(bool(l["aeq_oscillation"]) for l in link_summaries),
            "aeq_retrain_count": sum(int(l["aeq_retrain_count"]) for l in link_summaries),
            "link_locked": all(bool(l["link_locked"]) for l in link_summaries),
            "link_count": len(link_summaries),
        }
    else:
        link_metrics = _check_link_margin_and_thermal(config, findings)
        link_metrics["link_count"] = 1

    sorted_findings = sort_findings(findings)
    status = normalize_status(sorted_findings)
    severity = "P0" if status == "FAIL" else ("P2" if status == "WARN" else "NONE")

    metrics = {**hw_metrics, **bw_metrics, **vc_metrics, **meta_metrics, **i2c_metrics, **link_metrics}
    critical_count = sum(1 for f in sorted_findings if f["severity"] == "CRITICAL")
    warning_count = sum(1 for f in sorted_findings if f["severity"] == "WARNING")

    if status == "PASS":
        if has_multi_links:
            summary = (
                f"Multi-SerDes suite ({len(link_summaries)} links -> {hw_metrics['soc_receiver']}) "
                f"passed all CSI-2, I2C, metadata, and link-margin checks (min margin={link_metrics['link_margin_db']} dB)."
            )
        else:
            summary = (
                f"{hw_metrics['protocol']} link ({hw_metrics['serializer']} -> {hw_metrics['deserializer']}) "
                f"passed all CSI-2, I2C, metadata, and link-margin checks (margin={link_metrics['link_margin_db']} dB)."
            )
    else:
        summary = (
            f"{hw_metrics['protocol']} link validation {status}: {critical_count} critical, "
            f"{warning_count} warning findings ({sorted_findings[0]['title']})."
        )

    result: dict[str, Any] = {
        "domain": "serdes",
        "status": status,
        "severity": severity,
        "metrics": metrics,
        "findings": sorted_findings,
        "summary": summary,
    }
    if link_summaries:
        result["links"] = link_summaries
    return result
