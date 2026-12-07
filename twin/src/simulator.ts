/**
 * SerDesLens Twin — single simulation engine for virtual camera ECU telemetry.
 *
 * Unified model: ISP/IQ simulation runs first and produces per-frame payload
 * bytes and ISP latency. Those values feed into the SerDes link simulation,
 * which computes required bandwidth, utilization, margin, and CRC/ECC errors.
 * All values are simulation output — never real hardware measurement.
 */
import type {
  Illuminant,
  ImagerSpec,
  LatencyBudgetEntry,
  ParamImpactSnapshot,
  PerfettoTraceEvent,
  SimulatedFrame,
  SimulatedIspMetrics,
  SimulatedLinkHealth,
  TwinConfig,
  TwinPreset,
  TwinRecommendation,
  TwinResult,
} from './types.js';

const DEFAULT_PRESETS: TwinPreset[] = [
  {
    id: 'healthy_d65',
    label: 'Healthy — D65 daylight',
    illuminant: 'D65',
    brightness: 0.7,
    analogueGain: 1.0,
    ispTuning: 'baseline',
    temperatureC: 45.0,
    fault: 'none',
    imagerId: 'sony_imx728',
    serdesProtocol: 'GMSL2',
  },
  {
    id: 'fault_crc_drop',
    label: 'Fault — SerDes CRC drop (thermal)',
    illuminant: 'D65',
    brightness: 0.7,
    analogueGain: 1.0,
    ispTuning: 'baseline',
    temperatureC: 105.0,
    fault: 'crc_drop',
    imagerId: 'sony_imx728',
    serdesProtocol: 'GMSL2',
  },
  {
    id: 'fault_dma_starvation',
    label: 'Fault — V4L2 DMA-BUF starvation',
    illuminant: 'D65',
    brightness: 0.7,
    analogueGain: 1.0,
    ispTuning: 'baseline',
    temperatureC: 55.0,
    fault: 'dma_starvation',
    imagerId: 'onsemi_ar0823at',
    serdesProtocol: 'FPD-Link III',
  },
  {
    id: 'fault_awb_regression',
    label: 'Fault — ISP AWB regression (illuminant A)',
    illuminant: 'A',
    brightness: 0.4,
    analogueGain: 4.0,
    ispTuning: 'tuned',
    temperatureC: 55.0,
    fault: 'awb_regression',
    imagerId: 'omnivision_ox08b40',
    serdesProtocol: 'ASA-ML',
  },
  {
    id: 'fault_link_margin',
    label: 'Fault — SerDes link margin warn',
    illuminant: 'D65',
    brightness: 0.7,
    analogueGain: 1.0,
    ispTuning: 'baseline',
    temperatureC: 96.5,
    fault: 'link_margin',
    imagerId: 'sony_imx728',
    serdesProtocol: 'FPD-Link IV',
  },
  {
    id: 'fault_vc_collision',
    label: 'Fault — CSI-2 VC collision',
    illuminant: 'D65',
    brightness: 0.7,
    analogueGain: 1.0,
    ispTuning: 'baseline',
    temperatureC: 55.0,
    fault: 'vc_collision',
    imagerId: 'sony_imx623',
    serdesProtocol: 'GMSL2',
  },
];

const ILLUMINANT_WB_SHIFT: Record<Illuminant, number> = {
  D65: 0.0,
  A: 2.5,
  CWF: 1.2,
};

