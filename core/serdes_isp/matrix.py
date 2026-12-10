"""Hardware component catalog, component-layer attribution, and What-If variant matrix."""

from __future__ import annotations

from copy import deepcopy
from pathlib import Path
from typing import Any, Sequence

from .common import normalize_status, sort_findings
from .iq_evaluator import evaluate_iq
from .serdes_validator import validate_serdes
from .trace_analyzer import analyze_trace
from .triage import analyze_all_bundles, synthesize_triage

STAGE_ORDER: tuple[str, ...] = (
    "imager",
    "serializer",
    "link",
    "deserializer",
    "soc_capture",
    "isp",
)

STAGE_LABELS: dict[str, str] = {
    "imager": "Image Sensor",
    "serializer": "Serializer (TX)",
    "link": "Physical Link / PHY",
    "deserializer": "Deserializer (RX)",
    "soc_capture": "SoC CSI-2 & Linux V4L2",
    "isp": "ISP Pipeline",
}

STAGE_TESTS: dict[str, list[str]] = {
    "imager": [
        "Embedded metadata lines (top/bottom) & byte offset",
        "Pixel geometry & payload rate (W×H×FPS×BPP)",
        "Post-soft-reset I2C settle guard",
        "Power-rail sequencing order & inter-rail gaps",
    ],
    "serializer": [
        "Serializer protocol compatibility",
        "Reset-to-I2C boot delay >= min_boot_delay_ms",
        "I2C control bus speed <= max_i2c_freq_khz",
    ],
    "link": [
        "SerDes forward-channel bandwidth capacity",
        "Link lock & eye margin (>= 5.0 dB target, >= 3.0 dB floor)",
        "Thermal soak derating (< 95.0 C)",
        "Adaptive Equalizer (AEQ) lock & retrain stability",
    ],
    "deserializer": [
        "CSI-2 TX/RX lane count & lane-rate symmetry",
        "Aggregate CSI-2 payload + blanking utilization",
        "Virtual channel (VC) mapping & collision check",
        "Register readback verification",
    ],
    "soc_capture": [
        "V4L2 frame drops & cadence stability",
        "VSync jitter (p95 & max)",
        "DMA-BUF vb2 ring starvation & headroom",
        "Pipeline latency spikes, IRQ & scheduler contention",
        "CSI-2 PCAP CRC & ECC error counters",
    ],
    "isp": [
        "HDR highlight clipping % regression gate",
        "Shadow noise floor (dB) regression gate",
        "AWB ColorChecker Delta-E cast gate",
        "Edge MTF50 sharpness delta % gate",
    ],
}

RULE_TO_STAGE: dict[str, str] = {
    "embedded_lines_top_mismatch": "imager",
    "embedded_lines_bottom_mismatch": "imager",
    "metadata_offset_bytes_mismatch": "imager",
    "missing_post_soft_reset_sleep": "imager",
    "power_rail_order_violation": "imager",
    "power_rail_gap_violation": "imager",
    "reset_to_i2c_boot_delay_violation": "serializer",
    "i2c_frequency_exceeded": "serializer",
    "serdes_protocol_mismatch": "serializer",
    "unsupported_or_unknown_protocol": "serializer",
    "serdes_forward_bandwidth_exceeded": "link",
    "link_margin_critical": "link",
    "link_margin_warning": "link",
    "serdes_link_unlocked": "link",
    "thermal_soak_warning": "link",
    "aeq_lock_instability": "link",
    "csi_lane_count_mismatch": "deserializer",
    "csi_lane_rate_mismatch": "deserializer",
    "invalid_csi_lane_count": "deserializer",
    "csi_bandwidth_oversubscribed": "deserializer",
    "csi_bandwidth_low_headroom": "deserializer",
    "vc_id_collision": "deserializer",
    "vc_id_mapping_mismatch": "deserializer",
    "vc_id_out_of_range": "deserializer",
    "register_readback_diff": "deserializer",
    "v4l2_frame_drops": "soc_capture",
    "vsync_jitter_critical": "soc_capture",
    "vsync_jitter_warning": "soc_capture",
    "dmabuf_queue_starvation": "soc_capture",
    "dmabuf_low_headroom": "soc_capture",
    "pipeline_latency_spike_critical": "soc_capture",
    "pipeline_latency_spike_warning": "soc_capture",
    "irq_delay_contention": "soc_capture",
    "scheduler_wakeup_contention": "soc_capture",
    "csi_crc_errors_detected": "soc_capture",
    "csi_ecc_error_burst": "soc_capture",
    "csi_ecc_errors_present": "soc_capture",
    "hdr_highlight_clipping_regression": "isp",
    "hdr_highlight_clipping_warning": "isp",
    "shadow_noise_floor_regression": "isp",
    "shadow_noise_floor_warning": "isp",
    "awb_delta_e_regression": "isp",
    "awb_delta_e_warning": "isp",
    "edge_mtf50_regression": "isp",
    "edge_mtf50_warning": "isp",
    "aeq_lock_instability": "link",
    "thermal_soak_warning": "link",
}

