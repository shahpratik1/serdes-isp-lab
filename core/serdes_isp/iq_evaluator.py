"""Deterministic ISP Image Quality (IQ) regression evaluator comparing baseline vs candidate profiles."""

from __future__ import annotations

from statistics import fmean
from typing import Any

from .common import make_finding, normalize_status, round_num, sort_findings

_OWNER_ISP = "ISP Tuning & Imaging Pipeline Team"

_PARAM_HINTS: dict[str, str] = {
    "tone_mapping_knee": "Lower knee compresses mid-to-highlight range earlier, increasing specular highlight clipping.",
    "ltm_gain": "Higher LTM gain lifts dark regions and amplifies shadow noise floor.",
    "exposure_hdr_ratio": "Lower HDR long/short ratio reduces highlight headroom in high-contrast automotive scenes.",
    "awb_r_gain": "Red channel gain shift alters neutral white balance and ColorChecker Delta-E accuracy.",
    "awb_b_gain": "Blue channel gain shift introduces cool color cast and degrades AWB Delta-E.",
    "denoise_3d_strength": "Aggressive temporal/3D denoising blurs fine high-frequency edges and drops MTF50.",
    "sharpen_gain": "Excessive sharpening causes overshoot ringing (> +20% MTF50 delta).",
}


def _extract_iq_metrics(profile: dict[str, Any]) -> dict[str, float]:
    """Extract normalized IQ metric values from a baseline/candidate profile dict."""
    metrics = profile.get("metrics") if isinstance(profile.get("metrics"), dict) else profile
    return {
        "highlight_clipping_pct": float(metrics.get("highlight_clipping_pct", 0.0)),
        "shadow_noise_floor_db": float(metrics.get("shadow_noise_floor_db", -42.0)),
        "awb_delta_e": float(metrics.get("awb_delta_e", 1.5)),
        "edge_mtf50": float(metrics.get("edge_mtf50", 0.40)),
    }


def _compute_param_diffs(
    baseline_params: dict[str, Any], candidate_params: dict[str, Any]
) -> list[dict[str, Any]]:
    """Compute sorted deterministic parameter diffs between baseline and candidate ISP profiles."""
    diffs: list[dict[str, Any]] = []
    all_keys = sorted(set(baseline_params.keys()) | set(candidate_params.keys()))
    for key in all_keys:
        base_val = baseline_params.get(key)
        cand_val = candidate_params.get(key)
        if base_val == cand_val:
            continue
        delta: float | None = None
        pct_change: float | None = None
        if isinstance(base_val, (int, float)) and not isinstance(base_val, bool) and isinstance(
            cand_val, (int, float)
        ) and not isinstance(cand_val, bool):
            delta = round_num(float(cand_val) - float(base_val), 4)
            if float(base_val) != 0.0:
                pct_change = round_num(((float(cand_val) - float(base_val)) / float(base_val)) * 100.0, 2)
        diffs.append(
            {
                "param": key,
                "baseline": base_val,
                "candidate": cand_val,
                "delta": delta,
                "pct_change": pct_change,
                "impact_hint": _PARAM_HINTS.get(key, "Modified ISP pipeline parameter."),
            }
        )
    return diffs


