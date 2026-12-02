import type {
  DiagnosticFinding,
  HardwareNode,
  IncidentSeverity,
  PowerRailEntry,
  SerdesConfig,
  SerdesLinkChain,
  SerdesLinkSummary,
  SerdesReport,
  VerdictStatus,
} from '../../../shared/diagnostics';

const PROTOCOL_SPECS: Record<
  string,
  { max_forward_mbps: number; payload_efficiency: number; max_vc_id: number }
> = {
  GMSL2: { max_forward_mbps: 6000, payload_efficiency: 0.86, max_vc_id: 15 },
  GMSL3: { max_forward_mbps: 12000, payload_efficiency: 0.9, max_vc_id: 15 },
  'FPD-Link III': { max_forward_mbps: 4160, payload_efficiency: 0.8, max_vc_id: 15 },
  'FPD-Link IV': { max_forward_mbps: 13500, payload_efficiency: 0.89, max_vc_id: 15 },
  'ASA-ML': { max_forward_mbps: 16000, payload_efficiency: 0.92, max_vc_id: 15 },
};

const PROTOCOL_ALIASES: Record<string, string> = {
  gmsl2: 'GMSL2',
  'gmsl-2': 'GMSL2',
  gmsl_2: 'GMSL2',
  gmsl3: 'GMSL3',
  'gmsl-3': 'GMSL3',
  gmsl_3: 'GMSL3',
  'fpd-link iii': 'FPD-Link III',
  'fpd-link-iii': 'FPD-Link III',
  fpdlink3: 'FPD-Link III',
  fpd_link_iii: 'FPD-Link III',
  'fpd-link iv': 'FPD-Link IV',
  'fpd-link-iv': 'FPD-Link IV',
  fpdlink4: 'FPD-Link IV',
  fpd_link_iv: 'FPD-Link IV',
  'asa-ml': 'ASA-ML',
  asaml: 'ASA-ML',
  asa_ml: 'ASA-ML',
};

const OWNER_SERDES = 'SerDes / Camera Module Hardware & Link Bring-up Team';
const OWNER_BSP = 'Camera Driver / Device-Tree & CSI-2 Bring-up Team';

function roundNum(val: number, digits = 2): number {
  const factor = 10 ** digits;
  const r = Math.round(val * factor) / factor;
  return r === 0 ? 0 : r;
}

export function normalizeProtocol(raw?: string | null): string {
  if (!raw) return 'UNKNOWN';
  const cleaned = raw.trim().toLowerCase();
  return PROTOCOL_ALIASES[cleaned] ?? raw.trim();
}

export function extractPartName(node: HardwareNode | string | undefined): {
  part: string;
  protocol: string | null;
} {
  if (!node) return { part: 'Unknown', protocol: null };
  if (typeof node === 'string') return { part: node, protocol: null };
  return { part: node.part || 'Unknown', protocol: node.protocol ?? null };
}

