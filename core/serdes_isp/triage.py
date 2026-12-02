"""Deterministic cross-domain triage synthesis, bundle orchestrator, and Markdown Supplier Escalation Brief."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .common import load_json
from .iq_evaluator import evaluate_iq
from .serdes_validator import validate_serdes
from .trace_analyzer import analyze_trace

SCHEMA_VERSION = "1.0.0"

_DOMAIN_OWNER_MAP: dict[str, str] = {
    "serdes": "SerDes / Camera Module Hardware & Link Bring-up Team",
    "media_trace": "Embedded Linux BSP / V4L2 Media & RT Kernel Team",
    "isp_iq": "ISP Tuning & Imaging Pipeline Team",
    "none": "No escalation required (All checks passed)",
}


def _build_hardware_pipeline(
    serdes_cfg: dict[str, Any],
    trace_cfg: dict[str, Any],
    isp_cfg: dict[str, Any],
    serdes_report: dict[str, Any],
    trace_report: dict[str, Any],
    iq_report: dict[str, Any],
) -> dict[str, Any]:
    """Assemble normalized hardware and software pipeline metadata across all three inputs."""
    sm = serdes_report["metrics"]
    tm = trace_report["metrics"]
    im = iq_report["metrics"]
    sensor_obj = serdes_cfg.get("sensor") if isinstance(serdes_cfg.get("sensor"), dict) else {}

    res = (
        f"{sensor_obj.get('width')}x{sensor_obj.get('height')} @ {sensor_obj.get('fps', tm['target_fps'])} fps"
        if "width" in sensor_obj and "height" in sensor_obj
        else f"{tm['target_fps']} fps"
    )
    if "format" in sensor_obj or "bpp" in sensor_obj:
        fmt = sensor_obj.get("format") or f"RAW{sensor_obj.get('bpp')}"
        res = f"{res} ({fmt})"

    return {
        "sensor": sm["sensor"],
        "sensor_mode": res,
        "serializer": sm["serializer"],
        "deserializer": sm["deserializer"],
        "link_protocol": sm["protocol"],
        "soc_receiver": sm["soc_receiver"],
        "csi2_config": f"{sm['tx_lanes']}x{sm['tx_lane_rate_mbps']:.0f} Mbps ({sm['phy_type']})",
        "v4l2_allocator": tm["v4l2_allocator"],
        "dmabuf_ring_size": tm["dmabuf_ring_size"],
        "isp_baseline_version": im["baseline_version"],
        "isp_candidate_version": im["candidate_version"],
        "operating_temp_c": sm["temperature_c"],
    }


def _build_causal_chain(
    primary_domain: str,
    serdes_report: dict[str, Any],
    trace_report: dict[str, Any],
    iq_report: dict[str, Any],
) -> list[str]:
    """Construct an ordered deterministic causal explanation from quantitative telemetry."""
    sm = serdes_report["metrics"]
    tm = trace_report["metrics"]
    im = iq_report["metrics"]
    chain: list[str] = []

    if primary_domain == "serdes":
        if sm.get("temperature_c") is not None and sm["temperature_c"] >= 95.0:
            chain.append(
                f"Thermal soak at {sm['temperature_c']:.1f} C and AEQ instability "
                f"(aeq_locked={sm['aeq_locked']}, oscillation={sm['aeq_oscillation']}) "
                f"degraded SerDes channel."
            )
        if sm.get("link_margin_db") is not None and sm["link_margin_db"] < 5.0:
            chain.append(
                f"SerDes link margin collapsed to {sm['link_margin_db']:.1f} dB (< 3.0 dB CRITICAL floor)."
            )
        if (
            sm.get("reset_to_i2c_ms") is not None
            and sm.get("min_boot_delay_ms") is not None
            and sm["reset_to_i2c_ms"] < sm["min_boot_delay_ms"]
        ):
            chain.append(
                f"I2C init started at {sm['reset_to_i2c_ms']:.1f} ms after reset "
                f"(< {sm['min_boot_delay_ms']:.1f} ms minimum boot delay)."
            )
        if (
            sm.get("metadata_offset_bytes_expected") is not None
            and sm.get("metadata_offset_bytes_configured") is not None
            and sm["metadata_offset_bytes_expected"] != sm["metadata_offset_bytes_configured"]
        ):
            chain.append(
                f"Embedded metadata offset configured as {sm['metadata_offset_bytes_configured']} B "
                f"instead of expected {sm['metadata_offset_bytes_expected']} B."
            )
        for f in serdes_report["findings"]:
            if f["rule"] in {
                "csi_lane_count_mismatch",
                "csi_lane_rate_mismatch",
                "csi_bandwidth_oversubscribed",
                "vc_id_collision",
                "vc_id_mapping_mismatch",
                "register_readback_diff",
                "power_rail_order_violation",
                "power_rail_gap_violation",
                "missing_post_soft_reset_sleep",
                "reset_to_i2c_boot_delay_violation",
                "link_margin_critical",
            }:
                if f["message"] not in chain:
                    chain.append(f["message"])
        if tm["csi_crc_errors"] > 0 or tm["csi_ecc_errors"] > 0 or tm["dropped_frames"] > 0:
            chain.append(
                f"Physical link corruption triggered {tm['csi_ecc_errors']} CSI-2 ECC and "
                f"{tm['csi_crc_errors']} CRC errors, resulting in {tm['dropped_frames']}/{tm['total_frames']} "
                f"({tm['drop_rate_pct']:.2f}%) dropped frames."
            )

    elif primary_domain == "media_trace":
        if tm["max_irq_delay_ms"] > 3.0 or tm["max_sched_latency_ms"] > 5.0:
            cpus = ", ".join(tm["contended_cpus"]) if tm["contended_cpus"] else "host CPU"
            chain.append(
                f"IRQ/scheduler contention on {cpus} (irq_delay={tm['max_irq_delay_ms']:.2f} ms, "
                f"sched_latency={tm['max_sched_latency_ms']:.2f} ms) stalled vb2_dqbuf/ISP processing."
            )
        if tm["max_spike_over_baseline_ms"] >= 15.0 or tm["latency_ms_max"] > 25.0:
            chain.append(
                f"Pipeline latency spiked to {tm['latency_ms_max']:.1f} ms "
                f"(+{tm['max_spike_over_baseline_ms']:.1f} ms over {tm['baseline_latency_ms']:.1f} ms nominal)."
            )
        if tm["min_dmabuf_free_count"] <= 1 or tm["dmabuf_starvation_events"] > 0:
            chain.append(
                f"V4L2 {tm['v4l2_allocator']} {tm['dmabuf_ring_size']}-buffer ring exhausted to "
                f"min_dmabuf_free_count={tm['min_dmabuf_free_count']} across "
                f"{tm['dmabuf_starvation_events']} starvation events."
            )
        if tm["dropped_frames"] > 0 or tm["vsync_jitter_ms_p95"] > 3.0:
            chain.append(
                f"Queue starvation caused {tm['dropped_frames']}/{tm['total_frames']} "
                f"({tm['drop_rate_pct']:.2f}%) frame drops and {tm['vsync_jitter_ms_p95']:.2f} ms p95 VSync jitter."
            )

    elif primary_domain == "isp_iq":
        if iq_report["param_diffs"]:
            diff_str = ", ".join(
                f"{d['param']} ({d['baseline']} -> {d['candidate']})"
                for d in iq_report["param_diffs"][:6]
            )
            chain.append(
                f"Candidate {im['candidate_version']} modified ISP tuning vs {im['baseline_version']}: {diff_str}."
            )
        for f in iq_report["findings"]:
            chain.append(f["message"])

    else:
        chain.append("All SerDes, CSI-2, Linux V4L2/DMA-BUF media trace, and ISP IQ regression checks passed.")

    return chain


def synthesize_triage(
    scenario_id: str,
    serdes_cfg: dict[str, Any],
    trace_cfg: dict[str, Any],
    isp_cfg: dict[str, Any],
    serdes_report: dict[str, Any],
    trace_report: dict[str, Any],
    iq_report: dict[str, Any],
) -> dict[str, Any]:
    """Deterministically attribute root cause, severity, and supplier actions across all 3 domains."""
    statuses = [serdes_report["status"], trace_report["status"], iq_report["status"]]
    if "FAIL" in statuses:
        overall_status = "FAIL"
    elif "WARN" in statuses:
        overall_status = "WARN"
    else:
        overall_status = "PASS"

    if serdes_report["status"] == "FAIL" or trace_report["status"] == "FAIL":
        severity = "P0"
    elif iq_report["status"] == "FAIL":
        severity = "P1"
    elif overall_status == "WARN":
        severity = "P2"
    else:
        severity = "NONE"

    # Root-cause precedence: SerDes physical/bring-up FAIL drives downstream CRC/drop symptoms.
    if serdes_report["status"] == "FAIL":
        primary_domain = "serdes"
    elif trace_report["status"] == "FAIL":
        primary_domain = "media_trace"
    elif iq_report["status"] == "FAIL":
        primary_domain = "isp_iq"
    elif serdes_report["status"] == "WARN":
        primary_domain = "serdes"
    elif trace_report["status"] == "WARN":
        primary_domain = "media_trace"
    elif iq_report["status"] == "WARN":
        primary_domain = "isp_iq"
    else:
        primary_domain = "none"

    domain_reports = {
        "serdes": serdes_report,
        "media_trace": trace_report,
        "isp_iq": iq_report,
    }
    secondary_domains = [
        name
        for name in ("serdes", "media_trace", "isp_iq")
        if name != primary_domain and domain_reports[name]["status"] != "PASS"
    ]

    if primary_domain == "none":
        root_cause_title = "Pipeline Healthy — All Diagnostic Gates Passed"
        root_cause_summary = "No SerDes, Linux V4L2 trace, or ISP IQ regressions detected."
    else:
        top_finding = domain_reports[primary_domain]["findings"][0]
        root_cause_title = top_finding["title"]
        root_cause_summary = domain_reports[primary_domain]["summary"]

    causal_chain = _build_causal_chain(primary_domain, serdes_report, trace_report, iq_report)
    hardware_pipeline = _build_hardware_pipeline(
        serdes_cfg, trace_cfg, isp_cfg, serdes_report, trace_report, iq_report
    )

    all_findings = serdes_report["findings"] + trace_report["findings"] + iq_report["findings"]
    seen_recs: set[str] = set()
    requested_actions: list[str] = []
    for f in sorted(
        all_findings,
        key=lambda item: (0 if item["severity"] == "CRITICAL" else 1, item["domain"], item["id"]),
    ):
        rec = f"[{f['id']} | {f['owner']}] {f['recommendation']}"
        if rec not in seen_recs:
            seen_recs.add(rec)
            requested_actions.append(rec)

    if not requested_actions:
        requested_actions.append("No corrective action required; pipeline approved for release.")

    reproduction_steps = [
        f"Run deterministic CLI triage: `python3 -m serdes_isp.cli analyze --bundle fixtures/{scenario_id} --format both`",
        "Inspect `serdes_config.json`, `linux_trace.json`, and `isp_params.json` in the scenario bundle.",
        f"Verify `primary_domain={primary_domain}`, `overall_status={overall_status}`, and `severity={severity}` in generated JSON report.",
    ]

    return {
        "primary_domain": primary_domain,
        "secondary_domains": secondary_domains,
        "overall_status": overall_status,
        "severity": severity,
        "root_cause_title": root_cause_title,
        "root_cause_summary": root_cause_summary,
        "causal_chain": causal_chain,
        "escalation_owner": _DOMAIN_OWNER_MAP[primary_domain],
        "hardware_pipeline": hardware_pipeline,
        "reproduction_steps": reproduction_steps,
        "requested_supplier_actions": requested_actions,
    }


def analyze_bundle(
    bundle_dir: str | Path | None = None,
    *,
    serdes_path: str | Path | None = None,
    trace_path: str | Path | None = None,
    isp_path: str | Path | None = None,
    scenario_id: str | None = None,
) -> dict[str, Any]:
    """Load bundle JSON artifacts, execute all 3 deterministic analyzers, and return unified report."""
    bundle_path = Path(bundle_dir) if bundle_dir is not None else None
    if bundle_path is not None and not bundle_path.is_dir():
        raise FileNotFoundError(f"Bundle directory not found: {bundle_path}")

    resolved_serdes = Path(serdes_path) if serdes_path else (bundle_path / "serdes_config.json" if bundle_path else None)
    resolved_trace = Path(trace_path) if trace_path else (bundle_path / "linux_trace.json" if bundle_path else None)
    resolved_isp = Path(isp_path) if isp_path else (bundle_path / "isp_params.json" if bundle_path else None)

    if resolved_serdes is None or resolved_trace is None or resolved_isp is None:
        raise ValueError("Provide --bundle or all three of --serdes, --trace, and --isp.")

    serdes_cfg = load_json(resolved_serdes)
    trace_cfg = load_json(resolved_trace)
    isp_cfg = load_json(resolved_isp)

    resolved_scenario_id = (
        scenario_id
        or serdes_cfg.get("scenario_id")
        or trace_cfg.get("scenario_id")
        or isp_cfg.get("scenario_id")
        or (bundle_path.name if bundle_path is not None else "custom_bundle")
    )

    serdes_report = validate_serdes(serdes_cfg)
    trace_report = analyze_trace(trace_cfg)
    iq_report = evaluate_iq(isp_cfg)

    triage_synthesis = synthesize_triage(
        str(resolved_scenario_id),
        serdes_cfg,
        trace_cfg,
        isp_cfg,
        serdes_report,
        trace_report,
        iq_report,
    )

    return {
        "schema_version": SCHEMA_VERSION,
        "scenario_id": str(resolved_scenario_id),
        "overall_status": triage_synthesis["overall_status"],
        "severity": triage_synthesis["severity"],
        "primary_domain": triage_synthesis["primary_domain"],
        "serdes_report": serdes_report,
        "trace_report": trace_report,
        "iq_report": iq_report,
        "triage_synthesis": triage_synthesis,
    }


def _fmt_val(val: Any) -> str:
    """Format values concisely for Markdown tables."""
    if val is None:
        return "N/A"
    if isinstance(val, dict):
        return ", ".join(f"{k}={v}" for k, v in val.items())
    if isinstance(val, list):
        return ", ".join(str(x) for x in val)
    return str(val)


def render_markdown_brief(report: dict[str, Any]) -> str:
    """Render deterministic structured Markdown Supplier Escalation Brief from a diagnostic report."""
    syn = report["triage_synthesis"]
    hp = syn["hardware_pipeline"]
    sm = report["serdes_report"]["metrics"]
    tm = report["trace_report"]["metrics"]
    im = report["iq_report"]["metrics"]
    param_diffs = report["iq_report"]["param_diffs"]

    lines: list[str] = []
    lines.append("# Supplier Escalation Brief")
    lines.append("")
    lines.append(
        f"**Scenario:** `{report['scenario_id']}` | **Schema:** `{report['schema_version']}` | "
        f"**Verdict:** `{report['overall_status']}` (`{report['severity']}`) | "
        f"**Primary Domain:** `{report['primary_domain']}`"
    )
    lines.append("")

    # 1. Executive Summary & Triage Verdict
    lines.append("## Executive Summary & Triage Verdict")
    lines.append("")
    lines.append("| Field | Value |")
    lines.append("| --- | --- |")
    lines.append(f"| Overall Status | **{report['overall_status']}** |")
    lines.append(f"| Severity | **{report['severity']}** |")
    lines.append(f"| Primary Domain | `{report['primary_domain']}` |")
    lines.append(
        f"| Secondary Affected Domains | {', '.join(f'`{d}`' for d in syn['secondary_domains']) or 'None'} |"
    )
    lines.append(
        f"| Domain Statuses | SerDes: `{report['serdes_report']['status']}` / "
        f"Media Trace: `{report['trace_report']['status']}` / "
        f"ISP IQ: `{report['iq_report']['status']}` |"
    )
    lines.append(f"| Escalation Owner | {syn['escalation_owner']} |")
    lines.append(f"| Root Cause | {syn['root_cause_title']} |")
    lines.append("")
    lines.append(f"**Summary:** {syn['root_cause_summary']}")
    lines.append("")
    lines.append("**Deterministic Causal Chain:**")
    for idx, step in enumerate(syn["causal_chain"], start=1):
        lines.append(f"{idx}. {step}")
    lines.append("")

    # 2. Hardware & Pipeline Configuration
    lines.append("## Hardware & Pipeline Configuration")
    lines.append("")
    lines.append("| Subsystem | Configuration |")
    lines.append("| --- | --- |")
    lines.append(f"| Image Sensor & Mode | {hp['sensor']} — {hp['sensor_mode']} |")
    lines.append(f"| SerDes Link | {hp['serializer']} -> {hp['deserializer']} (`{hp['link_protocol']}`) |")
    lines.append(f"| SoC Receiver & CSI-2 | {hp['soc_receiver']} (`{hp['csi2_config']}`) |")
    lines.append(f"| Linux V4L2 Buffer Ring | `{hp['v4l2_allocator']}` ({hp['dmabuf_ring_size']} DMA-BUF slots) |")
    lines.append(
        f"| ISP Profile Comparison | `{hp['isp_baseline_version']}` (baseline) vs `{hp['isp_candidate_version']}` (candidate) |"
    )
    lines.append(f"| Operating Temperature | {_fmt_val(hp['operating_temp_c'])} C |")
    lines.append("")

    # 3. Deterministic Diagnostic Findings
    lines.append("## Deterministic Diagnostic Findings")
    lines.append("")
    all_findings = (
        report["serdes_report"]["findings"]
        + report["trace_report"]["findings"]
        + report["iq_report"]["findings"]
    )
    if not all_findings:
        lines.append("All deterministic rules across SerDes, Linux Media Trace, and ISP IQ passed with zero findings.")
    else:
        lines.append("| ID | Domain | Severity | Rule / Finding | Expected | Observed |")
        lines.append("| --- | --- | --- | --- | --- | --- |")
        for f in all_findings:
            lines.append(
                f"| `{f['id']}` | `{f['domain']}` | **{f['severity']}** | "
                f"{f['title']} (`{f['rule']}`) | {_fmt_val(f['expected'])} | {_fmt_val(f['actual'])} |"
            )
    lines.append("")

    # 4. Key Telemetry & Quantitative Evidence
    lines.append("## Key Telemetry & Quantitative Evidence")
    lines.append("")
    lines.append("### SerDes, CSI-2 & I2C Bring-up Telemetry")
    lines.append("")
    lines.append("| Metric | Value |")
    lines.append("| --- | --- |")
    lines.append(f"| Link Margin | {_fmt_val(sm['link_margin_db'])} dB (CRIT < 3.0, WARN < 5.0) |")
    lines.append(
        f"| AEQ Lock / Oscillation | locked={sm['aeq_locked']}, oscillation={sm['aeq_oscillation']}, "
        f"retrains={sm['aeq_retrain_count']} |"
    )
    lines.append(
        f"| CSI-2 Lanes & Bandwidth | TX={sm['tx_lanes']} / RX={sm['rx_lanes']} @ {sm['tx_lane_rate_mbps']} Mbps "
        f"({sm['required_bandwidth_mbps']} / {sm['aggregate_bandwidth_mbps']} Mbps, {sm['bandwidth_utilization_pct']}%) |"
    )
    lines.append(
        f"| Reset-to-I2C / I2C Freq | reset_to_i2c={_fmt_val(sm['reset_to_i2c_ms'])} ms "
        f"(min {_fmt_val(sm['min_boot_delay_ms'])} ms); freq={_fmt_val(sm['i2c_freq_khz'])} / "
        f"{_fmt_val(sm['max_i2c_freq_khz'])} kHz |"
    )
    lines.append(
        f"| Metadata Offset | expected={_fmt_val(sm['metadata_offset_bytes_expected'])} B, "
        f"configured={_fmt_val(sm['metadata_offset_bytes_configured'])} B |"
    )
    lines.append("")

    if report["serdes_report"].get("links"):
        lines.append("### Multi-Camera SerDes Chain Breakdown")
        lines.append("")
        lines.append("| Link ID | Sensor | SerDes Pair | Protocol | CSI Port / VC | Margin | Temp | Status |")
        lines.append("| --- | --- | --- | --- | --- | --- | --- | --- |")
        for link in report["serdes_report"]["links"]:
            lines.append(
                f"| `{link['link_id']}` | {link['sensor']} | {link['serializer']} -> {link['deserializer']} | "
                f"`{link['protocol']}` | {link['csi_port']} VC{link['tx_vc_id']}->{link['rx_vc_id']} | "
                f"{_fmt_val(link['link_margin_db'])} dB | {_fmt_val(link['temperature_c'])} C | **{link['status']}** |"
            )
        lines.append("")

    lines.append("### Linux V4L2, DMA-BUF & CSI-2 PCAP Telemetry")
    lines.append("")
    lines.append("| Metric | Value |")
    lines.append("| --- | --- |")
    lines.append(
        f"| Frame Drops | {tm['dropped_frames']} / {tm['total_frames']} ({tm['drop_rate_pct']}%) |"
    )
    lines.append(
        f"| VSync Jitter (p95 / max) | {tm['vsync_jitter_ms_p95']} ms / {tm['vsync_jitter_ms_max']} ms |"
    )
    lines.append(
        f"| Pipeline Latency (avg / p95 / max) | {tm['latency_ms_avg']} ms / {tm['latency_ms_p95']} ms / "
        f"{tm['latency_ms_max']} ms (nominal {tm['baseline_latency_ms']} ms, spike +{tm['max_spike_over_baseline_ms']} ms) |"
    )
    lines.append(
        f"| DMA-BUF Starvation | min_free={tm['min_dmabuf_free_count']}, events={tm['dmabuf_starvation_events']} |"
    )
    lines.append(
        f"| IRQ / Sched Peak Contention | irq_delay={tm['max_irq_delay_ms']} ms, "
        f"sched_latency={tm['max_sched_latency_ms']} ms (CPUs: {', '.join(tm['contended_cpus']) or 'None'}) |"
    )
    lines.append(
        f"| CSI-2 PCAP Errors | CRC={tm['csi_crc_errors']}, ECC={tm['csi_ecc_errors']} |"
    )
    lines.append("")

    lines.append("### ISP Image Quality (IQ) Regression Gates")
    lines.append("")
    lines.append("| Metric | Baseline | Candidate | Delta / Gate |")
    lines.append("| --- | --- | --- | --- |")
    lines.append(
        f"| HDR Highlight Clipping (%) | {im['highlight_clipping_baseline_pct']}% | "
        f"{im['highlight_clipping_candidate_pct']}% | {im['highlight_clipping_delta_pct']:+.2f}% (<= 2.5%, delta <= +1.5%) |"
    )
    lines.append(
        f"| Shadow Noise Floor (dB) | {im['shadow_noise_baseline_db']} dB | "
        f"{im['shadow_noise_candidate_db']} dB | {im['shadow_noise_delta_db']:+.2f} dB (<= -34.0 dB, delta <= +2.0 dB) |"
    )
    lines.append(
        f"| AWB Delta-E | {im['awb_delta_e_baseline']} | {im['awb_delta_e_candidate']} | "
        f"{im['awb_delta_e_shift']:+.2f} (<= 4.0, shift <= +2.0) |"
    )
    lines.append(
        f"| Edge MTF50 (cy/px) | {im['edge_mtf50_baseline']} | {im['edge_mtf50_candidate']} | "
        f"{im['edge_mtf50_delta_pct']:+.1f}% ([-10.0%, +20.0%]) |"
    )
    lines.append("")

    if param_diffs:
        lines.append("**ISP Parameter Diffs:**")
        lines.append("")
        lines.append("| Parameter | Baseline | Candidate | Delta | Impact |")
        lines.append("| --- | --- | --- | --- | --- |")
        for d in param_diffs:
            delta_str = _fmt_val(d["delta"])
            if d["pct_change"] is not None:
                delta_str = f"{delta_str} ({d['pct_change']:+.1f}%)"
            lines.append(
                f"| `{d['param']}` | {d['baseline']} | {d['candidate']} | {delta_str} | {d['impact_hint']} |"
            )
        lines.append("")

    # 5. Reproduction Steps & Requested Supplier Actions
    lines.append("## Reproduction Steps & Requested Supplier Actions")
    lines.append("")
    lines.append("**Reproduction Steps:**")
    for idx, step in enumerate(syn["reproduction_steps"], start=1):
        lines.append(f"{idx}. {step}")
    lines.append("")
    lines.append("**Requested Supplier Actions:**")
    for idx, action in enumerate(syn["requested_supplier_actions"], start=1):
        lines.append(f"{idx}. {action}")
    lines.append("")

    return "\n".join(lines)


def analyze_all_bundles(fixtures_dir: str | Path) -> dict[str, Any]:
    """Discover and analyze all valid scenario bundles under `fixtures_dir` deterministically."""
    root = Path(fixtures_dir)
    if not root.is_dir():
        raise FileNotFoundError(f"Fixtures directory not found: {root}")

    bundle_dirs = sorted(
        p
        for p in root.iterdir()
        if p.is_dir()
        and (p / "serdes_config.json").is_file()
        and (p / "linux_trace.json").is_file()
        and (p / "isp_params.json").is_file()
    )
    if not bundle_dirs:
        raise ValueError(f"No valid scenario bundles found under {root}")

    reports = [analyze_bundle(b) for b in bundle_dirs]
    passed = sum(1 for r in reports if r["overall_status"] == "PASS")
    warned = sum(1 for r in reports if r["overall_status"] == "WARN")
    failed = sum(1 for r in reports if r["overall_status"] == "FAIL")
    overall_status = "FAIL" if failed > 0 else ("WARN" if warned > 0 else "PASS")

    return {
        "schema_version": SCHEMA_VERSION,
        "fixtures_dir": str(root),
        "total_scenarios": len(reports),
        "overall_status": overall_status,
        "passed_count": passed,
        "warn_count": warned,
        "failed_count": failed,
        "scenarios": reports,
    }


def render_batch_markdown(batch_report: dict[str, Any]) -> str:
    """Render a deterministic Markdown summary matrix across all evaluated scenarios."""
    lines: list[str] = [
        "# Multi-Scenario Diagnostic Matrix Report",
        "",
        (
            f"**Total Scenarios:** `{batch_report['total_scenarios']}` | "
            f"**PASS:** `{batch_report['passed_count']}` | "
            f"**WARN:** `{batch_report['warn_count']}` | "
            f"**FAIL:** `{batch_report['failed_count']}` | "
            f"**Overall:** `{batch_report['overall_status']}`"
        ),
        "",
        "| Scenario | Verdict | Severity | Primary Domain | SerDes / Chains | Min Margin | Drops | CRC/ECC | ISP IQ |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in batch_report["scenarios"]:
        sm = r["serdes_report"]["metrics"]
        tm = r["trace_report"]["metrics"]
        link_count = sm.get("link_count", 1)
        chain_desc = f"{sm['protocol']} ({link_count} link{'s' if link_count != 1 else ''})"
        lines.append(
            f"| `{r['scenario_id']}` | **{r['overall_status']}** | `{r['severity']}` | `{r['primary_domain']}` | "
            f"{chain_desc} | {_fmt_val(sm['link_margin_db'])} dB | "
            f"{tm['dropped_frames']}/{tm['total_frames']} | {tm['csi_crc_errors']}/{tm['csi_ecc_errors']} | "
            f"`{r['iq_report']['status']}` |"
        )
    lines.append("")
    return "\n".join(lines)
