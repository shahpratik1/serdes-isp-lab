"""Comprehensive pytest suite for serdes_isp engine, fixtures, CLI determinism, and edge cases."""

from __future__ import annotations

import json
import subprocess
import sys
import tomllib
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from serdes_isp import (
    analyze_all_bundles,
    analyze_bundle,
    analyze_trace,
    attribute_report_components,
    build_component_coverage_matrix,
    evaluate_iq,
    evaluate_variant_matrix,
    render_batch_markdown,
    render_markdown_brief,
    simulate_component_swap,
    validate_serdes,
)

REQUIRED_REPORT_KEYS = {
    "schema_version",
    "scenario_id",
    "overall_status",
    "severity",
    "primary_domain",
    "serdes_report",
    "trace_report",
    "iq_report",
    "triage_synthesis",
}

REQUIRED_MARKDOWN_HEADINGS = [
    "# Supplier Escalation Brief",
    "## Executive Summary & Triage Verdict",
    "## Hardware & Pipeline Configuration",
    "## Deterministic Diagnostic Findings",
    "## Key Telemetry & Quantitative Evidence",
    "## Reproduction Steps & Requested Supplier Actions",
]


def _healthy_serdes(protocol: str = "GMSL2") -> dict:
    return {
        "link_protocol": protocol,
        "serdes_link_rate_mbps": 12000 if protocol in ("GMSL3", "FPD-Link IV", "ASA-ML") else 6000,
        "sensor": {"part": "Sony IMX728", "width": 3840, "height": 2160, "fps": 30, "bpp": 12},
        "serializer": {"part": "SER-A", "protocol": protocol},
        "deserializer": {"part": "DES-B", "protocol": protocol},
        "soc_receiver": {"part": "Orin CSI-2"},
        "csi2": {
            "phy_type": "D-PHY",
            "tx_lanes": 4,
            "rx_lanes": 4,
            "tx_lane_rate_mbps": 1500,
            "rx_lane_rate_mbps": 1500,
            "protocol_overhead_factor": 1.20,
            "virtual_channels": [
                {"stream_id": "cam0", "csi_port": "CSI0", "tx_vc_id": 0, "rx_vc_id": 0}
            ],
            "embedded_metadata": {
                "embedded_lines_top": {"expected": 2, "configured": 2},
                "embedded_lines_bottom": {"expected": 0, "configured": 0},
                "metadata_offset_bytes": {"expected": 128, "configured": 128},
            },
        },
        "i2c": {
            "reset_to_i2c_ms": 8.0,
            "min_boot_delay_ms": 5.0,
            "i2c_freq_khz": 400,
            "max_i2c_freq_khz": 400,
            "init_sequence": [
                {"op": "write", "device": "SER-A", "reg": "0x0010", "val": "0x80", "is_soft_reset": True, "sleep_ms": 5.0},
                {"op": "write", "device": "SER-A", "reg": "0x0330", "val": "0x04"},
            ],
            "register_readbacks": [
                {"device": "SER-A", "reg": "0x0330", "name": "LANE_CFG", "expected": "0x04", "actual": "0x04"}
            ],
        },
        "power_rails": [
            {"rail": "DOVDD_1V8", "order_expected": 1, "order_actual": 1, "turn_on_ms": 0.0, "min_gap_after_prev_ms": 0.0},
            {"rail": "AVDD_2V8", "order_expected": 2, "order_actual": 2, "turn_on_ms": 2.0, "min_gap_after_prev_ms": 1.0},
        ],
        "link_health": {
            "link_margin_db": 7.5,
            "temperature_c": 60.0,
            "aeq_locked": True,
            "aeq_oscillation": False,
            "aeq_retrain_count": 0,
            "link_locked": True,
        },
    }