const DEFAULT_IMAGERS: ImagerSpec[] = [
  {
    id: 'sony_imx728',
    label: 'Sony IMX728',
    vendor: 'Sony',
    part: 'IMX728',
    width: 3840,
    height: 2160,
    fps: 30,
    bpp: 12,
    format: 'RAW12',
    minBootDelayMs: 5.0,
    maxI2cFreqKhz: 400,
    embeddedLinesTop: 2,
    embeddedLinesBottom: 0,
    metadataOffsetBytes: 128,
    qe: 0.78,
    darkCurrent: 0.5,
  },
  {
    id: 'onsemi_ar0823at',
    label: 'Onsemi AR0823AT',
    vendor: 'Onsemi',
    part: 'AR0823AT',
    width: 3840,
    height: 2160,
    fps: 30,
    bpp: 12,
    format: 'RAW12',
    minBootDelayMs: 8.0,
    maxI2cFreqKhz: 400,
    embeddedLinesTop: 4,
    embeddedLinesBottom: 2,
    metadataOffsetBytes: 256,
    qe: 0.72,
    darkCurrent: 0.8,
  },
  {
    id: 'omnivision_ox08b40',
    label: 'OmniVision OX08B40',
    vendor: 'OmniVision',
    part: 'OX08B40',
    width: 3840,
    height: 2160,
    fps: 30,
    bpp: 10,
    format: 'RAW10',
    minBootDelayMs: 6.0,
    maxI2cFreqKhz: 400,
    embeddedLinesTop: 2,
    embeddedLinesBottom: 0,
    metadataOffsetBytes: 128,
    qe: 0.75,
    darkCurrent: 0.6,
  },
  {
    id: 'sony_imx623',
    label: 'Sony IMX623',
    vendor: 'Sony',
    part: 'IMX623',
    width: 1920,
    height: 1080,
    fps: 60,
    bpp: 10,
    format: 'RAW10',
    minBootDelayMs: 4.0,
    maxI2cFreqKhz: 400,
    embeddedLinesTop: 2,
    embeddedLinesBottom: 0,
    metadataOffsetBytes: 128,
    qe: 0.70,
    darkCurrent: 0.4,
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function roundNum(value: number, digits = 2): number {
  const factor = 10 ** digits;
  const r = Math.round(value * factor) / factor;
  return r === 0 ? 0 : r;
}

function percentile(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  if (ordered.length === 1) return ordered[0];
  const rank = (ordered.length - 1) * (pct / 100);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  if (low === high) return ordered[low];
  const weight = rank - low;
  return ordered[low] * (1 - weight) + ordered[high] * weight;
}

/** Get all built-in imagers. */
export function getImagers(): ImagerSpec[] {
  return [...DEFAULT_IMAGERS];
}

/** Find an imager by id. */
export function getImager(id: string): ImagerSpec | undefined {
  return DEFAULT_IMAGERS.find((i) => i.id === id);
}

/** Build a TwinConfig from a preset and scenario parameters. */
export function buildConfig(
  preset: TwinPreset,
  overrides: Partial<TwinConfig> & { scenarioId?: string } = {}
): TwinConfig {
  const imager = getImager(overrides.imagerId ?? preset.imagerId);
  return {
    scenarioId: overrides.scenarioId ?? preset.id,
    width: overrides.width ?? imager?.width ?? 3840,
    height: overrides.height ?? imager?.height ?? 2160,
    fps: overrides.fps ?? imager?.fps ?? 30,
    bpp: overrides.bpp ?? imager?.bpp ?? 12,
    format: overrides.format ?? imager?.format ?? 'RAW12',
    illuminant: overrides.illuminant ?? preset.illuminant,
    brightness: overrides.brightness ?? preset.brightness,
    analogueGain: overrides.analogueGain ?? preset.analogueGain,
    ispTuning: overrides.ispTuning ?? preset.ispTuning,
    temperatureC: overrides.temperatureC ?? preset.temperatureC,
    fault: overrides.fault ?? preset.fault,
    frameCount: overrides.frameCount ?? 120,
    serdesLinkRateMbps: overrides.serdesLinkRateMbps ?? 6000,
    serdesProtocol: overrides.serdesProtocol ?? preset.serdesProtocol,
    csiLanes: overrides.csiLanes ?? 4,
    csiLaneRateMbps: overrides.csiLaneRateMbps ?? 1500,
    imagerId: overrides.imagerId ?? preset.imagerId,
  };
}

/** Get all built-in presets. */
export function getPresets(): TwinPreset[] {
  return [...DEFAULT_PRESETS];
}

/** Find a preset by id. */
export function getPreset(id: string): TwinPreset | undefined {
  return DEFAULT_PRESETS.find((p) => p.id === id);
}

/**
 * Run ISP / Image Quality simulation.
 *
 * Produces ISP metrics from illuminant, gain, tuning, and fault. The ISP
 * payload bytes per frame and ISP latency feed into the SerDes link model.
 */
function simulateIsp(config: TwinConfig): SimulatedIspMetrics {
  const wbShift = ILLUMINANT_WB_SHIFT[config.illuminant];

  let highlightClippingPct = 0.8;
  let shadowNoiseFloorDb = -41.5;
  let awbDeltaE = 1.6;
  let edgeMt50 = 0.4;

  if (config.fault === 'awb_regression') {
    highlightClippingPct = 3.2;
    shadowNoiseFloorDb = -33.0;
    awbDeltaE = 5.2 + wbShift;
    edgeMt50 = 0.32;
  } else {
    highlightClippingPct =
      0.8 + (config.analogueGain - 1.0) * 0.05 + wbShift * 0.1;
    shadowNoiseFloorDb = -41.5 - (config.analogueGain - 1.0) * 0.5;
    awbDeltaE = 1.6 + wbShift + (config.analogueGain - 1.0) * 0.1;
    edgeMt50 = 0.4 - (config.analogueGain - 1.0) * 0.01;
    if (config.ispTuning === 'tuned') {
      awbDeltaE = Math.max(0, awbDeltaE - 1.0);
    }
  }

  highlightClippingPct = clamp(highlightClippingPct, 0, 100);
  shadowNoiseFloorDb = clamp(shadowNoiseFloorDb, -50, -20);
  awbDeltaE = clamp(awbDeltaE, 0, 20);
  edgeMt50 = clamp(edgeMt50, 0.1, 1.0);

  // Raw pixels per frame
  const rawPixels = config.width * config.height;
  // Bytes per pixel from bpp
  const bytesPerPixel = config.bpp / 8;
  // ISP compression factor: tuned tuning compresses more; highlight clipping reduces payload
  const compressionFactor =
    config.ispTuning === 'tuned' ? 0.75 : 0.85;
  const payloadReduction = 1.0 - highlightClippingPct / 200.0;
  const payloadBytesPerFrame =
    rawPixels * bytesPerPixel * compressionFactor * payloadReduction;

  // ISP latency: baseline ~4ms, increases with gain and illuminant shift
  const ispLatencyMs =
    4.0 + (config.analogueGain - 1.0) * 0.5 + wbShift * 0.2;

  return {
    highlightClippingPct: roundNum(highlightClippingPct, 2),
    shadowNoiseFloorDb: roundNum(shadowNoiseFloorDb, 1),
    awbDeltaE: roundNum(awbDeltaE, 2),
    edgeMt50: roundNum(edgeMt50, 3),
    payloadBytesPerFrame: roundNum(payloadBytesPerFrame, 0),
    ispLatencyMs: roundNum(ispLatencyMs, 2),
  };
}

/**
 * Run SerDes link simulation.
 *
 * Link health is derived from ISP payload (required bandwidth), temperature,
 * and fault. ISP payload drives required bandwidth; higher utilization reduces
 * margin and increases CRC/ECC errors.
 */
function simulateLink(
  config: TwinConfig,
  isp: SimulatedIspMetrics,
): SimulatedLinkHealth {
  // Required SerDes bandwidth = ISP payload per frame * fps * 8 bits / 1e6 (Mbps)
  const requiredBandwidthMbps =
    (isp.payloadBytesPerFrame * config.fps * 8) / 1_000_000.0;

  // Aggregate bandwidth utilization vs link rate
  const bandwidthUtilizationPct =
    (requiredBandwidthMbps / config.serdesLinkRateMbps) * 100.0;

  // Base link margin from temperature and fault
  let linkMarginDb = 6.0;
  let aeqLocked = true;
  let aeqOscillation = false;
  let aeqRetrainCount = 0;
  let linkLocked = true;
  let crcErrors = 0;
  let eccErrors = 0;

  const thermalSoak = config.temperatureC >= 95.0;

  if (config.fault === 'crc_drop' || config.fault === 'link_margin') {
    linkMarginDb = thermalSoak ? 2.1 : 4.2;
    aeqLocked = thermalSoak ? false : true;
    aeqOscillation = thermalSoak;
    aeqRetrainCount = thermalSoak ? 14 : 2;
    crcErrors = thermalSoak ? 14 : 0;
    eccErrors = thermalSoak ? 47 : 0;
    linkLocked = config.temperatureC < 110.0;
  } else if (config.fault === 'vc_collision') {
    linkMarginDb = 5.5;
  }

  // Utilization pressure reduces margin further
  if (bandwidthUtilizationPct > 90.0) {
    linkMarginDb -= 1.5;
    aeqRetrainCount += 2;
    crcErrors += 5;
    eccErrors += 10;
  } else if (bandwidthUtilizationPct > 75.0) {
    linkMarginDb -= 0.5;
    aeqRetrainCount += 1;
    crcErrors += 2;
    eccErrors += 4;
  }

  linkMarginDb = clamp(linkMarginDb, 0, 12);

  return {
    linkMarginDb: roundNum(linkMarginDb, 1),
    temperatureC: config.temperatureC,
    aeqLocked,
    aeqOscillation,
    aeqRetrainCount,
    linkLocked,
    crcErrors,
    eccErrors,
    bandwidthUtilizationPct: roundNum(bandwidthUtilizationPct, 1),
    requiredBandwidthMbps: roundNum(requiredBandwidthMbps, 1),
    protocol: config.serdesProtocol,
  };
}

/**
 * Run a deterministic Twin simulation.
 *
 * Pipeline: ISP/IQ simulation → SerDes link simulation (fed by ISP payload)
 * → frame generation → DTC codes → overall status → recommendations.
 */
export function simulate(config: TwinConfig): TwinResult {
  const isp = simulateIsp(config);
  const linkHealth = simulateLink(config, isp);

  const frames: SimulatedFrame[] = [];
  const nominalPeriodMs = 1000.0 / config.fps;
  const baseLatencyMs = 10.0;

  let droppedCount = 0;
  for (let i = 0; i < config.frameCount; i++) {
    const tsMs = i * nominalPeriodMs;
    let vsyncJitterMs = 0.18 + i * 0.001;
    let latencyMs = baseLatencyMs + isp.ispLatencyMs + Math.sin(i / 10) * 0.5;
    let dmabufFreeCount = 3;
    let dropped = false;
    let dropReason: string | null = null;
    let frameCrcErrors = 0;
    let frameEccErrors = 0;

    if (config.fault === 'crc_drop' && i % 7 === 0) {
      dropped = true;
      dropReason = 'csi_crc_burst';
      droppedCount++;
      frameCrcErrors = 2;
    } else if (config.fault === 'dma_starvation' && i % 11 === 0) {
      dropped = true;
      dropReason = 'dmabuf_starvation';
      droppedCount++;
      dmabufFreeCount = 0;
    } else if (config.fault === 'vc_collision' && i % 13 === 0) {
      dropped = true;
      dropReason = 'vc_collision';
      droppedCount++;
    }

    if (config.fault === 'crc_drop' || config.fault === 'link_margin') {
      vsyncJitterMs += 2.0;
      latencyMs += 3.0;
    }
    if (config.fault === 'dma_starvation') {
      latencyMs += 5.0;
      vsyncJitterMs += 1.5;
    }

    frames.push({
      frameId: i,
      tsMs: roundNum(tsMs, 3),
      vsyncJitterMs: roundNum(vsyncJitterMs, 2),
      latencyMs: roundNum(latencyMs, 2),
      dmabufFreeCount,
      dropped,
      dropReason,
      crcErrors: frameCrcErrors,
      eccErrors: frameEccErrors,
      ispPayloadBytes: roundNum(isp.payloadBytesPerFrame, 0),
    });
  }

  // DTC codes
  const dtc: string[] = [];
  if (config.fault === 'crc_drop' || config.fault === 'link_margin') {
    dtc.push('C1A001'); // SerDes link margin critical
    if (linkHealth.crcErrors > 0) dtc.push('C1A002'); // CSI-2 CRC errors
  }
  if (config.fault === 'dma_starvation') {
    dtc.push('C1A005'); // V4L2 DMA-BUF starvation
  }
  if (config.fault === 'awb_regression') {
    dtc.push('C1A008'); // ISP AWB Delta-E regression
  }
  if (config.fault === 'vc_collision') {
    dtc.push('C1A003'); // CSI-2 VC collision
  }
  if (config.temperatureC >= 95.0) {
    dtc.push('C1A010'); // Image health / thermal soak
  }
  if (linkHealth.bandwidthUtilizationPct > 90.0) {
    dtc.push('C1A011'); // SerDes bandwidth utilization critical
  }

  // Overall status
  let overallStatus: 'PASS' | 'WARN' | 'FAIL' = 'PASS';
  const criticalDtcs = ['C1A001', 'C1A002', 'C1A003', 'C1A005', 'C1A008'];
  if (criticalDtcs.some((d) => dtc.includes(d)) || droppedCount > 0) {
    overallStatus = 'FAIL';
  } else if (
    linkHealth.linkMarginDb < 5.0 ||
    isp.awbDeltaE > 4.0 ||
    isp.highlightClippingPct > 2.5 ||
    linkHealth.eccErrors > 10 ||
    linkHealth.bandwidthUtilizationPct > 90.0
  ) {
    overallStatus = 'WARN';
  }

  // Recommendations
  const recommendations: TwinRecommendation[] = [];
  if (linkHealth.bandwidthUtilizationPct > 90.0) {
    recommendations.push({
      id: 'REC-SERDES-001',
      severity: 'CRITICAL',
      title: 'SerDes bandwidth utilization critical',
      message: `Link utilization at ${linkHealth.bandwidthUtilizationPct}% exceeds 90% threshold.`,
      rule: 'C1A011',
      stage: 'serdes',
      action: 'Reduce sensor resolution, frame rate, or bpp; or increase SerDes link rate.',
    });
  }
  if (linkHealth.linkMarginDb < 5.0) {
    recommendations.push({
      id: 'REC-SERDES-002',
      severity: 'WARNING',
      title: 'SerDes link margin below threshold',
      message: `Link margin at ${linkHealth.linkMarginDb} dB is below 5 dB.`,
      rule: 'C1A001',
      stage: 'serdes',
      action: 'Reduce thermal stress; if utilization is also high, increase link capacity and inspect AEQ.',
    });
  }
  if (isp.awbDeltaE > 4.0) {
    recommendations.push({
      id: 'REC-ISP-001',
      severity: 'WARNING',
      title: 'ISP AWB Delta-E exceeds threshold',
      message: `AWB Delta-E at ${isp.awbDeltaE} exceeds 4.0 under ${config.illuminant}.`,
      rule: 'C1A008',
      stage: 'isp',
      action: 'Recalibrate AWB matrix for current illuminant; consider tuned ISP profile.',
    });
  }
  if (isp.highlightClippingPct > 2.5) {
    recommendations.push({
      id: 'REC-ISP-002',
      severity: 'WARNING',
      title: 'ISP highlight clipping elevated',
      message: `Highlight clipping at ${isp.highlightClippingPct}% exceeds 2.5%.`,
      rule: 'ISP-CLIP',
      stage: 'isp',
      action: 'Reduce analogue gain or adjust exposure; check tone-mapping knee.',
    });
  }
  if (config.temperatureC >= 95.0) {
    recommendations.push({
      id: 'REC-THERMAL-001',
      severity: 'CRITICAL',
      title: 'Thermal soak detected',
      message: `Sensor temperature at ${config.temperatureC}°C exceeds 95°C threshold.`,
      rule: 'C1A010',
      stage: 'imager',
      action: 'Lower simulated temperature below 95°C to model cooling; this is a simulation-only change.',
    });
  }
  if (config.fault === 'dma_starvation') {
    recommendations.push({
      id: 'REC-V4L2-001',
      severity: 'CRITICAL',
      title: 'V4L2 DMA-BUF starvation detected',
      message: 'Simulated buffer starvation is causing dropped frames.',
      rule: 'C1A005',
      stage: 'v4l2',
      action: 'Clear the injected starvation fault and rerun to verify the capture queue recovers.',
    });
  }
  if (config.fault === 'vc_collision') {
    recommendations.push({
      id: 'REC-CSI2-001',
      severity: 'CRITICAL',
      title: 'CSI-2 virtual-channel collision detected',
      message: 'The injected VC collision is causing dropped frames.',
      rule: 'C1A003',
      stage: 'csi2',
      action: 'Clear the injected VC collision and rerun to verify the stream recovers.',
    });
  }

  return {
    config,
    frames,
    linkHealth,
    isp,
    dtc,
    overallStatus,
    // Deterministic generation stamp derived from the scenario id so repeated
    // runs of the same config produce byte-identical metadata. This is
    // simulation output; it intentionally never claims a real wall-clock time.
    generatedAt: `1970-01-01T00:00:00Z=${config.scenarioId}`,
    recommendations,
    paramImpacts: [],
  };
}

function applyRecommendationToConfig(
  config: TwinConfig,
  recommendation: TwinRecommendation,
  result: TwinResult,
): TwinConfig {
  const next = { ...config };

  switch (recommendation.rule) {
    case 'C1A011':
      next.serdesLinkRateMbps = Math.max(
        config.serdesLinkRateMbps,
        Math.ceil(result.linkHealth.requiredBandwidthMbps / 0.8),
      );
      break;
    case 'C1A001':
      if (config.fault === 'crc_drop' || config.fault === 'link_margin') {
        next.fault = 'none';
      } else {
        next.serdesLinkRateMbps = Math.max(
          config.serdesLinkRateMbps,
          Math.ceil(result.linkHealth.requiredBandwidthMbps / 0.8),
        );
      }
      if (config.temperatureC >= 95) next.temperatureC = 85;
      break;
    case 'C1A008':
      next.ispTuning = 'tuned';
      if (config.fault === 'awb_regression') next.fault = 'none';
      break;
    case 'ISP-CLIP':
      next.analogueGain = Math.max(1, config.analogueGain * 0.5);
      break;
    case 'C1A010':
      next.temperatureC = Math.min(config.temperatureC, 85);
      if (config.fault === 'crc_drop' || config.fault === 'link_margin') {
        next.fault = 'none';
      }
      break;
    case 'C1A005':
      if (config.fault === 'dma_starvation') next.fault = 'none';
      break;
    case 'C1A003':
      if (config.fault === 'vc_collision') next.fault = 'none';
      break;
    default:
      throw new Error(`No Twin remediation is defined for rule ${recommendation.rule}`);
  }

  return next;
}

/** Apply one recommendation and rerun the Twin with its revised configuration. */
export function applyTwinRecommendation(
  result: TwinResult,
  recommendationId: string,
): TwinResult {
  const recommendation = result.recommendations.find(
    (candidate) => candidate.id === recommendationId,
  );
  if (!recommendation) {
    throw new Error(`Recommendation ${recommendationId} is not present in this result`);
  }

  return simulate(applyRecommendationToConfig(result.config, recommendation, result));
}

/** Apply all recommendations from this result together, then rerun the Twin once. */
export function applyAllTwinRecommendations(result: TwinResult): TwinResult {
  if (result.recommendations.length === 0) {
    throw new Error('There are no recommendations to apply');
  }

  const config = result.recommendations.reduce(
    (current, recommendation) =>
      applyRecommendationToConfig(current, recommendation, result),
    result.config,
  );
  return simulate(config);
}

/** Export TwinResult as a diagnostics ScenarioBundle-compatible shape. */
export function twinResultToBundle(result: TwinResult): {
  serdes: unknown;
  trace: unknown;
  isp: unknown;
} {
  const { config, frames, linkHealth, isp } = result;
  const serdes = {
    scenario_id: config.scenarioId,
    link_protocol: 'GMSL2',
    serdes_link_rate_mbps: config.serdesLinkRateMbps,
    sensor: {
      part: 'Virtual Sensor (Twin)',
      width: config.width,
      height: config.height,
      fps: config.fps,
      bpp: config.bpp,
      format: config.format,
    },
    serializer: { part: 'Virtual Serializer (Twin)', protocol: 'GMSL2' },
    deserializer: { part: 'Virtual Deserializer (Twin)', protocol: 'GMSL2' },
    soc_receiver: { part: 'Virtual SoC CSI-2 (Twin)', interface: 'NVCSI-A' },
    csi2: {
      phy_type: 'D-PHY',
      tx_lanes: config.csiLanes,
      rx_lanes: config.csiLanes,
      tx_lane_rate_mbps: config.csiLaneRateMbps,
      rx_lane_rate_mbps: config.csiLaneRateMbps,
      virtual_channels: [
        {
          stream_id: 'twin_front_wide',
          csi_port: 'CSI0',
          tx_vc_id: 0,
          rx_vc_id: 0,
          data_type: config.format,
          width: config.width,
          height: config.height,
          fps: config.fps,
          bpp: config.bpp,
        },
      ],
      embedded_metadata: {
        embedded_lines_top: { expected: 2, configured: 2 },
        embedded_lines_bottom: { expected: 0, configured: 0 },
        metadata_offset_bytes: { expected: 128, configured: 128 },
      },
    },
    i2c: {
      reset_to_i2c_ms: 5.0,
      min_boot_delay_ms: 5.0,
      i2c_freq_khz: 400,
      max_i2c_freq_khz: 400,
      init_sequence: [],
      register_readbacks: [],
    },
    power_rails: [],
    link_health: {
      link_margin_db: linkHealth.linkMarginDb,
      temperature_c: linkHealth.temperatureC,
      thermal_warn_c: 95.0,
      aeq_locked: linkHealth.aeqLocked,
      aeq_oscillation: linkHealth.aeqOscillation,
      aeq_retrain_count: linkHealth.aeqRetrainCount,
      link_locked: linkHealth.linkLocked,
    },
  };

  const trace = {
    scenario_id: config.scenarioId,
    target_fps: config.fps,
    nominal_latency_ms: 10.0,
    v4l2: { allocator: 'vb2-dma-contig', dmabuf_ring_size: 4 },
    pcap_csi_summary: {
      csi_crc_errors: linkHealth.crcErrors,
      csi_ecc_errors: linkHealth.eccErrors,
      total_packets: config.frameCount * 864,
      virtual_channel: 0,
    },
    frames: frames.map((f) => ({
      frame_id: f.frameId,
      ts_ms: f.tsMs,
      vsync_jitter_ms: f.vsyncJitterMs,
      latency_ms: f.latencyMs,
      dmabuf_free_count: f.dmabufFreeCount,
      dropped: f.dropped,
      drop_reason: f.dropReason,
    })),
    events: [],
  };

  const ispBundle = {
    scenario_id: config.scenarioId,
    baseline: {
      version: 'twin-baseline',
      params: {
        tone_mapping_knee: 0.66,
        ltm_gain: 1.3,
        exposure_hdr_ratio: 16,
        awb_r_gain: 1.44,
        awb_b_gain: 1.58,
        denoise_3d_strength: 0.42,
      },
      metrics: {
        highlight_clipping_pct: 0.8,
        shadow_noise_floor_db: -41.5,
        awb_delta_e: 1.6,
        edge_mtf50: 0.4,
      },
    },
    candidate: {
      version: 'twin-candidate',
      params: {
        tone_mapping_knee: 0.66,
        ltm_gain: 1.3,
        exposure_hdr_ratio: 16,
        awb_r_gain: 1.44,
        awb_b_gain: 1.58,
        denoise_3d_strength: 0.42,
      },
      metrics: {
        highlight_clipping_pct: isp.highlightClippingPct,
        shadow_noise_floor_db: isp.shadowNoiseFloorDb,
        awb_delta_e: isp.awbDeltaE,
        edge_mtf50: isp.edgeMt50,
      },
    },
  };

  return { serdes, trace, isp: ispBundle };
}

/** Compute a Perfetto-compatible trace from a TwinResult. */
export function twinResultToPerfetto(result: TwinResult): PerfettoTraceEvent[] {
  const events: PerfettoTraceEvent[] = [];
  const pid = 1001;
  const tidSensor = 1002;
  const tidSerdes = 1003;
  const tidV4l2 = 1004;
  const tidIsp = 1005;

  events.push({
    cat: 'twin',
    name: 'process_name',
    ph: 'M',
    ts: 0,
    pid,
    tid: tidSensor,
    args: { name: 'twin-camera-ecu' },
  });

  for (const frame of result.frames) {
    const startUs = Math.round(frame.tsMs * 1000);
    const durUs = Math.round(frame.latencyMs * 1000);
    events.push({
      cat: 'sensor',
      name: 'frame_capture',
      ph: 'X',
      ts: startUs,
      dur: durUs,
      pid,
      tid: tidSensor,
      args: { frame_id: frame.frameId, dropped: frame.dropped },
    });
    events.push({
      cat: 'isp',
      name: 'isp_pipeline',
      ph: 'X',
      ts: startUs + 500,
      dur: Math.round(result.isp.ispLatencyMs * 1000),
      pid,
      tid: tidIsp,
      args: {
        payload_bytes: frame.ispPayloadBytes,
        latency_ms: frame.latencyMs,
      },
    });
    events.push({
      cat: 'serdes',
      name: 'link_transfer',
      ph: 'X',
      ts: startUs + 3000,
      dur: Math.round(2.0 * 1000),
      pid,
      tid: tidSerdes,
      args: {
        crc_errors: frame.crcErrors,
        ecc_errors: frame.eccErrors,
        bandwidth_mbps: result.linkHealth.requiredBandwidthMbps,
      },
    });
    events.push({
      cat: 'v4l2',
      name: 'vb2_dqbuf',
      ph: 'X',
      ts: startUs + 5000,
      dur: Math.round(1.5 * 1000),
      pid,
      tid: tidV4l2,
      args: { dmabuf_free_count: frame.dmabufFreeCount },
    });
  }

  return events;
}

/** Compute latency budget from a TwinResult. */
export function twinResultToLatencyBudget(
  result: TwinResult,
): LatencyBudgetEntry[] {
  const { frames, linkHealth } = result;
  const sensorReadoutP95 = percentile(
    frames
      .filter((frame) => !frame.dropped)
      .map((frame) => Math.max(0, frame.latencyMs - result.isp.ispLatencyMs)),
    95,
  );
  const droppedFrameCount = frames.filter((frame) => frame.dropped).length;

  return [
    {
      stage: 'Sensor capture',
      budgetMs: 12.0,
      measuredMs: roundNum(sensorReadoutP95, 2),
      headroomMs: roundNum(12.0 - sensorReadoutP95, 2),
      status:
        sensorReadoutP95 > 12.0
          ? 'FAIL'
          : sensorReadoutP95 > 10.5
            ? 'WARN'
            : 'OK',
    },
    {
      stage: 'SerDes link',
      budgetMs: 4.0,
      measuredMs: roundNum(
        linkHealth.linkMarginDb < 5.0 ? 6.0 : 2.0,
        2,
      ),
      headroomMs: roundNum(
        4.0 - (linkHealth.linkMarginDb < 5.0 ? 6.0 : 2.0),
        2,
      ),
      status: linkHealth.linkMarginDb < 5.0 ? 'FAIL' : 'OK',
    },
    {
      stage: 'V4L2 / DMA-BUF',
      budgetMs: 6.0,
      measuredMs: 1.5,
      headroomMs: 4.5,
      status: droppedFrameCount > 0 ? 'FAIL' : 'OK',
    },
    {
      stage: 'ISP pipeline',
      budgetMs: 6.0,
      measuredMs: roundNum(result.isp.ispLatencyMs, 2),
      headroomMs: roundNum(6.0 - result.isp.ispLatencyMs, 2),
      status:
        result.isp.ispLatencyMs > 6.0
          ? 'FAIL'
          : result.isp.ispLatencyMs > 4.5
            ? 'WARN'
            : 'OK',
    },
  ];
}

/** Generate recommendations from a TwinResult. */
export function twinResultToRecommendations(
  result: TwinResult,
): TwinRecommendation[] {
  return result.recommendations ?? [];
}

/** Generate parameter impact snapshots from a TwinResult. */
export function twinResultToParamImpacts(
  result: TwinResult,
): ParamImpactSnapshot[] {
  return result.paramImpacts ?? [];
}