IMAGERS: dict[str, dict[str, Any]] = {
    "IMX728": {
        "id": "IMX728",
        "part": "Sony IMX728",
        "vendor": "Sony",
        "width": 3840,
        "height": 2160,
        "fps": 30,
        "bpp": 12,
        "format": "RAW12",
        "min_boot_delay_ms": 5.0,
        "max_i2c_freq_khz": 400,
        "embedded_lines_top": 2,
        "embedded_lines_bottom": 0,
        "metadata_offset_bytes": 128,
    },
    "AR0823AT": {
        "id": "AR0823AT",
        "part": "Onsemi AR0823AT",
        "vendor": "Onsemi",
        "width": 3840,
        "height": 2160,
        "fps": 30,
        "bpp": 12,
        "format": "RAW12",
        "min_boot_delay_ms": 5.0,
        "max_i2c_freq_khz": 400,
        "embedded_lines_top": 2,
        "embedded_lines_bottom": 0,
        "metadata_offset_bytes": 128,
    },
    "OX08B40": {
        "id": "OX08B40",
        "part": "OmniVision OX08B40",
        "vendor": "OmniVision",
        "width": 3840,
        "height": 2160,
        "fps": 30,
        "bpp": 12,
        "format": "RAW12",
        "min_boot_delay_ms": 6.0,
        "max_i2c_freq_khz": 400,
        "embedded_lines_top": 2,
        "embedded_lines_bottom": 2,
        "metadata_offset_bytes": 128,
    },
    "IMX623": {
        "id": "IMX623",
        "part": "Sony IMX623",
        "vendor": "Sony",
        "width": 1920,
        "height": 1536,
        "fps": 30,
        "bpp": 12,
        "format": "RAW12",
        "min_boot_delay_ms": 4.0,
        "max_i2c_freq_khz": 400,
        "embedded_lines_top": 2,
        "embedded_lines_bottom": 0,
        "metadata_offset_bytes": 96,
    },
    "AR0233AT": {
        "id": "AR0233AT",
        "part": "Onsemi AR0233AT",
        "vendor": "Onsemi",
        "width": 2048,
        "height": 1280,
        "fps": 30,
        "bpp": 12,
        "format": "RAW12",
        "min_boot_delay_ms": 4.0,
        "max_i2c_freq_khz": 400,
        "embedded_lines_top": 2,
        "embedded_lines_bottom": 0,
        "metadata_offset_bytes": 96,
    },
}