def _healthy_trace() -> dict:
    frames = [
        {
            "frame_id": idx,
            "ts_ms": round(idx * 33.3333, 2),
            "vsync_jitter_ms": 0.2,
            "latency_ms": 10.0,
            "dmabuf_free_count": 3,
            "dropped": False,
        }
        for idx in range(30)
    ]
    return {
        "target_fps": 30.0,
        "nominal_latency_ms": 10.0,
        "v4l2": {"allocator": "vb2-dma-contig", "dmabuf_ring_size": 4},
        "pcap_csi_summary": {"csi_crc_errors": 0, "csi_ecc_errors": 0},
        "frames": frames,
        "events": [{"ts_ms": 100.0, "type": "sched_wakeup", "cpu": 1, "irq_delay_ms": 0.4, "sched_latency_ms": 0.8}],
    }


def _healthy_isp() -> dict:
    return {
        "baseline": {
            "version": "v1.0",
            "params": {"tone_mapping_knee": 0.65, "ltm_gain": 1.30},
            "metrics": {"highlight_clipping_pct": 0.8, "shadow_noise_floor_db": -41.5, "awb_delta_e": 1.5, "edge_mtf50": 0.40},
        },
        "candidate": {
            "version": "v1.0",
            "params": {"tone_mapping_knee": 0.65, "ltm_gain": 1.30},
            "metrics": {"highlight_clipping_pct": 0.9, "shadow_noise_floor_db": -41.2, "awb_delta_e": 1.6, "edge_mtf50": 0.40},
        },
    }


def test_pyproject_zero_dependencies(repo_root: Path) -> None:
    data = tomllib.loads((repo_root / "core" / "pyproject.toml").read_text(encoding="utf-8"))
    project = data["project"]
    assert project["requires-python"] == ">=3.11"
    assert project["dependencies"] == []
    assert project["scripts"]["serdes-isp"] == "serdes_isp.cli:main"


@pytest.mark.parametrize(
    "scenario_name",
    [
        "scenario_1_gmsl_crc_drop",
        "scenario_2_v4l2_dma_starvation",
        "scenario_3_hdr_awb_regression",
        "scenario_4_fpdlink_vc_bringup",
        "scenario_5_fpdlink4_margin_warn",
        "scenario_6_orin_multicam_healthy",
        "scenario_7_orin_multicam_stress",
    ],
)
def test_fixture_bundles_complete_and_valid_svg(fixtures_dir: Path, scenario_name: str) -> None:
    bundle = fixtures_dir / scenario_name
    for fname in ("serdes_config.json", "linux_trace.json", "isp_params.json", "telemetry_chart.svg"):
        assert (bundle / fname).is_file(), f"Missing {fname} in {bundle}"
    svg_root = ET.fromstring((bundle / "telemetry_chart.svg").read_text(encoding="utf-8"))
    assert svg_root.tag.endswith("svg")


def test_scenario_1_gmsl_crc_drop(fixtures_dir: Path) -> None:
    report = analyze_bundle(fixtures_dir / "scenario_1_gmsl_crc_drop")
    assert set(report.keys()) == REQUIRED_REPORT_KEYS
    assert report["schema_version"] == "1.0.0"
    assert report["overall_status"] == "FAIL"
    assert report["severity"] == "P0"
    assert report["primary_domain"] == "serdes"
    assert report["iq_report"]["status"] == "PASS"

    sm = report["serdes_report"]["metrics"]
    assert sm["protocol"] == "GMSL2"
    assert sm["link_margin_db"] == 2.1
    assert sm["temperature_c"] == 105.0
    assert sm["aeq_oscillation"] is True
    assert sm["reset_to_i2c_ms"] == 2.0
    assert sm["min_boot_delay_ms"] == 5.0
    assert sm["metadata_offset_bytes_expected"] == 128
    assert sm["metadata_offset_bytes_configured"] == 64

    tm = report["trace_report"]["metrics"]
    assert tm["csi_crc_errors"] == 14
    assert tm["csi_ecc_errors"] == 47
    assert tm["total_frames"] == 120
    assert tm["dropped_frames"] == 4
    assert tm["drop_rate_pct"] == 3.33


