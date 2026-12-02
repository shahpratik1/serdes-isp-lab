import type {
  DiagnosticFinding,
  IncidentSeverity,
  IqReport,
  IspParamDiff,
  IspParamsBundle,
  VerdictStatus,
} from '../../../shared/diagnostics';

const OWNER_ISP = 'ISP Tuning & Imaging Pipeline Team';

const PARAM_HINTS: Record<string, string> = {
  tone_mapping_knee:
    'Lower knee compresses mid-to-highlight range earlier, increasing specular highlight clipping.',
  ltm_gain: 'Higher LTM gain lifts dark regions and amplifies shadow noise floor.',
  exposure_hdr_ratio:
    'Lower HDR long/short ratio reduces highlight headroom in high-contrast automotive scenes.',
  awb_r_gain: 'Red channel gain shift alters neutral white balance and ColorChecker Delta-E accuracy.',
  awb_b_gain: 'Blue channel gain shift introduces cool color cast and degrades AWB Delta-E.',
  denoise_3d_strength: 'Aggressive temporal/3D denoising blurs fine high-frequency edges and drops MTF50.',
  sharpen_gain: 'Excessive sharpening causes overshoot ringing (> +20% MTF50 delta).',
};

function roundNum(val: number, digits = 2): number {
  const factor = 10 ** digits;
  const r = Math.round(val * factor) / factor;
  return r === 0 ? 0 : r;
}