SERIALIZERS: dict[str, dict[str, Any]] = {
    "MAX96717": {
        "id": "MAX96717",
        "part": "MAX96717",
        "vendor": "Analog Devices",
        "protocol": "GMSL2",
        "serdes_link_rate_mbps": 6000,
        "min_boot_delay_ms": 5.0,
        "max_i2c_freq_khz": 400,
        "i2c_addr": "0x40",
    },
    "MAX96717F": {
        "id": "MAX96717F",
        "part": "MAX96717F",
        "vendor": "Analog Devices",
        "protocol": "GMSL3",
        "serdes_link_rate_mbps": 12000,
        "min_boot_delay_ms": 5.0,
        "max_i2c_freq_khz": 1000,
        "i2c_addr": "0x42",
    },
    "MAX9295A": {
        "id": "MAX9295A",
        "part": "MAX9295A",
        "vendor": "Analog Devices",
        "protocol": "GMSL2",
        "serdes_link_rate_mbps": 6000,
        "min_boot_delay_ms": 5.0,
        "max_i2c_freq_khz": 400,
        "i2c_addr": "0x44",
    },
    "DS90UB953": {
        "id": "DS90UB953",
        "part": "TI DS90UB953",
        "vendor": "Texas Instruments",
        "protocol": "FPD-Link III",
        "serdes_link_rate_mbps": 4160,
        "min_boot_delay_ms": 5.0,
        "max_i2c_freq_khz": 400,
        "i2c_addr": "0x18",
    },
    "DS90UB971": {
        "id": "DS90UB971",
        "part": "TI DS90UB971",
        "vendor": "Texas Instruments",
        "protocol": "FPD-Link IV",
        "serdes_link_rate_mbps": 13500,
        "min_boot_delay_ms": 5.0,
        "max_i2c_freq_khz": 1000,
        "i2c_addr": "0x1A",
    },
    "ASA_ML_TX8G": {
        "id": "ASA_ML_TX8G",
        "part": "ASA-ML TX8G",
        "vendor": "ASA Alliance",
        "protocol": "ASA-ML",
        "serdes_link_rate_mbps": 16000,
        "min_boot_delay_ms": 5.0,
        "max_i2c_freq_khz": 1000,
        "i2c_addr": "0x36",
    },
}

DESERIALIZERS: dict[str, dict[str, Any]] = {
    "MAX96724": {
        "id": "MAX96724",
        "part": "MAX96724",
        "vendor": "Analog Devices",
        "protocol": "GMSL2",
        "max_i2c_freq_khz": 400,
        "i2c_addr": "0x27",
    },
    "MAX96724_GMSL3": {
        "id": "MAX96724_GMSL3",
        "part": "MAX96724 (GMSL3)",
        "vendor": "Analog Devices",
        "protocol": "GMSL3",
        "max_i2c_freq_khz": 1000,
        "i2c_addr": "0x29",
    },
    "MAX9296A": {
        "id": "MAX9296A",
        "part": "MAX9296A",
        "vendor": "Analog Devices",
        "protocol": "GMSL2",
        "max_i2c_freq_khz": 400,
        "i2c_addr": "0x48",
    },
    "DS90UB960": {
        "id": "DS90UB960",
        "part": "TI DS90UB960",
        "vendor": "Texas Instruments",
        "protocol": "FPD-Link III",
        "max_i2c_freq_khz": 400,
        "i2c_addr": "0x3D",
    },
    "DS90UB9702": {
        "id": "DS90UB9702",
        "part": "TI DS90UB9702",
        "vendor": "Texas Instruments",
        "protocol": "FPD-Link IV",
        "max_i2c_freq_khz": 1000,
        "i2c_addr": "0x30",
    },
    "ASA_ML_RX8G": {
        "id": "ASA_ML_RX8G",
        "part": "ASA-ML RX8G",
        "vendor": "ASA Alliance",
        "protocol": "ASA-ML",
        "max_i2c_freq_khz": 1000,
        "i2c_addr": "0x2A",
    },
}

SERDES_PAIRS: dict[str, dict[str, str]] = {
    "MAX96717_GMSL2": {
        "id": "MAX96717_GMSL2",
        "label": "MAX96717 / MAX96724 (GMSL2)",
        "serializer_id": "MAX96717",
        "deserializer_id": "MAX96724",
    },
    "MAX96717F_GMSL3": {
        "id": "MAX96717F_GMSL3",
        "label": "MAX96717F / MAX96724 (GMSL3)",
        "serializer_id": "MAX96717F",
        "deserializer_id": "MAX96724_GMSL3",
    },
    "MAX9295A_GMSL2": {
        "id": "MAX9295A_GMSL2",
        "label": "MAX9295A / MAX9296A (GMSL2)",
        "serializer_id": "MAX9295A",
        "deserializer_id": "MAX9296A",
    },
    "DS90UB953_FPD3": {
        "id": "DS90UB953_FPD3",
        "label": "TI DS90UB953 / DS90UB960 (FPD-Link III)",
        "serializer_id": "DS90UB953",
        "deserializer_id": "DS90UB960",
    },
    "DS90UB971_FPD4": {
        "id": "DS90UB971_FPD4",
        "label": "TI DS90UB971 / DS90UB9702 (FPD-Link IV)",
        "serializer_id": "DS90UB971",
        "deserializer_id": "DS90UB9702",
    },
    "ASA_ML_8G": {
        "id": "ASA_ML_8G",
        "label": "ASA-ML TX8G / RX8G (ASA-ML)",
        "serializer_id": "ASA_ML_TX8G",
        "deserializer_id": "ASA_ML_RX8G",
    },
}