def test_scenario_2_v4l2_dma_starvation(fixtures_dir: Path) -> None:
    report = analyze_bundle(fixtures_dir / "scenario_2_v4l2_dma_starvation")
    assert set(report.keys()) == REQUIRED_REPORT_KEYS
    assert report["overall_status"] == "FAIL"
    assert report["severity"] == "P0"
    assert report["primary_domain"] == "media_trace"
    assert report["serdes_report"]["status"] == "PASS"
    assert report["serdes_report"]["metrics"]["link_margin_db"] == 8.4
    assert report["iq_report"]["status"] == "PASS"

    tm = report["trace_report"]["metrics"]
    assert tm["min_dmabuf_free_count"] == 0
    assert tm["dmabuf_starvation_events"] == 5
    assert tm["dropped_frames"] == 3
    assert tm["latency_ms_max"] == 28.5
    assert tm["vsync_jitter_ms_p95"] == 4.2
    assert tm["max_irq_delay_ms"] > 3.0
    assert tm["max_sched_latency_ms"] > 5.0


def test_scenario_3_hdr_awb_regression(fixtures_dir: Path) -> None:
    bundle = fixtures_dir / "scenario_3_hdr_awb_regression"
    report = analyze_bundle(bundle)
    assert set(report.keys()) == REQUIRED_REPORT_KEYS
    assert report["overall_status"] == "FAIL"
    assert report["severity"] == "P1"
    assert report["primary_domain"] == "isp_iq"
    assert report["serdes_report"]["status"] == "PASS"
    assert report["serdes_report"]["metrics"]["link_margin_db"] == 7.9
    assert report["trace_report"]["status"] == "PASS"
    assert report["trace_report"]["metrics"]["dropped_frames"] == 0
    assert report["trace_report"]["metrics"]["latency_ms_max"] == 10.6

    im = report["iq_report"]["metrics"]
    assert im["highlight_clipping_baseline_pct"] == 0.9
    assert im["highlight_clipping_candidate_pct"] == 8.6
    assert im["highlight_clipping_delta_pct"] == 7.7
    assert im["shadow_noise_baseline_db"] == -41.2
    assert im["shadow_noise_candidate_db"] == -32.8
    assert im["shadow_noise_delta_db"] == 8.4
    assert im["awb_delta_e_baseline"] == 1.8
    assert im["awb_delta_e_candidate"] == 6.4
    assert im["awb_delta_e_shift"] == 4.6
    assert im["edge_mtf50_delta_pct"] == -18.4

    diff_names = {d["param"] for d in report["iq_report"]["param_diffs"]}
    assert {
        "tone_mapping_knee",
        "ltm_gain",
        "exposure_hdr_ratio",
        "awb_r_gain",
        "awb_b_gain",
        "denoise_3d_strength",
    }.issubset(diff_names)

    raw_isp = json.loads((bundle / "isp_params.json").read_text(encoding="utf-8"))
    assert len(raw_isp["tonal_curve"]) >= 10
    assert len(raw_isp["histogram"]) >= 8
    assert len(raw_isp["macbeth_patches"]) == 24
    assert im["macbeth_summary"]["patch_count"] == 24


def test_healthy_pipeline_passes_cleanly(tmp_path: Path) -> None:
    (tmp_path / "serdes_config.json").write_text(json.dumps(_healthy_serdes("FPD-Link IV")), encoding="utf-8")
    (tmp_path / "linux_trace.json").write_text(json.dumps(_healthy_trace()), encoding="utf-8")
    (tmp_path / "isp_params.json").write_text(json.dumps(_healthy_isp()), encoding="utf-8")

    report = analyze_bundle(tmp_path)
    assert report["overall_status"] == "PASS"
    assert report["severity"] == "NONE"
    assert report["primary_domain"] == "none"
    assert report["serdes_report"]["findings"] == []
    assert report["trace_report"]["findings"] == []
    assert report["iq_report"]["findings"] == []