function parseIntVal(val: unknown): number | null {
  if (typeof val === 'boolean' || val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.trunc(val) : null;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    if (s.startsWith('0x')) {
      const parsed = Number.parseInt(s, 16);
      return Number.isNaN(parsed) ? null : parsed;
    }
    const parsed = Number.parseInt(s, 10);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function validateProtocolPair(
  rawProto: string | undefined,
  serNode: HardwareNode | string | undefined,
  desNode: HardwareNode | string | undefined,
  backwardCompat: boolean,
  findings: DiagnosticFinding[],
  options: { allowMultiAggregator?: boolean; idPrefix?: string; labelPrefix?: string } = {}
): { protocol: string; serializer: string; deserializer: string } {
  const { allowMultiAggregator = false, idPrefix = 'SERDES', labelPrefix = '' } = options;
  const protocol = normalizeProtocol(rawProto);
  const serInfo = extractPartName(serNode);
  const desInfo = extractPartName(desNode);

  const isMultiAgg = allowMultiAggregator && ['MULTI', 'MIXED'].includes(protocol.toUpperCase());
  if (!isMultiAgg && (protocol === 'UNKNOWN' || !(protocol in PROTOCOL_SPECS))) {
    findings.push({
      id: `${idPrefix}-PROTO-001`,
      domain: 'serdes',
      severity: 'WARNING',
      rule: 'unsupported_or_unknown_protocol',
      title: `${labelPrefix}Unrecognized SerDes link protocol`,
      message: `${labelPrefix}Link protocol '${String(rawProto)}' is not in supported catalog (GMSL2, GMSL3, FPD-Link III, FPD-Link IV, ASA-ML).`,
      expected: Object.keys(PROTOCOL_SPECS),
      actual: rawProto,
      recommendation: 'Specify a supported SerDes protocol (GMSL2, GMSL3, FPD-Link III, FPD-Link IV, ASA-ML).',
      owner: OWNER_SERDES,
    });
  }

  const serProto = serInfo.protocol ? normalizeProtocol(serInfo.protocol) : protocol;
  const desProto = desInfo.protocol ? normalizeProtocol(desInfo.protocol) : protocol;
  const compatAllowed =
    backwardCompat &&
    ((serProto === 'GMSL2' && desProto === 'GMSL3') ||
      (serProto === 'FPD-Link III' && desProto === 'FPD-Link IV'));

  if (!isMultiAgg && serProto !== desProto && !compatAllowed) {
    findings.push({
      id: `${idPrefix}-PROTO-002`,
      domain: 'serdes',
      severity: 'CRITICAL',
      rule: 'serdes_protocol_mismatch',
      title: `${labelPrefix}Serializer and deserializer protocol mismatch`,
      message: `${labelPrefix}Serializer '${serInfo.part}' uses ${serProto}, incompatible with deserializer '${desInfo.part}' configured for ${desProto}.`,
      expected: serProto,
      actual: desProto,
      recommendation: 'Align serializer/deserializer link standard or enable backward-compatibility mode.',
      owner: OWNER_SERDES,
    });
  }

  return {
    protocol: isMultiAgg ? 'MULTI' : protocol,
    serializer: serInfo.part,
    deserializer: desInfo.part,
  };
}

function validateI2cAndPowerBlock(
  i2cInput: Partial<SerdesConfig['i2c']> | undefined,
  railsInput: PowerRailEntry[] | undefined,
  findings: DiagnosticFinding[],
  options: { idPrefix?: string; labelPrefix?: string; recordTable?: SerdesReport['i2c_checks'] } = {}
): {
  missingResetSleeps: number;
  powerViolations: number;
  regMismatches: number;
  resetToI2cMs: number | null;
  minBootDelayMs: number | null;
  i2cFreqKhz: number | null;
  maxI2cFreqKhz: number | null;
} {
  const { idPrefix = 'SERDES', labelPrefix = '', recordTable } = options;
  const i2c = i2cInput ?? {};

  const resetToI2c = i2c.reset_to_i2c_ms ?? null;
  const minBootDelay = i2c.min_boot_delay_ms ?? null;
  if (resetToI2c !== null && minBootDelay !== null) {
    const bootOk = resetToI2c >= minBootDelay;
    recordTable?.push({
      name: 'Reset-to-I2C Boot Delay',
      observed: `${resetToI2c.toFixed(1)} ms`,
      expected: `>= ${minBootDelay.toFixed(1)} ms`,
      status: bootOk ? 'PASS' : 'FAIL',
    });
    if (!bootOk) {
      findings.push({
        id: `${idPrefix}-I2C-001`,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'reset_to_i2c_boot_delay_violation',
        title: `${labelPrefix}I2C accessed before SerDes/sensor boot delay elapsed`,
        message: `${labelPrefix}First I2C transaction issued at ${resetToI2c.toFixed(2)} ms after reset de-assertion, violating minimum boot/PLL lock time of ${minBootDelay.toFixed(2)} ms.`,
        expected: `>= ${minBootDelay.toFixed(2)} ms`,
        actual: `${resetToI2c.toFixed(2)} ms`,
        recommendation: `Insert >= ${minBootDelay.toFixed(1)} ms delay after PWDNB/RESETB high before I2C init.`,
        owner: OWNER_BSP,
      });
    }
  }

  const i2cFreq = i2c.i2c_freq_khz ?? null;
  const maxI2cFreq = i2c.max_i2c_freq_khz ?? null;
  if (i2cFreq !== null && maxI2cFreq !== null) {
    const freqOk = i2cFreq <= maxI2cFreq;
    recordTable?.push({
      name: 'I2C Bus Clock Speed',
      observed: `${i2cFreq} kHz`,
      expected: `<= ${maxI2cFreq} kHz`,
      status: freqOk ? 'PASS' : 'FAIL',
    });
    if (!freqOk) {
      findings.push({
        id: `${idPrefix}-I2C-002`,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'i2c_frequency_exceeded',
        title: `${labelPrefix}I2C bus frequency exceeds slave/tunnel maximum`,
        message: `${labelPrefix}I2C bus configured at ${i2cFreq} kHz, exceeding max supported ${maxI2cFreq} kHz.`,
        expected: `<= ${maxI2cFreq} kHz`,
        actual: `${i2cFreq} kHz`,
        recommendation: `Lower I2C controller clock to <= ${maxI2cFreq} kHz in Device Tree.`,
        owner: OWNER_BSP,
      });
    }
  }

  const seq = i2c.init_sequence ?? [];
  let missingResetSleeps = 0;
  seq.forEach((step, idx) => {
    const op = String(step.op ?? '').toLowerCase();
    const comment = String(step.comment ?? '').toLowerCase();
    const isSoftReset = Boolean(step.is_soft_reset) || op === 'soft_reset' || comment.includes('soft reset');
    if (!isSoftReset) return;

    const minSleep = step.min_post_reset_sleep_ms ?? 1.0;
    let accum = step.sleep_ms ?? 0;
    let hasSleepField = step.sleep_ms !== undefined;
    let hasFollowing = false;

    for (const next of seq.slice(idx + 1)) {
      const nextOp = String(next.op ?? '').toLowerCase();
      if (nextOp === 'sleep' || nextOp === 'delay' || nextOp === 'wait') {
        hasSleepField = true;
        accum += next.sleep_ms ?? 0;
      } else {
        hasFollowing = true;
        break;
      }
    }

    if ((!hasSleepField && (hasFollowing || step.sleep_ms === undefined)) || accum < minSleep) {
      missingResetSleeps += 1;
      findings.push({
        id: `${idPrefix}-I2C-RESET-${idx}`,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'missing_post_soft_reset_sleep',
        title: `${labelPrefix}Missing or insufficient post-soft-reset I2C sleep`,
        message: `${labelPrefix}Soft-reset step #${idx} (${step.device ?? 'device'} reg ${step.reg ?? 'N/A'}) has ${accum.toFixed(2)} ms post-reset sleep (requires >= ${minSleep.toFixed(2)} ms).`,
        expected: `sleep_ms >= ${minSleep.toFixed(2)} ms`,
        actual: `${accum.toFixed(2)} ms`,
        recommendation: 'Add explicit post-soft-reset sleep_ms delay before subsequent I2C register writes.',
        owner: OWNER_BSP,
      });
    }
  });
  recordTable?.push({
    name: 'Post-Soft-Reset Wait Guard',
    observed: missingResetSleeps === 0 ? 'Guarded' : `${missingResetSleeps} unguarded`,
    expected: 'sleep_ms >= min_post_reset_sleep_ms',
    status: missingResetSleeps === 0 ? 'PASS' : 'FAIL',
  });

  const rails = railsInput ?? [];
  let powerViolations = 0;
  for (const r of rails) {
    if (r.order_expected !== r.order_actual) {
      powerViolations += 1;
      findings.push({
        id: `${idPrefix}-PWR-ORD-${r.rail}`,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'power_rail_order_violation',
        title: `${labelPrefix}Power-rail sequencing order violation`,
        message: `${labelPrefix}Rail '${r.rail}' energized at slot ${r.order_actual}, expected slot ${r.order_expected}.`,
        expected: `order ${r.order_expected}`,
        actual: `order ${r.order_actual}`,
        recommendation: 'Reprogram PMIC/GPIO power-up sequencer to match datasheet rail order.',
        owner: OWNER_SERDES,
      });
    }
  }
  const orderedByTime = [...rails].sort((a, b) => a.turn_on_ms - b.turn_on_ms);
  for (let i = 1; i < orderedByTime.length; i += 1) {
    const prev = orderedByTime[i - 1];
    const curr = orderedByTime[i];
    const gap = curr.turn_on_ms - prev.turn_on_ms;
    if (gap < curr.min_gap_after_prev_ms) {
      powerViolations += 1;
      findings.push({
        id: `${idPrefix}-PWR-GAP-${curr.rail}`,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'power_rail_gap_violation',
        title: `${labelPrefix}Insufficient inter-rail power-up delay`,
        message: `${labelPrefix}Delay between '${prev.rail}' and '${curr.rail}' is ${gap.toFixed(2)} ms (< ${curr.min_gap_after_prev_ms.toFixed(2)} ms).`,
        expected: `>= ${curr.min_gap_after_prev_ms.toFixed(2)} ms`,
        actual: `${gap.toFixed(2)} ms`,
        recommendation: `Increase power-on stagger between ${prev.rail} and ${curr.rail}.`,
        owner: OWNER_SERDES,
      });
    }
  }
  recordTable?.push({
    name: 'Power-Rail Sequencing & Gaps',
    observed: powerViolations === 0 ? `${rails.length}/${rails.length} rails ordered` : `${powerViolations} violation(s)`,
    expected: 'Ordered & staggered >= min_gap_ms',
    status: powerViolations === 0 ? 'PASS' : 'FAIL',
  });

  const readbacks = i2c.register_readbacks ?? [];
  let regMismatches = 0;
  readbacks.forEach((entry, idx) => {
    const expInt = parseIntVal(entry.expected);
    const actInt = parseIntVal(entry.actual);
    const maskInt = entry.mask !== undefined ? parseIntVal(entry.mask) : null;
    const mismatch =
      expInt !== null && actInt !== null
        ? maskInt !== null
          ? (expInt & maskInt) !== (actInt & maskInt)
          : expInt !== actInt
        : String(entry.expected).trim().toLowerCase() !== String(entry.actual).trim().toLowerCase();
    if (mismatch) {
      regMismatches += 1;
      findings.push({
        id: `${idPrefix}-REG-${idx}`,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'register_readback_diff',
        title: `${labelPrefix}SerDes/Sensor register readback mismatch`,
        message: `${labelPrefix}${entry.device} ${entry.name ?? entry.reg} (${entry.reg}) readback '${entry.actual}' does not match expected '${entry.expected}'.`,
        expected: entry.expected,
        actual: entry.actual,
        recommendation: `Verify I2C write ACK and reset sequencing for ${entry.device} register ${entry.reg}.`,
        owner: OWNER_BSP,
      });
    }
  });
  recordTable?.push({
    name: 'Register Readback Verification',
    observed: regMismatches === 0 ? `${readbacks.length}/${readbacks.length} matched` : `${regMismatches} mismatch(es)`,
    expected: 'actual == expected',
    status: regMismatches === 0 ? 'PASS' : 'FAIL',
  });

  return {
    missingResetSleeps,
    powerViolations,
    regMismatches,
    resetToI2cMs: resetToI2c,
    minBootDelayMs: minBootDelay,
    i2cFreqKhz: i2cFreq,
    maxI2cFreqKhz: maxI2cFreq,
  };
}

function validateLinkHealthBlock(
  lhInput: SerdesConfig['link_health'] | undefined,
  findings: DiagnosticFinding[],
  options: { idPrefix?: string; labelPrefix?: string } = {}
): {
  link_margin_db: number | null;
  temperature_c: number | null;
  aeq_locked: boolean;
  aeq_oscillation: boolean;
  aeq_retrain_count: number;
  link_locked: boolean;
} {
  const lh = lhInput ?? {
    link_margin_db: 7.0,
    temperature_c: 65.0,
    aeq_locked: true,
    aeq_oscillation: false,
    aeq_retrain_count: 0,
    link_locked: true,
  };
  const { idPrefix = 'SERDES', labelPrefix = '' } = options;

  if (lh.link_locked === false) {
    findings.push({
      id: `${idPrefix}-LINK-003`,
      domain: 'serdes',
      severity: 'CRITICAL',
      rule: 'serdes_link_unlocked',
      title: `${labelPrefix}SerDes physical link lock lost`,
      message: `${labelPrefix}Deserializer LOCK status reports unlocked state on forward channel.`,
      expected: true,
      actual: false,
      recommendation: 'Inspect coaxial/STP harness impedance, PoC filter inductor, and SerDes link lock registers.',
      owner: OWNER_SERDES,
    });
  }

  if (lh.link_margin_db < 3.0) {
    findings.push({
      id: `${idPrefix}-LINK-001`,
      domain: 'serdes',
      severity: 'CRITICAL',
      rule: 'link_margin_critical',
      title: `${labelPrefix}Critical SerDes eye/link margin collapse`,
      message: `${labelPrefix}Measured SerDes link margin is ${lh.link_margin_db.toFixed(1)} dB, below the 3.0 dB CRITICAL floor for bit-error-free automotive operation.`,
      expected: '>= 5.0 dB (>= 3.0 dB hard floor)',
      actual: `${lh.link_margin_db.toFixed(1)} dB`,
      recommendation: 'Audit coax/connector insertion loss at temperature, tune pre-emphasis/AEQ settings, and check PoC power ripple.',
      owner: OWNER_SERDES,
    });
  } else if (lh.link_margin_db < 5.0) {
    findings.push({
      id: `${idPrefix}-LINK-002`,
      domain: 'serdes',
      severity: 'WARNING',
      rule: 'link_margin_warning',
      title: `${labelPrefix}Degraded SerDes link margin warning`,
      message: `${labelPrefix}SerDes link margin is ${lh.link_margin_db.toFixed(1)} dB (< 5.0 dB automotive production target).`,
      expected: '>= 5.0 dB',
      actual: `${lh.link_margin_db.toFixed(1)} dB`,
      recommendation: 'Characterize channel insertion loss and margin over full -40C..105C thermal sweep.',
      owner: OWNER_SERDES,
    });
  }

  const thermalWarn = lh.thermal_warn_c ?? 95.0;
  if (lh.temperature_c >= thermalWarn) {
    findings.push({
      id: `${idPrefix}-THERM-001`,
      domain: 'serdes',
      severity: 'WARNING',
      rule: 'thermal_soak_warning',
      title: `${labelPrefix}Elevated SerDes/camera thermal soak temperature`,
      message: `${labelPrefix}Module operating at ${lh.temperature_c.toFixed(1)} C (>= ${thermalWarn.toFixed(1)} C warning threshold), increasing cable attenuation and serializer jitter.`,
      expected: `< ${thermalWarn.toFixed(1)} C`,
      actual: `${lh.temperature_c.toFixed(1)} C`,
      recommendation: 'Verify thermal dissipation path and validate AEQ tracking across 105C soak.',
      owner: OWNER_SERDES,
    });
  }

  if (lh.aeq_oscillation || lh.aeq_locked === false || lh.aeq_retrain_count > 2) {
    findings.push({
      id: `${idPrefix}-AEQ-001`,
      domain: 'serdes',
      severity: 'WARNING',
      rule: 'aeq_lock_instability',
      title: `${labelPrefix}Adaptive equalizer (AEQ) oscillation / lock warning`,
      message: `${labelPrefix}AEQ state unstable (aeq_locked=${String(lh.aeq_locked)}, aeq_oscillation=${String(lh.aeq_oscillation)}, retrains=${lh.aeq_retrain_count}), inducing periodic bit errors.`,
      expected: 'aeq_locked=True, aeq_oscillation=False, retrains<=2',
      actual: `locked=${String(lh.aeq_locked)}, osc=${String(lh.aeq_oscillation)}, retrains=${lh.aeq_retrain_count}`,
      recommendation: 'Lock manual AEQ floor or update SerDes firmware AEQ hysteresis for high-temperature soak.',
      owner: OWNER_SERDES,
    });
  }

  return {
    link_margin_db: roundNum(lh.link_margin_db, 2),
    temperature_c: roundNum(lh.temperature_c, 1),
    aeq_locked: lh.aeq_locked,
    aeq_oscillation: lh.aeq_oscillation,
    aeq_retrain_count: lh.aeq_retrain_count,
    link_locked: lh.link_locked,
  };
}

function validateMultiLinks(
  rawLinks: SerdesLinkChain[],
  findings: DiagnosticFinding[]
): SerdesLinkSummary[] {
  const summaries: SerdesLinkSummary[] = [];

  rawLinks.forEach((link, idx) => {
    const linkId = link.link_id || `link_${idx}`;
    const label = link.label || linkId;
    const prefix = `SERDES-${linkId}`;
    const labelPrefix = `[${label}] `;
    const linkFindings: DiagnosticFinding[] = [];

    const pair = validateProtocolPair(
      link.link_protocol ?? link.protocol,
      link.serializer,
      link.deserializer,
      Boolean(link.backward_compatible_mode),
      linkFindings,
      { allowMultiAggregator: false, idPrefix: prefix, labelPrefix }
    );
    const sensorInfo = extractPartName(link.sensor);
    const sensorObj = typeof link.sensor === 'object' ? link.sensor : undefined;

    let rawPixelRateMbps = 0;
    if (link.pixel_rate_mbps !== undefined) {
      rawPixelRateMbps = Number(link.pixel_rate_mbps);
    } else if (sensorObj?.width && sensorObj?.height && sensorObj?.fps && sensorObj?.bpp) {
      rawPixelRateMbps = (sensorObj.width * sensorObj.height * sensorObj.fps * sensorObj.bpp) / 1_000_000;
    }

    const serdesLinkMbps =
      link.serdes_link_rate_mbps ??
      (link.serdes_link_rate_gbps !== undefined ? link.serdes_link_rate_gbps * 1000 : undefined);
    if (serdesLinkMbps !== undefined && rawPixelRateMbps > 0) {
      const eff = PROTOCOL_SPECS[pair.protocol]?.payload_efficiency ?? 0.85;
      const effSerdesMbps = serdesLinkMbps * eff;
      if (rawPixelRateMbps > effSerdesMbps) {
        linkFindings.push({
          id: `${prefix}-BW-003`,
          domain: 'serdes',
          severity: 'CRITICAL',
          rule: 'serdes_forward_bandwidth_exceeded',
          title: `${labelPrefix}SerDes forward-channel bandwidth exceeded`,
          message: `${labelPrefix}Sensor pixel payload (${rawPixelRateMbps.toFixed(1)} Mbps) exceeds effective ${pair.protocol} forward-channel capacity (${effSerdesMbps.toFixed(1)} Mbps).`,
          expected: `<= ${effSerdesMbps.toFixed(1)} Mbps`,
          actual: `${rawPixelRateMbps.toFixed(1)} Mbps`,
          recommendation: 'Step up SerDes forward link gear/rate or reduce sensor pixel throughput.',
          owner: OWNER_SERDES,
        });
      }
    }

    if (link.i2c || link.power_rails) {
      validateI2cAndPowerBlock(link.i2c, link.power_rails, linkFindings, {
        idPrefix: prefix,
        labelPrefix,
      });
    }

    const lh = validateLinkHealthBlock(link.link_health, linkFindings, {
      idPrefix: prefix,
      labelPrefix,
    });

    findings.push(...linkFindings);
    const status: VerdictStatus = linkFindings.some((f) => f.severity === 'CRITICAL')
      ? 'FAIL'
      : linkFindings.some((f) => f.severity === 'WARNING')
        ? 'WARN'
        : 'PASS';

    summaries.push({
      link_id: linkId,
      label,
      protocol: pair.protocol,
      sensor: sensorInfo.part,
      serializer: pair.serializer,
      deserializer: pair.deserializer,
      csi_port: link.csi_port ?? 'CSI0',
      tx_vc_id: link.tx_vc_id ?? link.vc_id ?? 0,
      rx_vc_id: link.rx_vc_id ?? link.tx_vc_id ?? link.vc_id ?? 0,
      raw_pixel_rate_mbps: roundNum(rawPixelRateMbps, 2),
      serdes_link_rate_mbps: serdesLinkMbps !== undefined ? roundNum(serdesLinkMbps, 1) : null,
      link_margin_db: lh.link_margin_db,
      temperature_c: lh.temperature_c,
      aeq_locked: lh.aeq_locked,
      aeq_oscillation: lh.aeq_oscillation,
      aeq_retrain_count: lh.aeq_retrain_count,
      link_locked: lh.link_locked,
      status,
      finding_count: linkFindings.length,
    });
  });

  return summaries;
}

export function validateSerdesConfig(config: SerdesConfig): SerdesReport {
  const findings: DiagnosticFinding[] = [];
  const i2cChecks: SerdesReport['i2c_checks'] = [];
  const hasMultiLinks = Array.isArray(config.links) && config.links.length > 0;

  // 1. Protocol & Hardware Check
  const pair = validateProtocolPair(
    config.link_protocol ?? config.protocol,
    config.serializer,
    config.deserializer,
    Boolean(config.backward_compatible_mode),
    findings,
    { allowMultiAggregator: hasMultiLinks }
  );
  const protocol = pair.protocol;
  const sensorInfo = extractPartName(config.sensor);
  const socInfo = extractPartName(config.soc_receiver);

  // 2. CSI-2 Lanes & Aggregate Bandwidth
  const csi2 = config.csi2;
  const txLanes = Number(csi2?.tx_lanes ?? 4);
  const rxLanes = Number(csi2?.rx_lanes ?? txLanes);
  const txRate = Number(csi2?.tx_lane_rate_mbps ?? 1500);
  const rxRate = Number(csi2?.rx_lane_rate_mbps ?? txRate);
  const phyType = String(csi2?.phy_type ?? 'D-PHY').toUpperCase();
  const overheadFactor =
    csi2?.protocol_overhead_factor !== undefined
      ? Number(csi2.protocol_overhead_factor)
      : csi2?.protocol_overhead_pct !== undefined
        ? 1.0 + Number(csi2.protocol_overhead_pct) / 100.0
        : 1.2;

  if (txLanes !== rxLanes) {
    findings.push({
      id: 'SERDES-CSI-001',
      domain: 'serdes',
      severity: 'CRITICAL',
      rule: 'csi_lane_count_mismatch',
      title: 'MIPI CSI-2 TX/RX lane count mismatch',
      message: `Deserializer CSI-2 TX outputs ${txLanes} lanes, while SoC receiver expects ${rxLanes} lanes.`,
      expected: txLanes,
      actual: rxLanes,
      recommendation: 'Match SoC Device-Tree bus-width/num-lanes to deserializer CSI-2 TX lane count.',
      owner: OWNER_BSP,
    });
  }

  const validLanes = new Set([1, 2, 4, 8]);
  if (!validLanes.has(txLanes) || !validLanes.has(rxLanes)) {
    findings.push({
      id: 'SERDES-CSI-002',
      domain: 'serdes',
      severity: 'CRITICAL',
      rule: 'invalid_csi_lane_count',
      title: 'Non-standard MIPI CSI-2 lane count',
      message: `CSI-2 lane configuration (TX=${txLanes}, RX=${rxLanes}) must be 1, 2, 4, or 8.`,
      expected: [1, 2, 4, 8],
      actual: { tx_lanes: txLanes, rx_lanes: rxLanes },
      recommendation: 'Configure standard 1, 2, 4, or 8 CSI-2 lanes on both deserializer and SoC.',
      owner: OWNER_BSP,
    });
  }

  const rateTolerance = Math.max(1.0, txRate * 0.01);
  if (Math.abs(txRate - rxRate) > rateTolerance) {
    findings.push({
      id: 'SERDES-CSI-003',
      domain: 'serdes',
      severity: 'CRITICAL',
      rule: 'csi_lane_rate_mismatch',
      title: 'MIPI CSI-2 TX/RX lane rate mismatch',
      message: `Deserializer TX lane rate (${txRate.toFixed(1)} Mbps) does not match SoC RX lane rate (${rxRate.toFixed(1)} Mbps).`,
      expected: txRate,
      actual: rxRate,
      recommendation: 'Synchronize D-PHY/C-PHY lane Mbps settings across deserializer PLL and SoC CSI-2 PHY.',
      owner: OWNER_BSP,
    });
  }

  const streams = csi2?.virtual_channels ?? [];
  let rawPixelRateMbps = 0;
  for (const s of streams) {
    if (s.pixel_rate_mbps !== undefined) {
      rawPixelRateMbps += Number(s.pixel_rate_mbps);
    } else if (s.width && s.height && s.fps && s.bpp) {
      rawPixelRateMbps += (s.width * s.height * s.fps * s.bpp) / 1_000_000;
    }
  }
  if (rawPixelRateMbps === 0 && typeof config.sensor === 'object' && config.sensor) {
    const sn = config.sensor;
    if (sn.width && sn.height && sn.fps && sn.bpp) {
      rawPixelRateMbps = (sn.width * sn.height * sn.fps * sn.bpp) / 1_000_000;
    }
  }

  const requiredBw = rawPixelRateMbps * overheadFactor;
  const effLanes = Math.min(txLanes, rxLanes);
  const effRate = Math.min(txRate, rxRate);
  const cphyFactor = phyType.includes('C-PHY') || phyType.includes('CPHY') ? 2.28 : 1.0;
  const aggregateBw = effLanes * effRate * cphyFactor;
  const utilPct = aggregateBw > 0 ? (requiredBw / aggregateBw) * 100.0 : 0;

  if (requiredBw > 0 && requiredBw > aggregateBw) {
    findings.push({
      id: 'SERDES-BW-001',
      domain: 'serdes',
      severity: 'CRITICAL',
      rule: 'csi_bandwidth_oversubscribed',
      title: 'CSI-2 aggregate link bandwidth exceeded',
      message: `Required CSI-2 bandwidth (${requiredBw.toFixed(1)} Mbps incl. ${overheadFactor.toFixed(2)}x overhead) exceeds aggregate link capacity (${aggregateBw.toFixed(1)} Mbps).`,
      expected: `<= ${aggregateBw.toFixed(1)} Mbps`,
      actual: `${requiredBw.toFixed(1)} Mbps (${utilPct.toFixed(1)}%)`,
      recommendation: 'Increase CSI-2 lane rate or lane count, reduce frame rate/BPP, or enable compression.',
      owner: OWNER_SERDES,
    });
  } else if (requiredBw > 0 && utilPct > 90.0) {
    findings.push({
      id: 'SERDES-BW-002',
      domain: 'serdes',
      severity: 'WARNING',
      rule: 'csi_bandwidth_low_headroom',
      title: 'Low MIPI CSI-2 bandwidth headroom',
      message: `CSI-2 link utilization is ${utilPct.toFixed(1)}% (${requiredBw.toFixed(1)} / ${aggregateBw.toFixed(1)} Mbps), leaving <10% blanking margin.`,
      expected: '<= 90.0% utilization',
      actual: `${utilPct.toFixed(1)}%`,
      recommendation: 'Increase CSI-2 lane speed to maintain >=10% blanking and jitter margin.',
      owner: OWNER_SERDES,
    });
  }

  const serdesLinkMbps =
    config.serdes_link_rate_mbps ??
    (config.serdes_link_rate_gbps !== undefined ? config.serdes_link_rate_gbps * 1000 : undefined);
  if (!hasMultiLinks && serdesLinkMbps !== undefined && rawPixelRateMbps > 0) {
    const eff = PROTOCOL_SPECS[protocol]?.payload_efficiency ?? 0.85;
    const effSerdesMbps = serdesLinkMbps * eff;
    if (rawPixelRateMbps > effSerdesMbps) {
      findings.push({
        id: 'SERDES-BW-003',
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'serdes_forward_bandwidth_exceeded',
        title: 'SerDes forward-channel bandwidth exceeded',
        message: `Sensor pixel payload (${rawPixelRateMbps.toFixed(1)} Mbps) exceeds effective ${protocol} forward-channel capacity (${effSerdesMbps.toFixed(1)} Mbps).`,
        expected: `<= ${effSerdesMbps.toFixed(1)} Mbps`,
        actual: `${rawPixelRateMbps.toFixed(1)} Mbps`,
        recommendation: 'Step up SerDes forward link gear/rate or reduce sensor pixel throughput.',
        owner: OWNER_SERDES,
      });
    }
  }

  // 3. Virtual Channel Mapping & Collisions
  const maxVc = csi2?.max_vc_id ?? PROTOCOL_SPECS[protocol]?.max_vc_id ?? 15;
  const seenPorts = new Map<string, string[]>();
  let vcCollisions = 0;
  let vcMismatches = 0;

  streams.forEach((stream, idx) => {
    const label = stream.stream_id || `stream_${idx}`;
    const port = stream.csi_port || 'CSI0';
    const txVc = stream.tx_vc_id ?? stream.vc_id;
    const rxVc = stream.rx_vc_id;

    for (const [role, vcVal] of [
      ['TX', txVc],
      ['RX', rxVc],
    ] as const) {
      if (vcVal !== undefined && (vcVal < 0 || vcVal > maxVc)) {
        findings.push({
          id: `SERDES-VC-RANGE-${idx}`,
          domain: 'serdes',
          severity: 'CRITICAL',
          rule: 'vc_id_out_of_range',
          title: 'CSI-2 virtual channel ID out of range',
          message: `Stream '${label}' ${role} vc_id=${vcVal} exceeds allowed range [0, ${maxVc}].`,
          expected: `0..${maxVc}`,
          actual: vcVal,
          recommendation: 'Assign valid CSI-2 virtual channel ID within hardware capabilities.',
          owner: OWNER_BSP,
        });
      }
    }

    if (txVc !== undefined && rxVc !== undefined && txVc !== rxVc) {
      vcMismatches += 1;
      findings.push({
        id: `SERDES-VC-MAP-${idx}`,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'vc_id_mapping_mismatch',
        title: 'CSI-2 virtual channel mapping mismatch',
        message: `Stream '${label}' on ${port} maps TX vc_id=${txVc}, but SoC expects RX vc_id=${rxVc}.`,
        expected: txVc,
        actual: rxVc,
        recommendation: 'Align deserializer VC routing registers with SoC V4L2/CSI-2 stream vc-id.',
        owner: OWNER_BSP,
      });
    }

    const effVc = txVc ?? rxVc;
    if (effVc !== undefined) {
      const key = `${port}:${effVc}`;
      const list = seenPorts.get(key) ?? [];
      list.push(label);
      seenPorts.set(key, list);
    }
  });

  for (const [key, owners] of seenPorts.entries()) {
    if (owners.length > 1) {
      vcCollisions += 1;
      const [port, vcStr] = key.split(':');
      findings.push({
        id: `SERDES-VC-COL-${port}-${vcStr}`,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: 'vc_id_collision',
        title: 'MIPI CSI-2 virtual channel collision',
        message: `Multiple streams (${owners.join(', ')}) share vc_id=${vcStr} on CSI port '${port}'.`,
        expected: 'Unique vc_id per stream on same CSI-2 port',
        actual: owners,
        recommendation: 'Remap colliding streams to distinct CSI-2 virtual channels in deserializer.',
        owner: OWNER_SERDES,
      });
    }
  }

  // 4. Embedded Metadata Checks
  const meta = csi2?.embedded_metadata;
  const metaSpecs = [
    ['embedded_lines_top', 'SERDES-META-001', 'Embedded top metadata line count mismatch'],
    ['embedded_lines_bottom', 'SERDES-META-002', 'Embedded bottom metadata line count mismatch'],
    ['metadata_offset_bytes', 'SERDES-META-003', 'Embedded metadata byte offset mismatch'],
  ] as const;

  const metaOut: Record<string, number | null> = {};
  for (const [field, fid, title] of metaSpecs) {
    const pair = meta?.[field];
    const exp = pair?.expected ?? null;
    const cfg = pair?.configured ?? null;
    metaOut[`${field}_expected`] = exp;
    metaOut[`${field}_configured`] = cfg;
    if (exp !== null && cfg !== null && exp !== cfg) {
      findings.push({
        id: fid,
        domain: 'serdes',
        severity: 'CRITICAL',
        rule: `${field}_mismatch`,
        title,
        message: `${field} configured as ${cfg}, but sensor framing requires ${exp}; causes ISP metadata parser misalignment.`,
        expected: exp,
        actual: cfg,
        recommendation: `Update SoC/V4L2 and deserializer framing config so ${field} == ${exp}.`,
        owner: OWNER_BSP,
      });
    }
  }

  // 5. I2C Boot Timing, Clock, Soft-Reset Sleeps, Power Rails & Register Readbacks
  const i2cOut = validateI2cAndPowerBlock(config.i2c, config.power_rails, findings, {
    recordTable: i2cChecks,
  });

  // 6. Link Margin, Thermal & AEQ Lock Health (or Multi-Link Chain Audit)
  const linkSummaries = hasMultiLinks ? validateMultiLinks(config.links!, findings) : undefined;
  let linkOut: {
    link_margin_db: number | null;
    temperature_c: number | null;
    aeq_locked: boolean;
    aeq_oscillation: boolean;
    aeq_retrain_count: number;
    link_locked: boolean;
    link_count: number;
  };
  if (hasMultiLinks && linkSummaries && linkSummaries.length > 0) {
    const margins = linkSummaries.map((l) => l.link_margin_db).filter((v): v is number => v !== null);
    const temps = linkSummaries.map((l) => l.temperature_c).filter((v): v is number => v !== null);
    linkOut = {
      link_margin_db: margins.length > 0 ? roundNum(Math.min(...margins), 2) : null,
      temperature_c: temps.length > 0 ? roundNum(Math.max(...temps), 1) : null,
      aeq_locked: linkSummaries.every((l) => l.aeq_locked !== false),
      aeq_oscillation: linkSummaries.some((l) => l.aeq_oscillation),
      aeq_retrain_count: linkSummaries.reduce((acc, l) => acc + l.aeq_retrain_count, 0),
      link_locked: linkSummaries.every((l) => l.link_locked),
      link_count: linkSummaries.length,
    };
  } else {
    const lh = validateLinkHealthBlock(config.link_health, findings);
    linkOut = { ...lh, link_count: 1 };
  }

  const sevOrder = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  findings.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || a.id.localeCompare(b.id));

  let status: VerdictStatus = 'PASS';
  if (findings.some((f) => f.severity === 'CRITICAL')) status = 'FAIL';
  else if (findings.some((f) => f.severity === 'WARNING')) status = 'WARN';

  const severity: IncidentSeverity = status === 'FAIL' ? 'P0' : status === 'WARN' ? 'P2' : 'NONE';
  const critCount = findings.filter((f) => f.severity === 'CRITICAL').length;
  const warnCount = findings.filter((f) => f.severity === 'WARNING').length;
  const summary =
    status === 'PASS'
      ? hasMultiLinks && linkSummaries
        ? `Multi-SerDes suite (${linkSummaries.length} links -> ${socInfo.part}) passed all CSI-2, I2C, metadata, and link-margin checks (min margin=${linkOut.link_margin_db?.toFixed(1) ?? '--'} dB).`
        : `${protocol} link (${pair.serializer} -> ${pair.deserializer}) passed all CSI-2, I2C, metadata, and link-margin checks (margin=${linkOut.link_margin_db?.toFixed(1) ?? '--'} dB).`
      : `${protocol} link validation ${status}: ${critCount} critical, ${warnCount} warning findings (${findings[0].title}).`;

  return {
    domain: 'serdes',
    status,
    severity,
    metrics: {
      protocol,
      sensor: sensorInfo.part,
      serializer: pair.serializer,
      deserializer: pair.deserializer,
      soc_receiver: socInfo.part,
      phy_type: phyType,
      tx_lanes: txLanes,
      rx_lanes: rxLanes,
      tx_lane_rate_mbps: roundNum(txRate, 1),
      rx_lane_rate_mbps: roundNum(rxRate, 1),
      raw_pixel_rate_mbps: roundNum(rawPixelRateMbps, 2),
      required_bandwidth_mbps: roundNum(requiredBw, 2),
      aggregate_bandwidth_mbps: roundNum(aggregateBw, 2),
      bandwidth_utilization_pct: roundNum(utilPct, 1),
      vc_count: streams.length,
      vc_collisions: vcCollisions,
      vc_mismatches: vcMismatches,
      embedded_lines_top_expected: metaOut.embedded_lines_top_expected ?? null,
      embedded_lines_top_configured: metaOut.embedded_lines_top_configured ?? null,
      embedded_lines_bottom_expected: metaOut.embedded_lines_bottom_expected ?? null,
      embedded_lines_bottom_configured: metaOut.embedded_lines_bottom_configured ?? null,
      metadata_offset_bytes_expected: metaOut.metadata_offset_bytes_expected ?? null,
      metadata_offset_bytes_configured: metaOut.metadata_offset_bytes_configured ?? null,
      reset_to_i2c_ms: i2cOut.resetToI2cMs,
      min_boot_delay_ms: i2cOut.minBootDelayMs,
      i2c_freq_khz: i2cOut.i2cFreqKhz,
      max_i2c_freq_khz: i2cOut.maxI2cFreqKhz,
      missing_post_reset_sleeps: i2cOut.missingResetSleeps,
      power_rail_violations: i2cOut.powerViolations,
      register_mismatches: i2cOut.regMismatches,
      link_margin_db: linkOut.link_margin_db,
      temperature_c: linkOut.temperature_c,
      aeq_locked: linkOut.aeq_locked,
      aeq_oscillation: linkOut.aeq_oscillation,
      aeq_retrain_count: linkOut.aeq_retrain_count,
      link_locked: linkOut.link_locked,
      link_count: linkOut.link_count,
    },
    links: linkSummaries,
    i2c_checks: i2cChecks,
    findings,
    summary,
  };
}
