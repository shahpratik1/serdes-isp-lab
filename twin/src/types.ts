/**
 * SerDesLens Twin — typed simulation types for the virtual camera ECU.
 *
 * This is the single simulation source of truth. Sensor, ISP/IQ, SerDes link,
 * V4L2 queue, and DTC logic exist here only. The web app, Node CLI, and Worker
 * all import from this package.
 *
 * All values produced by the Twin are simulation output. Nothing here
 * represents real hardware measurement.
 */
export type Illuminant = 'D65' | 'A' | 'CWF';

export type TwinFault =
  | 'none'
  | 'crc_drop'
  | 'dma_starvation'
  | 'awb_regression'
  | 'link_margin'
  | 'vc_collision';

export type SerdesProtocol = 'GMSL2' | 'GMSL3' | 'FPD-Link III' | 'FPD-Link IV' | 'ASA-ML';

export interface ImagerSpec {
  id: string;
  label: string;
  vendor: string;
  part: string;
  width: number;
  height: number;
  fps: number;
  bpp: number;
  format: string;
  minBootDelayMs: number;
  maxI2cFreqKhz: number;
  embeddedLinesTop: number;
  embeddedLinesBottom: number;
  metadataOffsetBytes: number;
  /** Base quantum efficiency (0-1) affecting noise floor */
  qe: number;
  /** Base dark current in e-/s/pixel */
  darkCurrent: number;
}

export interface TwinPreset {
  id: string;
  label: string;
  illuminant: Illuminant;
  brightness: number;
  analogueGain: number;
  ispTuning: 'baseline' | 'tuned';
  temperatureC: number;
  fault: TwinFault;
  imagerId: string;
  serdesProtocol: SerdesProtocol;
}

export interface TwinConfig {
  scenarioId: string;
  width: number;
  height: number;
  fps: number;
  bpp: number;
  format: string;
  illuminant: Illuminant;
  brightness: number;
  analogueGain: number;
  ispTuning: 'baseline' | 'tuned';
  temperatureC: number;
  fault: TwinFault;
  frameCount: number;
  serdesLinkRateMbps: number;
  serdesProtocol: SerdesProtocol;
  csiLanes: number;
  csiLaneRateMbps: number;
  imagerId: string;
}

/** ISP / Image Quality simulation results. */
export interface SimulatedIspMetrics {
  highlightClippingPct: number;
  shadowNoiseFloorDb: number;
  awbDeltaE: number;
  edgeMt50: number;
  /** Effective payload bytes per frame after ISP processing (compression, etc.) */
  payloadBytesPerFrame: number;
  /** ISP processing latency per frame in ms */
  ispLatencyMs: number;
}

/** SerDes link simulation results, derived from ISP payload + link parameters. */
export interface SimulatedLinkHealth {
  linkMarginDb: number;
  temperatureC: number;
  aeqLocked: boolean;
  aeqOscillation: boolean;
  aeqRetrainCount: number;
  linkLocked: boolean;
  crcErrors: number;
  eccErrors: number;
  /** Aggregate bandwidth utilization % including ISP payload overhead */
  bandwidthUtilizationPct: number;
  /** Required SerDes bandwidth in Mbps given ISP payload */
  requiredBandwidthMbps: number;
  protocol: SerdesProtocol;
}

/** Per-frame simulated telemetry. */
export interface SimulatedFrame {
  frameId: number;
  tsMs: number;
  vsyncJitterMs: number;
  latencyMs: number;
  dmabufFreeCount: number;
  dropped: boolean;
  dropReason: string | null;
  crcErrors: number;
  eccErrors: number;
  ispPayloadBytes: number;
}

export interface TwinResult {
  config: TwinConfig;
  frames: SimulatedFrame[];
  linkHealth: SimulatedLinkHealth;
  isp: SimulatedIspMetrics;
  dtc: string[];
  overallStatus: 'PASS' | 'WARN' | 'FAIL';
  generatedAt: string;
  recommendations: TwinRecommendation[];
  paramImpacts: ParamImpactSnapshot[];
}

export interface PerfettoTraceEvent {
  cat: string;
  name: string;
  ph: 'X' | 'i' | 's' | 't' | 'M';
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: Record<string, unknown>;
}

export interface LatencyBudgetEntry {
  stage: string;
  budgetMs: number;
  measuredMs: number;
  headroomMs: number;
  status: 'OK' | 'WARN' | 'FAIL';
}

/** Recommendation generated from simulation results. */
export interface TwinRecommendation {
  id: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  message: string;
  rule: string;
  stage: 'imager' | 'isp' | 'serdes' | 'csi2' | 'v4l2';
  action: string;
}

/**
 * Parameter impact snapshot showing how image quality changes
 * based on parameter adjustments.
 */
export interface ParamImpactSnapshot {
  param: string;
  baselineValue: number | string;
  changedValue: number | string;
  impact: 'LOW' | 'MEDIUM' | 'HIGH';
  description: string;
  affectedMetric: 'highlightClipping' | 'shadowNoise' | 'awbDeltaE' | 'edgeMt50' | 'bandwidth';
}

/**
 * Twin metadata attached to every exported Twin bundle, Markdown brief,
 * and Perfetto trace. Marks all Twin output as simulated.
 */
export interface TwinMetadata {
  simulated: boolean;
  source: string;
  generated_at: string;
  preset?: string;
  run_id?: string;
}