@pytest.mark.parametrize(
    "scenario_name",
    [
        "scenario_1_gmsl_crc_drop",
        "scenario_2_v4l2_dma_starvation",
        "scenario_3_hdr_awb_regression",
        "scenario_4_fpdlink_vc_bringup",
        "scenario_5_fpdlink4_margin_warn",
        "scenario_6_orin_multicam_healthy",
        "scenario_7_orin_multicam_stress",
    ],
)
def test_cli_json_and_markdown_determinism(
    repo_root: Path, fixtures_dir: Path, tmp_path: Path, scenario_name: str
) -> None:
    bundle = fixtures_dir / scenario_name
    out_a = tmp_path / "run_a"
    out_b = tmp_path / "run_b"

    cmd_base = [
        sys.executable,
        "-m",
        "serdes_isp.cli",
        "analyze",
        "--bundle",
        str(bundle),
        "--format",
        "both",
    ]
    res_a = subprocess.run(cmd_base + ["--output-dir", str(out_a)], cwd=repo_root, capture_output=True, text=True, check=True)
    res_b = subprocess.run(cmd_base + ["--output-dir", str(out_b)], cwd=repo_root, capture_output=True, text=True, check=True)

    assert res_a.stdout == res_b.stdout

    json_a = (out_a / f"{scenario_name}_report.json").read_text(encoding="utf-8")
    json_b = (out_b / f"{scenario_name}_report.json").read_text(encoding="utf-8")
    assert json_a == json_b
    parsed = json.loads(json_a)
    assert set(parsed.keys()) == REQUIRED_REPORT_KEYS
    assert parsed["scenario_id"] == scenario_name

    md_a = (out_a / f"{scenario_name}_escalation_brief.md").read_text(encoding="utf-8")
    md_b = (out_b / f"{scenario_name}_escalation_brief.md").read_text(encoding="utf-8")
    assert md_a == md_b
    for heading in REQUIRED_MARKDOWN_HEADINGS:
        assert heading in md_a


def test_cli_individual_file_flags_and_strict_exit(repo_root: Path, fixtures_dir: Path) -> None:
    bundle = fixtures_dir / "scenario_1_gmsl_crc_drop"
    res = subprocess.run(
        [
            sys.executable,
            "-m",
            "serdes_isp.cli",
            "analyze",
            "--serdes",
            str(bundle / "serdes_config.json"),
            "--trace",
            str(bundle / "linux_trace.json"),
            "--isp",
            str(bundle / "isp_params.json"),
            "--scenario-id",
            "custom_override",
            "--format",
            "json",
            "--strict",
        ],
        cwd=repo_root,
        capture_output=True,
        text=True,
    )
    assert res.returncode == 1
    parsed = json.loads(res.stdout)
    assert parsed["scenario_id"] == "custom_override"
    assert parsed["overall_status"] == "FAIL"

    missing = subprocess.run(
        [
            sys.executable,
            "-m",
            "serdes_isp.cli",
            "analyze",
            "--bundle",
            str(fixtures_dir / "nonexistent_bundle"),
        ],
        cwd=repo_root,
        capture_output=True,
        text=True,
    )
    assert missing.returncode == 2


@pytest.mark.parametrize("protocol", ["GMSL2", "GMSL3", "FPD-Link III", "FPD-Link IV", "ASA-ML"])
def test_supported_serdes_protocols_pass(protocol: str) -> None:
    cfg = _healthy_serdes(protocol)
    report = validate_serdes(cfg)
    assert report["status"] == "PASS"
    assert report["metrics"]["protocol"] == protocol