SOC_RECEIVERS: dict[str, dict[str, Any]] = {
    "ORIN_NVCSI": {"id": "ORIN_NVCSI", "part": "NVIDIA Jetson Orin CSI-2", "interface": "NVCSI-A"},
    "LINUX_V4L2": {"id": "LINUX_V4L2", "part": "Linux V4L2 CSI-2 RX", "interface": "csi2_rx0"},
    "AUTO_ISP_RX": {"id": "AUTO_ISP_RX", "part": "Automotive ISP CSI-2 RX", "interface": "isp_csi0"},
}

ISP_PROFILES: dict[str, dict[str, Any]] = {
    "GOLDEN_V2_4_RC2": {
        "id": "GOLDEN_V2_4_RC2",
        "label": "Golden Baseline (v2.4-rc2)",
        "version": "v2.4-rc2",
        "params": {
            "tone_mapping_knee": 0.68,
            "ltm_gain": 1.35,
            "exposure_hdr_ratio": 16,
            "awb_r_gain": 1.48,
            "awb_b_gain": 1.62,
            "denoise_3d_strength": 0.45,
            "sharpen_gain": 0.52,
        },
        "metrics": {
            "highlight_clipping_pct": 0.9,
            "shadow_noise_floor_db": -41.2,
            "awb_delta_e": 1.8,
            "edge_mtf50": 0.38,
        },
    },
    "REGRESSION_V2_4_RC3": {
        "id": "REGRESSION_V2_4_RC3",
        "label": "Regression Candidate (v2.4-rc3)",
        "version": "v2.4-rc3",
        "params": {
            "tone_mapping_knee": 0.42,
            "ltm_gain": 2.15,
            "exposure_hdr_ratio": 8,
            "awb_r_gain": 1.19,
            "awb_b_gain": 2.05,
            "denoise_3d_strength": 0.78,
            "sharpen_gain": 0.52,
        },
        "metrics": {
            "highlight_clipping_pct": 8.6,
            "shadow_noise_floor_db": -32.8,
            "awb_delta_e": 6.4,
            "edge_mtf50": 0.31,
        },
    },
    "ORIN_MULTI_V2_5": {
        "id": "ORIN_MULTI_V2_5",
        "label": "Orin Multi-Cam Release (v2.5-orin)",
        "version": "v2.5-orin-multi",
        "params": {
            "tone_mapping_knee": 0.65,
            "ltm_gain": 1.34,
            "exposure_hdr_ratio": 16,
            "awb_r_gain": 1.46,
            "awb_b_gain": 1.61,
            "denoise_3d_strength": 0.45,
            "sharpen_gain": 0.54,
        },
        "metrics": {
            "highlight_clipping_pct": 0.8,
            "shadow_noise_floor_db": -41.6,
            "awb_delta_e": 1.6,
            "edge_mtf50": 0.40,
        },
    },
}