def evaluate_iq(isp_data: dict[str, Any]) -> dict[str, Any]:
    """Evaluate candidate ISP profile and IQ telemetry against baseline and regression gates."""
    findings: list[dict[str, Any]] = []

    baseline = isp_data.get("baseline") if isinstance(isp_data.get("baseline"), dict) else {}
    candidate = isp_data.get("candidate") if isinstance(isp_data.get("candidate"), dict) else {}

    base_ver = str(baseline.get("version", "baseline"))
    cand_ver = str(candidate.get("version", "candidate"))

    base_m = _extract_iq_metrics(baseline)
    cand_m = _extract_iq_metrics(candidate)

    base_params = baseline.get("params") if isinstance(baseline.get("params"), dict) else {}
    cand_params = candidate.get("params") if isinstance(candidate.get("params"), dict) else {}
    param_diffs = _compute_param_diffs(base_params, cand_params)

    # 1. HDR Highlight Clipping %
    clip_delta = round_num(cand_m["highlight_clipping_pct"] - base_m["highlight_clipping_pct"], 2)
    if cand_m["highlight_clipping_pct"] > 2.5 or clip_delta > 1.5:
        findings.append(
            make_finding(
                finding_id="IQ-CLIP-001",
                domain="isp_iq",
                severity="CRITICAL",
                rule="hdr_highlight_clipping_regression",
                title="HDR highlight clipping gate failure",
                message=(
                    f"Highlight clipping jumped from {base_m['highlight_clipping_pct']:.1f}% to "
                    f"{cand_m['highlight_clipping_pct']:.1f}% (+{clip_delta:.1f}%), exceeding "
                    f"candidate <= 2.5% and delta <= +1.5% limits."
                ),
                expected="<= 2.5% absolute and delta <= +1.5%",
                actual=f"{cand_m['highlight_clipping_pct']:.1f}% (delta {clip_delta:+.1f}%)",
                recommendation="Restore tone_mapping_knee and exposure_hdr_ratio to preserve automotive HDR highlight headroom.",
                owner=_OWNER_ISP,
            )
        )
    elif cand_m["highlight_clipping_pct"] > 1.8 or clip_delta > 0.8:
        findings.append(
            make_finding(
                finding_id="IQ-CLIP-002",
                domain="isp_iq",
                severity="WARNING",
                rule="hdr_highlight_clipping_warning",
                title="Elevated HDR highlight clipping warning",
                message=f"Highlight clipping increased to {cand_m['highlight_clipping_pct']:.1f}% ({clip_delta:+.1f}%).",
                expected="<= 1.8% absolute and delta <= +0.8%",
                actual=f"{cand_m['highlight_clipping_pct']:.1f}% ({clip_delta:+.1f}%)",
                recommendation="Review tone curve shoulder compression in bright traffic-sign/headlight regions.",
                owner=_OWNER_ISP,
            )
        )

    # 2. Shadow Noise Floor dB
    noise_delta = round_num(cand_m["shadow_noise_floor_db"] - base_m["shadow_noise_floor_db"], 2)
    if noise_delta > 2.0 or cand_m["shadow_noise_floor_db"] > -34.0:
        findings.append(
            make_finding(
                finding_id="IQ-NOISE-001",
                domain="isp_iq",
                severity="CRITICAL",
                rule="shadow_noise_floor_regression",
                title="Shadow noise floor regression",
                message=(
                    f"Shadow noise floor degraded from {base_m['shadow_noise_floor_db']:.1f} dB to "
                    f"{cand_m['shadow_noise_floor_db']:.1f} dB ({noise_delta:+.1f} dB), failing "
                    f"delta <= +2.0 dB / floor <= -34.0 dB gates."
                ),
                expected="<= -34.0 dB and delta <= +2.0 dB",
                actual=f"{cand_m['shadow_noise_floor_db']:.1f} dB ({noise_delta:+.1f} dB)",
                recommendation="Reduce ltm_gain shadow boost or rebalance multi-frame HDR dark exposure fusion.",
                owner=_OWNER_ISP,
            )
        )
    elif noise_delta > 1.0 or cand_m["shadow_noise_floor_db"] > -36.0:
        findings.append(
            make_finding(
                finding_id="IQ-NOISE-002",
                domain="isp_iq",
                severity="WARNING",
                rule="shadow_noise_floor_warning",
                title="Elevated shadow noise floor warning",
                message=f"Shadow noise floor shifted to {cand_m['shadow_noise_floor_db']:.1f} dB ({noise_delta:+.1f} dB).",
                expected="<= -36.0 dB and delta <= +1.0 dB",
                actual=f"{cand_m['shadow_noise_floor_db']:.1f} dB ({noise_delta:+.1f} dB)",
                recommendation="Check low-light LTM shadow gain curve.",
                owner=_OWNER_ISP,
            )
        )

    # 3. AWB Delta-E
    awb_shift = round_num(cand_m["awb_delta_e"] - base_m["awb_delta_e"], 2)
    if cand_m["awb_delta_e"] > 4.0 or awb_shift > 2.0:
        findings.append(
            make_finding(
                finding_id="IQ-AWB-001",
                domain="isp_iq",
                severity="CRITICAL",
                rule="awb_delta_e_regression",
                title="Auto White Balance (AWB) Delta-E regression",
                message=(
                    f"AWB Delta-E regressed from {base_m['awb_delta_e']:.1f} to {cand_m['awb_delta_e']:.1f} "
                    f"({awb_shift:+.1f} shift), breaching <= 4.0 Delta-E / <= +2.0 shift gates."
                ),
                expected="<= 4.0 Delta-E and shift <= +2.0",
                actual=f"{cand_m['awb_delta_e']:.1f} (shift {awb_shift:+.1f})",
                recommendation="Recalibrate AWB R/B channel gains and illuminant grey-world weights on Macbeth ColorChecker.",
                owner=_OWNER_ISP,
            )
        )
    elif cand_m["awb_delta_e"] > 3.0 or awb_shift > 1.2:
        findings.append(
            make_finding(
                finding_id="IQ-AWB-002",
                domain="isp_iq",
                severity="WARNING",
                rule="awb_delta_e_warning",
                title="AWB color accuracy drift warning",
                message=f"AWB Delta-E increased to {cand_m['awb_delta_e']:.1f} ({awb_shift:+.1f}).",
                expected="<= 3.0 Delta-E and shift <= +1.2",
                actual=f"{cand_m['awb_delta_e']:.1f} ({awb_shift:+.1f})",
                recommendation="Verify white-point stability under D65 and LED traffic lighting.",
                owner=_OWNER_ISP,
            )
        )

    # 4. Edge MTF50 delta %
    base_mtf = base_m["edge_mtf50"]
    cand_mtf = cand_m["edge_mtf50"]
    mtf_delta_pct = round_num(((cand_mtf - base_mtf) / base_mtf) * 100.0, 1) if base_mtf > 0 else 0.0
    if mtf_delta_pct < -10.0 or mtf_delta_pct > 20.0:
        direction = "sharpness loss / over-denoising" if mtf_delta_pct < -10.0 else "oversharpening / ringing"
        findings.append(
            make_finding(
                finding_id="IQ-MTF-001",
                domain="isp_iq",
                severity="CRITICAL",
                rule="edge_mtf50_regression",
                title=f"Edge MTF50 {direction} regression",
                message=(
                    f"Edge MTF50 changed from {base_mtf:.2f} to {cand_mtf:.2f} cy/px ({mtf_delta_pct:+.1f}%), "
                    f"outside allowed [-10.0%, +20.0%] window."
                ),
                expected="-10.0% <= MTF50 delta <= +20.0%",
                actual=f"{cand_mtf:.2f} ({mtf_delta_pct:+.1f}%)",
                recommendation="Dial back denoise_3d_strength (or sharpen_gain if oversharpened) to preserve edge acuity.",
                owner=_OWNER_ISP,
            )
        )
    elif mtf_delta_pct < -5.0 or mtf_delta_pct > 12.0:
        findings.append(
            make_finding(
                finding_id="IQ-MTF-002",
                domain="isp_iq",
                severity="WARNING",
                rule="edge_mtf50_warning",
                title="Edge MTF50 shift warning",
                message=f"Edge MTF50 moved from {base_mtf:.2f} to {cand_mtf:.2f} ({mtf_delta_pct:+.1f}%).",
                expected="-5.0% <= MTF50 delta <= +12.0%",
                actual=f"{cand_mtf:.2f} ({mtf_delta_pct:+.1f}%)",
                recommendation="Evaluate slanted-edge MTF50 charts across center and corner ROIs.",
                owner=_OWNER_ISP,
            )
        )

    # Optional Macbeth patch summary
    patches = isp_data.get("macbeth_patches") or candidate.get("macbeth_patches") or []
    macbeth_summary: dict[str, Any] | None = None
    if isinstance(patches, list) and patches:
        dict_patches = [p for p in patches if isinstance(p, dict)]
        if dict_patches:
            cand_des = [float(p.get("candidate_delta_e", 0.0)) for p in dict_patches]
            base_des = [float(p.get("baseline_delta_e", 0.0)) for p in dict_patches]
            worst = max(dict_patches, key=lambda p: float(p.get("candidate_delta_e", 0.0)))
            macbeth_summary = {
                "patch_count": len(dict_patches),
                "baseline_mean_delta_e": round_num(fmean(base_des), 2),
                "candidate_mean_delta_e": round_num(fmean(cand_des), 2),
                "candidate_max_delta_e": round_num(max(cand_des), 2),
                "worst_patch": str(worst.get("name", worst.get("id", "unknown"))),
                "patches_over_threshold": sum(1 for v in cand_des if v > 4.0),
            }

    sorted_findings = sort_findings(findings)
    status = normalize_status(sorted_findings)
    severity = "P1" if status == "FAIL" else ("P2" if status == "WARN" else "NONE")

    metrics = {
        "baseline_version": base_ver,
        "candidate_version": cand_ver,
        "highlight_clipping_baseline_pct": round_num(base_m["highlight_clipping_pct"], 2),
        "highlight_clipping_candidate_pct": round_num(cand_m["highlight_clipping_pct"], 2),
        "highlight_clipping_delta_pct": clip_delta,
        "shadow_noise_baseline_db": round_num(base_m["shadow_noise_floor_db"], 2),
        "shadow_noise_candidate_db": round_num(cand_m["shadow_noise_floor_db"], 2),
        "shadow_noise_delta_db": noise_delta,
        "awb_delta_e_baseline": round_num(base_m["awb_delta_e"], 2),
        "awb_delta_e_candidate": round_num(cand_m["awb_delta_e"], 2),
        "awb_delta_e_shift": awb_shift,
        "edge_mtf50_baseline": round_num(base_mtf, 3),
        "edge_mtf50_candidate": round_num(cand_mtf, 3),
        "edge_mtf50_delta_pct": mtf_delta_pct,
        "param_diff_count": len(param_diffs),
        "total_params_compared": len(set(base_params.keys()) | set(cand_params.keys())),
        "macbeth_summary": macbeth_summary,
    }

    if status == "PASS":
        summary = (
            f"ISP IQ gates passed ({base_ver} -> {cand_ver}): clip={cand_m['highlight_clipping_pct']:.1f}%, "
            f"shadow={cand_m['shadow_noise_floor_db']:.1f} dB, Delta-E={cand_m['awb_delta_e']:.1f}, "
            f"MTF50={mtf_delta_pct:+.1f}%."
        )
    else:
        summary = (
            f"ISP IQ regression {status} ({base_ver} -> {cand_ver}): "
            f"clip={cand_m['highlight_clipping_pct']:.1f}% ({clip_delta:+.1f}%), "
            f"shadow={cand_m['shadow_noise_floor_db']:.1f} dB ({noise_delta:+.1f} dB), "
            f"Delta-E={cand_m['awb_delta_e']:.1f} ({awb_shift:+.1f}), MTF50={mtf_delta_pct:+.1f}%."
        )

    return {
        "domain": "isp_iq",
        "status": status,
        "severity": severity,
        "metrics": metrics,
        "param_diffs": param_diffs,
        "findings": sorted_findings,
        "summary": summary,
    }