def test_serdes_edge_cases_lanes_vc_bandwidth_and_metadata() -> None:
    # 1. Protocol mismatch + lane mismatch + rate mismatch + oversubscribed bandwidth
    cfg = _healthy_serdes("GMSL3")
    cfg["deserializer"] = {"part": "DS90UB9702", "protocol": "FPD-Link IV"}
    cfg["csi2"]["tx_lanes"] = 4
    cfg["csi2"]["rx_lanes"] = 2
    cfg["csi2"]["tx_lane_rate_mbps"] = 1500
    cfg["csi2"]["rx_lane_rate_mbps"] = 1200
    cfg["csi2"]["virtual_channels"] = [
        {"stream_id": "cam_a", "csi_port": "CSI0", "tx_vc_id": 0, "rx_vc_id": 1, "width": 3840, "height": 2160, "fps": 30, "bpp": 12},
        {"stream_id": "cam_b", "csi_port": "CSI0", "tx_vc_id": 0, "rx_vc_id": 0, "width": 1920, "height": 1080, "fps": 30, "bpp": 12},
    ]
    cfg["csi2"]["embedded_metadata"] = {
        "embedded_lines_top": {"expected": 2, "configured": 0},
        "embedded_lines_bottom": {"expected": 2, "configured": 1},
        "metadata_offset_bytes": {"expected": 128, "configured": 64},
    }
    report = validate_serdes(cfg)
    rules = {f["rule"] for f in report["findings"]}
    assert report["status"] == "FAIL"
    assert {
        "serdes_protocol_mismatch",
        "csi_lane_count_mismatch",
        "csi_lane_rate_mismatch",
        "csi_bandwidth_oversubscribed",
        "vc_id_mapping_mismatch",
        "vc_id_collision",
        "embedded_lines_top_mismatch",
        "embedded_lines_bottom_mismatch",
        "metadata_offset_bytes_mismatch",
    }.issubset(rules)


def test_serdes_edge_cases_i2c_power_rails_registers_and_margin_warn() -> None:
    # Warning-only margin (3.0 <= 4.2 < 5.0)
    warn_cfg = _healthy_serdes("GMSL3")
    warn_cfg["link_health"]["link_margin_db"] = 4.2
    warn_rep = validate_serdes(warn_cfg)
    assert warn_rep["status"] == "WARN"
    assert warn_rep["severity"] == "P2"
    assert warn_rep["findings"][0]["rule"] == "link_margin_warning"

    # I2C frequency > max, missing post-soft-reset sleep, power-rail order/gap violations, register diff
    bad_cfg = _healthy_serdes("FPD-Link IV")
    bad_cfg["i2c"]["i2c_freq_khz"] = 1000
    bad_cfg["i2c"]["max_i2c_freq_khz"] = 400
    bad_cfg["i2c"]["init_sequence"] = [
        {"op": "write", "device": "DS90UB971", "reg": "0x01", "val": "0x02", "is_soft_reset": True},
        {"op": "write", "device": "DS90UB971", "reg": "0x02", "val": "0x73"},
    ]
    bad_cfg["power_rails"] = [
        {"rail": "DOVDD_1V8", "order_expected": 1, "order_actual": 2, "turn_on_ms": 0.5, "min_gap_after_prev_ms": 1.0},
        {"rail": "AVDD_2V8", "order_expected": 2, "order_actual": 1, "turn_on_ms": 0.0, "min_gap_after_prev_ms": 0.0},
    ]
    bad_cfg["i2c"]["register_readbacks"] = [
        {"device": "DS90UB9702", "reg": "0x33", "name": "CSI_CTL", "expected": "0x03", "actual": "0x01"}
    ]
    bad_rep = validate_serdes(bad_cfg)
    rules = {f["rule"] for f in bad_rep["findings"]}
    assert bad_rep["status"] == "FAIL"
    assert {
        "i2c_frequency_exceeded",
        "missing_post_soft_reset_sleep",
        "power_rail_order_violation",
        "power_rail_gap_violation",
        "register_readback_diff",
    }.issubset(rules)