def attribute_report_components(
    serdes_cfg: dict[str, Any],
    isp_cfg: dict[str, Any],
    report: dict[str, Any],
) -> dict[str, dict[str, Any]]:
    """Attribute diagnostic findings and parts across the 6 physical-to-pixel pipeline stages."""
    sm = report["serdes_report"]["metrics"]
    tm = report["trace_report"]["metrics"]
    im = report["iq_report"]["metrics"]
    links = report["serdes_report"].get("links") or []

    if links:
        imager_parts = sorted({str(lk["sensor"]) for lk in links})
        ser_parts = sorted({str(lk["serializer"]) for lk in links})
        link_parts = sorted({str(lk["protocol"]) for lk in links})
        deser_parts = sorted({str(lk["deserializer"]) for lk in links})
    else:
        imager_parts = [str(sm["sensor"])]
        ser_parts = [str(sm["serializer"])]
        link_parts = [str(sm["protocol"])]
        deser_parts = [str(sm["deserializer"])]

    stage_parts: dict[str, list[str]] = {
        "imager": imager_parts,
        "serializer": ser_parts,
        "link": link_parts,
        "deserializer": deser_parts,
        "soc_capture": [f"{sm['soc_receiver']} ({tm['v4l2_allocator']})"],
        "isp": [f"{im['baseline_version']} vs {im['candidate_version']}"],
    }

    stage_findings: dict[str, list[dict[str, Any]]] = {stage: [] for stage in STAGE_ORDER}
    all_findings = (
        report["serdes_report"]["findings"]
        + report["trace_report"]["findings"]
        + report["iq_report"]["findings"]
    )
    for finding in all_findings:
        rule = str(finding.get("rule", ""))
        stage = RULE_TO_STAGE.get(rule)
        if stage is None:
            domain = finding.get("domain")
            stage = "soc_capture" if domain == "media_trace" else ("isp" if domain == "isp_iq" else "link")
        stage_findings[stage].append(finding)

    out: dict[str, dict[str, Any]] = {}
    for stage in STAGE_ORDER:
        f_list = sort_findings(stage_findings[stage])
        out[stage] = {
            "stage": stage,
            "label": STAGE_LABELS[stage],
            "parts": stage_parts[stage],
            "status": normalize_status(f_list),
            "finding_count": len(f_list),
            "rules_triggered": [f["rule"] for f in f_list],
            "tests_evaluated": STAGE_TESTS[stage],
            "findings": f_list,
        }
    return out