export function evaluateIspIq(isp: IspParamsBundle): IqReport {
  const findings: DiagnosticFinding[] = [];
  const baseVer = isp.baseline?.version ?? 'baseline';
  const candVer = isp.candidate?.version ?? 'candidate';
  const baseM = isp.baseline?.metrics ?? {
    highlight_clipping_pct: 0,
    shadow_noise_floor_db: -42,
    awb_delta_e: 1.5,
    edge_mtf50: 0.4,
  };
  const candM = isp.candidate?.metrics ?? {
    highlight_clipping_pct: 0,
    shadow_noise_floor_db: -42,
    awb_delta_e: 1.5,
    edge_mtf50: 0.4,
  };

  const baseParams = isp.baseline?.params ?? {};
  const candParams = isp.candidate?.params ?? {};
  const allKeys = Array.from(
    new Set([...Object.keys(baseParams), ...Object.keys(candParams)])
  ).sort();

  const paramDiffs: IspParamDiff[] = [];
  for (const key of allKeys) {
    const bVal = baseParams[key];
    const cVal = candParams[key];
    if (bVal === cVal) continue;
    const delta =
      typeof bVal === 'number' && typeof cVal === 'number' ? roundNum(cVal - bVal, 4) : null;
    const pctChange =
      typeof bVal === 'number' && typeof cVal === 'number' && bVal !== 0
        ? roundNum(((cVal - bVal) / bVal) * 100, 2)
        : null;
    paramDiffs.push({
      param: key,
      baseline: bVal,
      candidate: cVal,
      delta,
      pct_change: pctChange,
      impact_hint: PARAM_HINTS[key] ?? 'Modified ISP pipeline parameter.',
    });
  }

  // 1. HDR Highlight Clipping %
  const clipDelta = roundNum(candM.highlight_clipping_pct - baseM.highlight_clipping_pct, 2);
  let highlightGate: VerdictStatus = 'PASS';
  if (candM.highlight_clipping_pct > 2.5 || clipDelta > 1.5) {
    highlightGate = 'FAIL';
    findings.push({
      id: 'IQ-CLIP-001',
      domain: 'isp_iq',
      severity: 'CRITICAL',
      rule: 'hdr_highlight_clipping_regression',
      title: 'HDR highlight clipping gate failure',
      message: `Highlight clipping jumped from ${baseM.highlight_clipping_pct.toFixed(1)}% to ${candM.highlight_clipping_pct.toFixed(1)}% (+${clipDelta.toFixed(1)}%), exceeding candidate <= 2.5% and delta <= +1.5% limits.`,
      expected: '<= 2.5% absolute and delta <= +1.5%',
      actual: `${candM.highlight_clipping_pct.toFixed(1)}% (delta ${clipDelta >= 0 ? '+' : ''}${clipDelta.toFixed(1)}%)`,
      recommendation: 'Restore tone_mapping_knee and exposure_hdr_ratio to preserve automotive HDR highlight headroom.',
      owner: OWNER_ISP,
    });
  } else if (candM.highlight_clipping_pct > 1.8 || clipDelta > 0.8) {
    highlightGate = 'WARN';
    findings.push({
      id: 'IQ-CLIP-002',
      domain: 'isp_iq',
      severity: 'WARNING',
      rule: 'hdr_highlight_clipping_warning',
      title: 'Elevated HDR highlight clipping warning',
      message: `Highlight clipping increased to ${candM.highlight_clipping_pct.toFixed(1)}% (${clipDelta >= 0 ? '+' : ''}${clipDelta.toFixed(1)}%).`,
      expected: '<= 1.8% absolute and delta <= +0.8%',
      actual: `${candM.highlight_clipping_pct.toFixed(1)}%`,
      recommendation: 'Review tone curve shoulder compression in bright traffic-sign/headlight regions.',
      owner: OWNER_ISP,
    });
  }

  // 2. Shadow Noise Floor dB
  const noiseDelta = roundNum(candM.shadow_noise_floor_db - baseM.shadow_noise_floor_db, 2);
  let shadowNoiseGate: VerdictStatus = 'PASS';
  if (noiseDelta > 2.0 || candM.shadow_noise_floor_db > -34.0) {
    shadowNoiseGate = 'FAIL';
    findings.push({
      id: 'IQ-NOISE-001',
      domain: 'isp_iq',
      severity: 'CRITICAL',
      rule: 'shadow_noise_floor_regression',
      title: 'Shadow noise floor regression',
      message: `Shadow noise floor degraded from ${baseM.shadow_noise_floor_db.toFixed(1)} dB to ${candM.shadow_noise_floor_db.toFixed(1)} dB (${noiseDelta >= 0 ? '+' : ''}${noiseDelta.toFixed(1)} dB), failing delta <= +2.0 dB / floor <= -34.0 dB gates.`,
      expected: '<= -34.0 dB and delta <= +2.0 dB',
      actual: `${candM.shadow_noise_floor_db.toFixed(1)} dB (${noiseDelta >= 0 ? '+' : ''}${noiseDelta.toFixed(1)} dB)`,
      recommendation: 'Reduce ltm_gain shadow boost or rebalance multi-frame HDR dark exposure fusion.',
      owner: OWNER_ISP,
    });
  } else if (noiseDelta > 1.0 || candM.shadow_noise_floor_db > -36.0) {
    shadowNoiseGate = 'WARN';
    findings.push({
      id: 'IQ-NOISE-002',
      domain: 'isp_iq',
      severity: 'WARNING',
      rule: 'shadow_noise_floor_warning',
      title: 'Elevated shadow noise floor warning',
      message: `Shadow noise floor shifted to ${candM.shadow_noise_floor_db.toFixed(1)} dB (${noiseDelta >= 0 ? '+' : ''}${noiseDelta.toFixed(1)} dB).`,
      expected: '<= -36.0 dB and delta <= +1.0 dB',
      actual: `${candM.shadow_noise_floor_db.toFixed(1)} dB`,
      recommendation: 'Check low-light LTM shadow gain curve.',
      owner: OWNER_ISP,
    });
  }

  // 3. AWB Delta-E
  const awbShift = roundNum(candM.awb_delta_e - baseM.awb_delta_e, 2);
  let awbGate: VerdictStatus = 'PASS';
  if (candM.awb_delta_e > 4.0 || awbShift > 2.0) {
    awbGate = 'FAIL';
    findings.push({
      id: 'IQ-AWB-001',
      domain: 'isp_iq',
      severity: 'CRITICAL',
      rule: 'awb_delta_e_regression',
      title: 'Auto White Balance (AWB) Delta-E regression',
      message: `AWB Delta-E regressed from ${baseM.awb_delta_e.toFixed(1)} to ${candM.awb_delta_e.toFixed(1)} (${awbShift >= 0 ? '+' : ''}${awbShift.toFixed(1)} shift), breaching <= 4.0 Delta-E / <= +2.0 shift gates.`,
      expected: '<= 4.0 Delta-E and shift <= +2.0',
      actual: `${candM.awb_delta_e.toFixed(1)} (shift ${awbShift >= 0 ? '+' : ''}${awbShift.toFixed(1)})`,
      recommendation: 'Recalibrate AWB R/B channel gains and illuminant grey-world weights on Macbeth ColorChecker.',
      owner: OWNER_ISP,
    });
  } else if (candM.awb_delta_e > 3.0 || awbShift > 1.2) {
    awbGate = 'WARN';
    findings.push({
      id: 'IQ-AWB-002',
      domain: 'isp_iq',
      severity: 'WARNING',
      rule: 'awb_delta_e_warning',
      title: 'AWB color accuracy drift warning',
      message: `AWB Delta-E increased to ${candM.awb_delta_e.toFixed(1)} (${awbShift >= 0 ? '+' : ''}${awbShift.toFixed(1)}).`,
      expected: '<= 3.0 Delta-E and shift <= +1.2',
      actual: `${candM.awb_delta_e.toFixed(1)}`,
      recommendation: 'Verify white-point stability under D65 and LED traffic lighting.',
      owner: OWNER_ISP,
    });
  }

  // 4. Edge MTF50 delta %
  const baseMtf = baseM.edge_mtf50;
  const candMtf = candM.edge_mtf50;
  const mtfDeltaPct = baseMtf > 0 ? roundNum(((candMtf - baseMtf) / baseMtf) * 100, 1) : 0;
  let mtfGate: VerdictStatus = 'PASS';
  if (mtfDeltaPct < -10.0 || mtfDeltaPct > 20.0) {
    mtfGate = 'FAIL';
    const dir =
      mtfDeltaPct < -10.0 ? 'sharpness loss / over-denoising' : 'oversharpening / ringing';
    findings.push({
      id: 'IQ-MTF-001',
      domain: 'isp_iq',
      severity: 'CRITICAL',
      rule: 'edge_mtf50_regression',
      title: `Edge MTF50 ${dir} regression`,
      message: `Edge MTF50 changed from ${baseMtf.toFixed(2)} to ${candMtf.toFixed(2)} cy/px (${mtfDeltaPct >= 0 ? '+' : ''}${mtfDeltaPct.toFixed(1)}%), outside allowed [-10.0%, +20.0%] window.`,
      expected: '-10.0% <= MTF50 delta <= +20.0%',
      actual: `${candMtf.toFixed(2)} (${mtfDeltaPct >= 0 ? '+' : ''}${mtfDeltaPct.toFixed(1)}%)`,
      recommendation: 'Dial back denoise_3d_strength (or sharpen_gain if oversharpened) to preserve edge acuity.',
      owner: OWNER_ISP,
    });
  } else if (mtfDeltaPct < -5.0 || mtfDeltaPct > 12.0) {
    mtfGate = 'WARN';
    findings.push({
      id: 'IQ-MTF-002',
      domain: 'isp_iq',
      severity: 'WARNING',
      rule: 'edge_mtf50_warning',
      title: 'Edge MTF50 shift warning',
      message: `Edge MTF50 moved from ${baseMtf.toFixed(2)} to ${candMtf.toFixed(2)} cy/px (${mtfDeltaPct >= 0 ? '+' : ''}${mtfDeltaPct.toFixed(1)}%).`,
      expected: '-5.0% <= MTF50 delta <= +12.0%',
      actual: `${candMtf.toFixed(2)} (${mtfDeltaPct >= 0 ? '+' : ''}${mtfDeltaPct.toFixed(1)}%)`,
      recommendation: 'Evaluate slanted-edge MTF50 charts across center and corner ROIs.',
      owner: OWNER_ISP,
    });
  }

  const sevOrder = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  findings.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || a.id.localeCompare(b.id));

  let status: VerdictStatus = 'PASS';
  if (findings.some((f) => f.severity === 'CRITICAL')) status = 'FAIL';
  else if (findings.some((f) => f.severity === 'WARNING')) status = 'WARN';

  const severity: IncidentSeverity = status === 'FAIL' ? 'P1' : status === 'WARN' ? 'P2' : 'NONE';
  const summary =
    status === 'PASS'
      ? `ISP IQ gates passed (${baseVer} -> ${candVer}): clip=${candM.highlight_clipping_pct.toFixed(1)}%, shadow=${candM.shadow_noise_floor_db.toFixed(1)} dB, Delta-E=${candM.awb_delta_e.toFixed(1)}, MTF50=${mtfDeltaPct >= 0 ? '+' : ''}${mtfDeltaPct.toFixed(1)}%.`
      : `ISP IQ regression ${status} (${baseVer} -> ${candVer}): clip=${candM.highlight_clipping_pct.toFixed(1)}% (${clipDelta >= 0 ? '+' : ''}${clipDelta.toFixed(1)}%), shadow=${candM.shadow_noise_floor_db.toFixed(1)} dB (${noiseDelta >= 0 ? '+' : ''}${noiseDelta.toFixed(1)} dB), Delta-E=${candM.awb_delta_e.toFixed(1)} (${awbShift >= 0 ? '+' : ''}${awbShift.toFixed(1)}), MTF50=${mtfDeltaPct >= 0 ? '+' : ''}${mtfDeltaPct.toFixed(1)}%.`;

  return {
    domain: 'isp_iq',
    status,
    severity,
    metrics: {
      baseline_version: baseVer,
      candidate_version: candVer,
      highlight_clipping_baseline_pct: roundNum(baseM.highlight_clipping_pct, 2),
      highlight_clipping_candidate_pct: roundNum(candM.highlight_clipping_pct, 2),
      highlight_clipping_delta_pct: clipDelta,
      shadow_noise_baseline_db: roundNum(baseM.shadow_noise_floor_db, 2),
      shadow_noise_candidate_db: roundNum(candM.shadow_noise_floor_db, 2),
      shadow_noise_delta_db: noiseDelta,
      awb_delta_e_baseline: roundNum(baseM.awb_delta_e, 2),
      awb_delta_e_candidate: roundNum(candM.awb_delta_e, 2),
      awb_delta_e_shift: awbShift,
      edge_mtf50_baseline: roundNum(baseMtf, 3),
      edge_mtf50_candidate: roundNum(candMtf, 3),
      edge_mtf50_delta_pct: mtfDeltaPct,
      param_diff_count: paramDiffs.length,
      total_params_compared: allKeys.length,
    },
    gates: {
      highlight: highlightGate,
      shadow_noise: shadowNoiseGate,
      awb: awbGate,
      mtf50: mtfGate,
    },
    param_diffs: paramDiffs,
    findings,
    summary,
  };
}