def test_trace_and_iq_edge_cases() -> None:
    # Trace: DMA-BUF low headroom warning (=1), minor ECC (=4), and latency spike >=15ms even below 25ms total
    trace_warn = _healthy_trace()
    trace_warn["frames"][5]["dmabuf_free_count"] = 1
    trace_warn["pcap_csi_summary"]["csi_ecc_errors"] = 4
    warn_rep = analyze_trace(trace_warn)
    assert warn_rep["status"] == "WARN"
    assert {f["rule"] for f in warn_rep["findings"]} == {"dmabuf_low_headroom", "csi_ecc_errors_present"}

    trace_spike = _healthy_trace()
    trace_spike["nominal_latency_ms"] = 8.0
    trace_spike["frames"][10]["latency_ms"] = 23.5  # +15.5ms >= 15ms even though < 25ms
    spike_rep = analyze_trace(trace_spike)
    assert spike_rep["status"] == "FAIL"
    assert "pipeline_latency_spike_critical" in {f["rule"] for f in spike_rep["findings"]}

    # IQ: oversharpening (> +20% MTF50) & delta-only triggers
    iq_over = _healthy_isp()
    iq_over["candidate"]["params"]["sharpen_gain"] = 1.9
    iq_over["candidate"]["metrics"]["edge_mtf50"] = 0.50  # +25.0%
    iq_over["candidate"]["metrics"]["highlight_clipping_pct"] = 2.4  # <=2.5 but delta +1.6 > 1.5
    iq_over["candidate"]["metrics"]["shadow_noise_floor_db"] = -38.5  # <=-34.0 but delta +3.0 > 2.0
    iq_over["candidate"]["metrics"]["awb_delta_e"] = 3.8  # <=4.0 but shift +2.3 > 2.0
    iq_rep = evaluate_iq(iq_over)
    assert iq_rep["status"] == "FAIL"
    assert {f["rule"] for f in iq_rep["findings"]} == {
        "hdr_highlight_clipping_regression",
        "shadow_noise_floor_regression",
        "awb_delta_e_regression",
        "edge_mtf50_regression",
    }

    # Ensure brief renders cleanly on PASS report too
    pass_report = {
        "schema_version": "1.0.0",
        "scenario_id": "healthy_check",
        "overall_status": "PASS",
        "severity": "NONE",
        "primary_domain": "none",
        "serdes_report": validate_serdes(_healthy_serdes()),
        "trace_report": analyze_trace(_healthy_trace()),
        "iq_report": evaluate_iq(_healthy_isp()),
        "triage_synthesis": {
            "primary_domain": "none",
            "secondary_domains": [],
            "overall_status": "PASS",
            "severity": "NONE",
            "root_cause_title": "Pipeline Healthy",
            "root_cause_summary": "All checks passed.",
            "causal_chain": ["All passed."],
            "escalation_owner": "None",
            "hardware_pipeline": {
                "sensor": "IMX728",
                "sensor_mode": "3840x2160 @ 30 fps",
                "serializer": "SER-A",
                "deserializer": "DES-B",
                "link_protocol": "GMSL2",
                "soc_receiver": "Orin CSI-2",
                "csi2_config": "4x1500 Mbps (D-PHY)",
                "v4l2_allocator": "vb2-dma-contig",
                "dmabuf_ring_size": 4,
                "isp_baseline_version": "v1.0",
                "isp_candidate_version": "v1.0",
                "operating_temp_c": 60.0,
            },
            "reproduction_steps": ["Step 1"],
            "requested_supplier_actions": ["None"],
        },
    }
    md = render_markdown_brief(pass_report)
    for heading in REQUIRED_MARKDOWN_HEADINGS:
        assert heading in md


def test_scenarios_4_and_5_fpdlink_variants(fixtures_dir: Path) -> None:
    rep4 = analyze_bundle(fixtures_dir / "scenario_4_fpdlink_vc_bringup")
    assert rep4["overall_status"] == "FAIL"
    assert rep4["severity"] == "P0"
    assert rep4["primary_domain"] == "serdes"
    rules4 = {f["rule"] for f in rep4["serdes_report"]["findings"]}
    assert {
        "csi_lane_count_mismatch",
        "i2c_frequency_exceeded",
        "missing_post_soft_reset_sleep",
        "power_rail_order_violation",
        "register_readback_diff",
        "vc_id_collision",
    }.issubset(rules4)

    rep5 = analyze_bundle(fixtures_dir / "scenario_5_fpdlink4_margin_warn")
    assert rep5["overall_status"] == "WARN"
    assert rep5["severity"] == "P2"
    assert rep5["primary_domain"] == "serdes"
    assert rep5["serdes_report"]["metrics"]["protocol"] == "FPD-Link IV"
    assert rep5["serdes_report"]["metrics"]["link_margin_db"] == 4.1
    assert {"aeq_lock_instability", "link_margin_warning", "thermal_soak_warning"}.issubset(
        {f["rule"] for f in rep5["serdes_report"]["findings"]}
    )