def simulate_component_swap(
    serdes_cfg: dict[str, Any],
    trace_cfg: dict[str, Any],
    isp_cfg: dict[str, Any],
    *,
    scenario_id: str | None = None,
    imager_id: str | None = None,
    serializer_id: str | None = None,
    deserializer_id: str | None = None,
    serdes_pair_id: str | None = None,
    soc_id: str | None = None,
    isp_profile_id: str | None = None,
) -> dict[str, Any]:
    """Run deterministic diagnostics on an existing scenario with swapped Imager/SerDes/SoC/ISP components."""
    s_cfg = deepcopy(serdes_cfg)
    t_cfg = deepcopy(trace_cfg)
    i_cfg = deepcopy(isp_cfg)

    if serdes_pair_id:
        pair = SERDES_PAIRS[serdes_pair_id]
        serializer_id = serializer_id or pair["serializer_id"]
        deserializer_id = deserializer_id or pair["deserializer_id"]

    if imager_id:
        imager = IMAGERS[imager_id]
        s_cfg["sensor"] = {
            "part": imager["part"],
            "width": imager["width"],
            "height": imager["height"],
            "fps": imager["fps"],
            "bpp": imager["bpp"],
            "format": imager["format"],
        }
        csi2 = s_cfg.setdefault("csi2", {})
        vcs = csi2.get("virtual_channels")
        if isinstance(vcs, list) and vcs:
            # Update primary stream (or all streams if single-link scenario)
            target_vcs = vcs if not s_cfg.get("links") else [vcs[0]]
            for vc in target_vcs:
                vc["width"] = imager["width"]
                vc["height"] = imager["height"]
                vc["fps"] = imager["fps"]
                vc["bpp"] = imager["bpp"]
                vc["data_type"] = imager["format"]

        meta = csi2.setdefault("embedded_metadata", {})
        for key, val in (
            ("embedded_lines_top", imager["embedded_lines_top"]),
            ("embedded_lines_bottom", imager["embedded_lines_bottom"]),
            ("metadata_offset_bytes", imager["metadata_offset_bytes"]),
        ):
            cur = meta.get(key)
            if isinstance(cur, dict):
                cur["expected"] = val
            else:
                meta[key] = {"expected": val, "configured": val}

        i2c = s_cfg.setdefault("i2c", {})
        cur_boot = float(i2c.get("min_boot_delay_ms", 0.0))
        i2c["min_boot_delay_ms"] = max(cur_boot, float(imager["min_boot_delay_ms"]))

        if isinstance(s_cfg.get("links"), list) and s_cfg["links"]:
            s_cfg["links"][0]["sensor"] = deepcopy(s_cfg["sensor"])

    if serializer_id:
        ser = SERIALIZERS[serializer_id]
        s_cfg["serializer"] = {
            "part": ser["part"],
            "protocol": ser["protocol"],
            "i2c_addr": ser["i2c_addr"],
        }
        s_cfg["link_protocol"] = ser["protocol"]
        s_cfg["serdes_link_rate_mbps"] = ser["serdes_link_rate_mbps"]
        i2c = s_cfg.setdefault("i2c", {})
        i2c["max_i2c_freq_khz"] = min(float(i2c.get("max_i2c_freq_khz", ser["max_i2c_freq_khz"])), float(ser["max_i2c_freq_khz"]))
        i2c["min_boot_delay_ms"] = max(float(i2c.get("min_boot_delay_ms", 0.0)), float(ser["min_boot_delay_ms"]))
        if isinstance(s_cfg.get("links"), list) and s_cfg["links"]:
            s_cfg["links"][0]["serializer"] = deepcopy(s_cfg["serializer"])
            s_cfg["links"][0]["link_protocol"] = ser["protocol"]
            s_cfg["links"][0]["serdes_link_rate_mbps"] = ser["serdes_link_rate_mbps"]

    if deserializer_id:
        des = DESERIALIZERS[deserializer_id]
        s_cfg["deserializer"] = {
            "part": des["part"],
            "protocol": des["protocol"],
            "i2c_addr": des["i2c_addr"],
        }
        i2c = s_cfg.setdefault("i2c", {})
        i2c["max_i2c_freq_khz"] = min(float(i2c.get("max_i2c_freq_khz", des["max_i2c_freq_khz"])), float(des["max_i2c_freq_khz"]))
        if isinstance(s_cfg.get("links"), list) and s_cfg["links"]:
            s_cfg["links"][0]["deserializer"] = deepcopy(s_cfg["deserializer"])

    if soc_id:
        soc = SOC_RECEIVERS[soc_id]
        s_cfg["soc_receiver"] = {"part": soc["part"], "interface": soc["interface"]}

    if isp_profile_id:
        prof = ISP_PROFILES[isp_profile_id]
        i_cfg["candidate"] = {
            "version": prof["version"],
            "params": deepcopy(prof["params"]),
            "metrics": deepcopy(prof["metrics"]),
        }

    resolved_id = str(
        scenario_id or s_cfg.get("scenario_id") or t_cfg.get("scenario_id") or "custom_variant"
    )
    serdes_report = validate_serdes(s_cfg)
    trace_report = analyze_trace(t_cfg)
    iq_report = evaluate_iq(i_cfg)
    synthesis = synthesize_triage(
        resolved_id, s_cfg, t_cfg, i_cfg, serdes_report, trace_report, iq_report
    )
    report = {
        "schema_version": "1.0.0",
        "scenario_id": resolved_id,
        "overall_status": synthesis["overall_status"],
        "severity": synthesis["severity"],
        "primary_domain": synthesis["primary_domain"],
        "serdes_report": serdes_report,
        "trace_report": trace_report,
        "iq_report": iq_report,
        "triage_synthesis": synthesis,
    }
    report["component_attribution"] = attribute_report_components(s_cfg, i_cfg, report)
    return report