def test_scenarios_6_and_7_orin_multicam_suite(fixtures_dir: Path) -> None:
    rep6 = analyze_bundle(fixtures_dir / "scenario_6_orin_multicam_healthy")
    assert set(rep6.keys()) == REQUIRED_REPORT_KEYS
    assert rep6["overall_status"] == "PASS"
    assert rep6["severity"] == "NONE"
    assert rep6["primary_domain"] == "none"
    assert rep6["serdes_report"]["status"] == "PASS"
    assert rep6["trace_report"]["status"] == "PASS"
    assert rep6["iq_report"]["status"] == "PASS"
    assert rep6["serdes_report"]["metrics"]["link_count"] == 5
    links6 = rep6["serdes_report"]["links"]
    assert len(links6) == 5
    assert {lk["protocol"] for lk in links6} == {"GMSL2", "FPD-Link III", "GMSL3", "FPD-Link IV"}
    assert all(lk["status"] == "PASS" for lk in links6)

    rep7 = analyze_bundle(fixtures_dir / "scenario_7_orin_multicam_stress")
    assert set(rep7.keys()) == REQUIRED_REPORT_KEYS
    assert rep7["overall_status"] == "FAIL"
    assert rep7["severity"] == "P0"
    assert rep7["primary_domain"] == "serdes"
    assert set(rep7["triage_synthesis"]["secondary_domains"]) == {"media_trace", "isp_iq"}
    links7 = {lk["link_id"]: lk for lk in rep7["serdes_report"]["links"]}
    assert len(links7) == 5
    assert links7["cam0_front_imx728"]["status"] == "FAIL"
    assert links7["cam1_surround_ar0823"]["status"] == "FAIL"
    assert links7["cam4_side_ar0233"]["status"] == "WARN"
    rules7 = {f["rule"] for f in rep7["serdes_report"]["findings"]}
    assert {
        "vc_id_collision",
        "vc_id_mapping_mismatch",
        "link_margin_critical",
        "reset_to_i2c_boot_delay_violation",
        "register_readback_diff",
        "link_margin_warning",
    }.issubset(rules7)
    md7 = render_markdown_brief(rep7)
    assert "### Multi-Camera SerDes Chain Breakdown" in md7
    assert "cam0_front_imx728" in md7


def test_analyze_all_bundles_and_cli_batch_determinism(
    repo_root: Path, fixtures_dir: Path, tmp_path: Path
) -> None:
    batch = analyze_all_bundles(fixtures_dir)
    assert batch["total_scenarios"] == 7
    assert batch["passed_count"] == 1
    assert batch["warn_count"] == 1
    assert batch["failed_count"] == 5
    assert batch["overall_status"] == "FAIL"
    assert [s["scenario_id"] for s in batch["scenarios"]] == [
        "scenario_1_gmsl_crc_drop",
        "scenario_2_v4l2_dma_starvation",
        "scenario_3_hdr_awb_regression",
        "scenario_4_fpdlink_vc_bringup",
        "scenario_5_fpdlink4_margin_warn",
        "scenario_6_orin_multicam_healthy",
        "scenario_7_orin_multicam_stress",
    ]
    md = render_batch_markdown(batch)
    assert "# Multi-Scenario Diagnostic Matrix Report" in md
    assert "scenario_6_orin_multicam_healthy" in md
    assert "scenario_7_orin_multicam_stress" in md

    out_dir = tmp_path / "batch_out"
    res = subprocess.run(
        [
            sys.executable,
            "-m",
            "serdes_isp.cli",
            "analyze-all",
            "--fixtures-dir",
            str(fixtures_dir),
            "--format",
            "both",
            "--output-dir",
            str(out_dir),
            "--strict",
        ],
        cwd=repo_root,
        capture_output=True,
        text=True,
    )
    assert res.returncode == 1
    written_json = json.loads((out_dir / "batch_matrix_report.json").read_text(encoding="utf-8"))
    assert written_json == batch
    written_md = (out_dir / "batch_matrix_report.md").read_text(encoding="utf-8")
    assert written_md.strip() == md.strip()


def test_component_attribution_swap_and_variant_matrix(repo_root: Path, fixtures_dir: Path) -> None:
    s1 = fixtures_dir / "scenario_1_gmsl_crc_drop"
    s1_serdes = json.loads((s1 / "serdes_config.json").read_text(encoding="utf-8"))
    s1_trace = json.loads((s1 / "linux_trace.json").read_text(encoding="utf-8"))
    s1_isp = json.loads((s1 / "isp_params.json").read_text(encoding="utf-8"))
    s1_rep = analyze_bundle(s1)

    attr = attribute_report_components(s1_serdes, s1_isp, s1_rep)
    assert set(attr.keys()) == {"imager", "serializer", "link", "deserializer", "soc_capture", "isp"}
    assert attr["imager"]["status"] == "FAIL"
    assert attr["serializer"]["status"] == "FAIL"
    assert attr["link"]["status"] == "FAIL"
    assert attr["isp"]["status"] == "PASS"

    # Swapping mismatched serializer + deserializer triggers serdes_protocol_mismatch
    mismatch = simulate_component_swap(
        s1_serdes,
        s1_trace,
        s1_isp,
        imager_id="IMX623",
        serializer_id="MAX96717",
        deserializer_id="DS90UB960",
    )
    assert mismatch["overall_status"] == "FAIL"
    assert "serdes_protocol_mismatch" in {f["rule"] for f in mismatch["serdes_report"]["findings"]}

    # Swapping healthy Scenario 2 hardware with IMX728 (128B metadata) + DS90UB971/DS90UB9702 keeps SerDes PASS
    s2 = fixtures_dir / "scenario_2_v4l2_dma_starvation"
    s2_serdes = json.loads((s2 / "serdes_config.json").read_text(encoding="utf-8"))
    s2_trace = json.loads((s2 / "linux_trace.json").read_text(encoding="utf-8"))
    s2_isp = json.loads((s2 / "isp_params.json").read_text(encoding="utf-8"))
    swapped_ok = simulate_component_swap(
        s2_serdes,
        s2_trace,
        s2_isp,
        imager_id="IMX728",
        serdes_pair_id="DS90UB971_FPD4",
        isp_profile_id="REGRESSION_V2_4_RC3",
    )
    assert swapped_ok["serdes_report"]["status"] == "PASS"
    assert swapped_ok["serdes_report"]["metrics"]["protocol"] == "FPD-Link IV"
    assert swapped_ok["iq_report"]["status"] == "FAIL"

    # Swapping to IMX623 (96B metadata) without reconfiguring BSP (128B) catches metadata_offset_bytes_mismatch
    swapped_meta = simulate_component_swap(
        s2_serdes,
        s2_trace,
        s2_isp,
        imager_id="IMX623",
        serdes_pair_id="DS90UB971_FPD4",
    )
    assert swapped_meta["serdes_report"]["status"] == "FAIL"
    assert "metadata_offset_bytes_mismatch" in {f["rule"] for f in swapped_meta["serdes_report"]["findings"]}

    # Evaluate full 5x6 variant matrix + CLI matrix subcommand
    matrix = evaluate_variant_matrix(s2_serdes, s2_trace, s2_isp, scenario_id="scenario_2_v4l2_dma_starvation")
    assert len(matrix["cells"]) == 30

    cov = build_component_coverage_matrix(fixtures_dir)
    assert cov["total_scenarios"] == 7
    assert len(cov["rows"]) == 7
    assert any(c["component"] == "Sony IMX728" for c in cov["by_component"])

    cli_res = subprocess.run(
        [
            sys.executable,
            "-m",
            "serdes_isp.cli",
            "matrix",
            "--bundle",
            str(s2),
            "--imagers",
            "IMX728,IMX623",
            "--serdes-pairs",
            "MAX96717_GMSL2,DS90UB971_FPD4",
            "--format",
            "both",
        ],
        cwd=repo_root,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "# Hardware Variant Matrix" in cli_res.stdout