def evaluate_variant_matrix(
    serdes_cfg: dict[str, Any],
    trace_cfg: dict[str, Any],
    isp_cfg: dict[str, Any],
    *,
    scenario_id: str | None = None,
    imager_ids: Sequence[str] | None = None,
    serdes_pair_ids: Sequence[str] | None = None,
) -> dict[str, Any]:
    """Evaluate a single scenario across an Imager × SerDes Pair matrix."""
    selected_imagers = list(imager_ids) if imager_ids else list(IMAGERS.keys())
    selected_pairs = list(serdes_pair_ids) if serdes_pair_ids else list(SERDES_PAIRS.keys())

    cells: list[dict[str, Any]] = []
    for img_id in selected_imagers:
        for pair_id in selected_pairs:
            rep = simulate_component_swap(
                serdes_cfg,
                trace_cfg,
                isp_cfg,
                scenario_id=scenario_id,
                imager_id=img_id,
                serdes_pair_id=pair_id,
            )
            sm = rep["serdes_report"]["metrics"]
            cells.append(
                {
                    "imager_id": img_id,
                    "imager_part": IMAGERS[img_id]["part"],
                    "serdes_pair_id": pair_id,
                    "serdes_label": SERDES_PAIRS[pair_id]["label"],
                    "protocol": sm["protocol"],
                    "overall_status": rep["overall_status"],
                    "serdes_status": rep["serdes_report"]["status"],
                    "trace_status": rep["trace_report"]["status"],
                    "iq_status": rep["iq_report"]["status"],
                    "severity": rep["severity"],
                    "bandwidth_utilization_pct": sm["bandwidth_utilization_pct"],
                    "raw_pixel_rate_mbps": sm["raw_pixel_rate_mbps"],
                    "finding_rules": [
                        f["rule"]
                        for f in (
                            rep["serdes_report"]["findings"]
                            + rep["trace_report"]["findings"]
                            + rep["iq_report"]["findings"]
                        )
                    ],
                    "root_cause_title": rep["triage_synthesis"]["root_cause_title"],
                }
            )

    return {
        "schema_version": "1.0.0",
        "scenario_id": str(scenario_id or serdes_cfg.get("scenario_id") or "custom"),
        "imagers": [IMAGERS[i] for i in selected_imagers],
        "serdes_pairs": [SERDES_PAIRS[p] for p in selected_pairs],
        "cells": cells,
    }


def build_component_coverage_matrix(fixtures_dir: str | Path) -> dict[str, Any]:
    """Build a Scenario × Component attribution matrix across all fixture bundles."""
    batch = analyze_all_bundles(fixtures_dir)
    rows: list[dict[str, Any]] = []
    by_component: dict[str, dict[str, Any]] = {}

    for report in batch["scenarios"]:
        bundle_dir = Path(fixtures_dir) / report["scenario_id"]
        from .common import load_json

        s_cfg = load_json(bundle_dir / "serdes_config.json")
        i_cfg = load_json(bundle_dir / "isp_params.json")
        attribution = attribute_report_components(s_cfg, i_cfg, report)
        rows.append(
            {
                "scenario_id": report["scenario_id"],
                "overall_status": report["overall_status"],
                "severity": report["severity"],
                "primary_domain": report["primary_domain"],
                "stages": attribution,
            }
        )
        for stage, info in attribution.items():
            for part in info["parts"]:
                entry = by_component.setdefault(
                    part,
                    {
                        "component": part,
                        "stage": stage,
                        "stage_label": info["label"],
                        "scenarios": [],
                        "tests_evaluated": info["tests_evaluated"],
                        "rules_triggered": [],
                    },
                )
                entry["scenarios"].append(
                    {
                        "scenario_id": report["scenario_id"],
                        "stage_status": info["status"],
                        "overall_status": report["overall_status"],
                        "rules_triggered": info["rules_triggered"],
                    }
                )
                for rule in info["rules_triggered"]:
                    if rule not in entry["rules_triggered"]:
                        entry["rules_triggered"].append(rule)

    return {
        "schema_version": "1.0.0",
        "total_scenarios": batch["total_scenarios"],
        "rows": rows,
        "by_component": sorted(by_component.values(), key=lambda x: (STAGE_ORDER.index(x["stage"]), x["component"])),
    }


def render_variant_matrix_markdown(matrix: dict[str, Any]) -> str:
    """Render an Imager × SerDes variant matrix for a single scenario as Markdown."""
    lines: list[str] = [
        f"# Hardware Variant Matrix — `{matrix['scenario_id']}`",
        "",
        "| Imager | " + " | ".join(p["label"] for p in matrix["serdes_pairs"]) + " |",
        "| --- | " + " | ".join("---" for _ in matrix["serdes_pairs"]) + " |",
    ]
    lookup = {(c["imager_id"], c["serdes_pair_id"]): c for c in matrix["cells"]}
    for img in matrix["imagers"]:
        row_cells = []
        for pair in matrix["serdes_pairs"]:
            cell = lookup[(img["id"], pair["id"])]
            row_cells.append(
                f"**{cell['serdes_status']}** (`{cell['bandwidth_utilization_pct']}%` CSI)"
            )
        lines.append(f"| `{img['part']}` | " + " | ".join(row_cells) + " |")
    lines.append("")
    return "\n".join(lines)
