export type WorkbenchSceneId =
  | 'tunnel-exit-hdr'
  | 'night-rain'
  | 'urban-crosswalk'
  | 'highway-glare';

export type BayerPattern = 'RGGB' | 'RCCB' | 'RCCC';
export type RawBitDepth = 10 | 12 | 14 | 16;
export type HdrExposureMode =
  | 'Linear'
  | 'Staggered-2Exp'
  | 'Dual-Gain-LOFIC'
  | '3-Exp-DOL';
export type DemosaicAlgorithm = 'bilinear' | 'edge-aware';

export const WORKBENCH_PROXY_WIDTH = 480;
export const WORKBENCH_PROXY_HEIGHT = 270;
export const WORKBENCH_METRICS_COUNT = 128;
export const WORKBENCH_PARAM_COUNT = 48;

export const PARAM_IDX = {
  WIDTH: 0,
  HEIGHT: 1,
  SCENE_ID: 2,
  SEED: 3,
  RAW_BIT_DEPTH: 4,
  HDR_MODE: 5,
  DYNAMIC_RANGE_DB: 6,
  EXPOSURE_MS: 7,
  ANALOG_GAIN_DB: 8,
  READ_NOISE_E: 9,
  SHOT_NOISE_FACTOR: 10,
  SERDES_CAPACITY_MBPS: 11,
  REQUIRED_LINK_MBPS: 12,
  SERDES_BER_EXP: 13,
  BURST_ERROR_RATE: 14,
  PACKET_DROP_PROB: 15,
  LOCK_LOSS_PROB: 16,
  TIMING_JITTER_MS: 17,
  DMA_QUEUE_DEPTH: 18,
  HOLD_LAST_ON_DROP: 19,
  ECC_CAPABLE: 20,
  BLC_OFFSET: 21,
  LSC_STRENGTH: 22,
  AWB_R_GAIN: 23,
  AWB_G_GAIN: 24,
  AWB_B_GAIN: 25,
  DEMOSAIC_MODE: 26,
  CCM_SATURATION: 27,
  CCM_WARMTH: 28,
  DENOISE_SPATIAL: 29,
  DENOISE_TEMPORAL: 30,
  SHARPEN_STRENGTH: 31,
  LTM_STRENGTH: 32,
  HIGHLIGHT_KNEE: 33,
  HUMAN_GAMMA: 34,
  MACHINE_HDR_PRESERVE: 35,
  MACHINE_GAMMA: 36,
  MACHINE_EDGE_BOOST: 37,
  USE_UPLOADED_BAYER: 38,
  TARGET_FPS: 39,
} as const;

export const METRIC_IDX = {
  HUMAN_HIST_START: 0,
  MACHINE_HIST_START: 32,
  HUMAN_CLIP_PCT: 64,
  MACHINE_CLIP_PCT: 65,
  SHADOW_NOISE_DB: 66,
  EDGE_MTF50: 67,
  AWB_DELTA_E: 68,
  LINK_EFFECTIVE_MBPS: 69,
  LINK_CAPACITY_MBPS: 70,
  CRC_ERROR_COUNT: 71,
  ECC_CORRECTED_COUNT: 72,
  PACKET_DROPS_COUNT: 73,
  LOCK_LOST_FLAG: 74,
  FRAME_DROPPED_FLAG: 75,
  VSYNC_JITTER_MS: 76,
  DMA_QUEUE_FREE_DEPTH: 77,
  STAGE_IMAGER_MS: 78,
  STAGE_SERDES_MS: 79,
  STAGE_DMA_MS: 80,
  STAGE_ISP_MS: 81,
  STAGE_DUAL_VISION_MS: 82,
  TOTAL_LATENCY_MS: 83,
  MACHINE_CONFIDENCE_AVG: 84,
  MACHINE_BOX_STABILITY_PCT: 85,
  ROI_START: 86,
  BANDWIDTH_OVERRUN_FLAG: 98,
  LOCK_RECOVERY_FRAMES: 99,
} as const;

export const SCENE_ID_TO_CODE: Record<WorkbenchSceneId, number> = {
  'tunnel-exit-hdr': 0,
  'night-rain': 1,
  'urban-crosswalk': 2,
  'highway-glare': 3,
};

export const HDR_MODE_TO_CODE: Record<HdrExposureMode, number> = {
  Linear: 0,
  'Staggered-2Exp': 1,
  'Dual-Gain-LOFIC': 2,
  '3-Exp-DOL': 3,
};

export interface ImagerControlConfig {
  imagerId: string;
  sceneId: WorkbenchSceneId;
  sensorWidth: number;
  sensorHeight: number;
  targetFps: number;
  bayerPattern: BayerPattern;
  rawBitDepth: RawBitDepth;
  hdrMode: HdrExposureMode;
  dynamicRangeDb: number;
  exposureMs: number;
  analogGainDb: number;
  readNoiseE: number;
  shotNoiseFactor: number;
}

export interface SerdesFaultConfig {
  serdesPairId: string;
  socId: string;
  protocol: string;
  csiLanes: number;
  csiLaneRateMbps: number;
  virtualChannel: number;
  capacityMbps: number;
  berExponent: number;
  burstErrorRate: number;
  packetDropProb: number;
  lockLossProb: number;
  timingJitterMs: number;
  dmaQueueDepth: number;
  holdLastOnDrop: boolean;
  eccCapable: boolean;
}

export interface IspControlConfig {
  blcOffset: number;
  lscStrength: number;
  awbRGain: number;
  awbGGain: number;
  awbBGain: number;
  demosaicMode: DemosaicAlgorithm;
  ccmSaturation: number;
  ccmWarmth: number;
  denoiseSpatial: number;
  denoiseTemporal: number;
  sharpenStrength: number;
  ltmStrength: number;
  highlightKnee: number;
  humanGamma: number;
  machineHdrPreserve: number;
  machineGamma: number;
  machineEdgeBoost: number;
}

export interface PerceptionRoiBox {
  id: string;
  label: string;
  xNorm: number;
  yNorm: number;
  wNorm: number;
  hNorm: number;
  confidence: number;
}

export interface DualVisionTelemetrySnapshot {
  seq: number;
  width: number;
  height: number;
  engineMode: 'wasm-worker';
  humanHist: number[];
  machineHist: number[];
  humanHighlightClippingPct: number;
  machineHighlightClippingPct: number;
  shadowNoiseFloorDb: number;
  edgeMtf50: number;
  awbDeltaE: number;
  linkEffectiveMbps: number;
  linkCapacityMbps: number;
  requiredLinkMbps: number;
  bandwidthUtilizationPct: number;
  bandwidthOverrun: boolean;
  crcErrors: number;
  eccCorrected: number;
  packetDrops: number;
  lockLost: boolean;
  lockRecoveryFrames: number;
  frameDropped: boolean;
  vsyncJitterMs: number;
  dmaFreeDepth: number;
  stageLatenciesMs: {
    imager: number;
    serdes: number;
    dma: number;
    isp: number;
    dualVision: number;
    total: number;
  };
  machineConfidenceAvg: number;
  machineBoxStabilityPct: number;
  rois: PerceptionRoiBox[];
}

export interface WorkbenchPipelineConfig {
  seed: number;
  imager: ImagerControlConfig;
  serdes: SerdesFaultConfig;
  isp: IspControlConfig;
}

export interface ScenarioAssertionThresholds {
  maxFrameDropPct: number;
  maxPipelineLatencyMs: number;
  minEdgeMtf50: number;
  maxHumanClipPct: number;
  maxMachineClipPct: number;
  minShadowSnrDb: number;
  minBoxStabilityPct: number;
  maxAwbDeltaE: number;
  allowLockLoss: boolean;
}

export interface WorkbenchScenarioCase {
  id: string;
  title: string;
  category: 'hdr' | 'low-light' | 'serdes-fault' | 'sync-jitter' | 'custom';
  symptom: string;
  description: string;
  frameCount: number;
  config: WorkbenchPipelineConfig;
  thresholds: ScenarioAssertionThresholds;
}

export interface AssertionCheckResult {
  key: keyof ScenarioAssertionThresholds;
  label: string;
  observed: string;
  expected: string;
  passed: boolean;
}

export interface ScenarioRunResult {
  scenarioId: string;
  title: string;
  passed: boolean;
  executedFrames: number;
  droppedFrames: number;
  dropRatePct: number;
  lockLossFrames: number;
  totalCrcErrors: number;
  totalEccCorrected: number;
  maxLatencyMs: number;
  p95LatencyMs: number;
  avgEdgeMtf50: number;
  avgHumanClipPct: number;
  avgMachineClipPct: number;
  worstShadowNoiseDb: number;
  avgBoxStabilityPct: number;
  avgAwbDeltaE: number;
  assertions: AssertionCheckResult[];
  lastTelemetry: DualVisionTelemetrySnapshot;
  timestampIso: string;
}

export type CloudflareStorageMode = 'kv' | 'ephemeral-isolate' | 'local-storage';

export interface SavedPresetRecord {
  id: string;
  name: string;
  author: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  config: WorkbenchPipelineConfig;
  osTarget?: 'linux_v4l2' | 'autosar_adaptive' | 'android_automotive' | 'qnx_neutrino';
}

export interface BenchmarkRunRecord {
  id: string;
  presetName: string;
  scenarioId: string;
  passed: boolean;
  dropRatePct: number;
  p95LatencyMs: number;
  boxStabilityPct: number;
  edgeMtf50: number;
  createdAt: string;
  report: ScenarioRunResult;
}

export function computeRequiredLinkMbps(imager: ImagerControlConfig): number {
  const rawMbps =
    (imager.sensorWidth *
      imager.sensorHeight *
      imager.rawBitDepth *
      imager.targetFps) /
    1_000_000;
  // CSI-2 blanking + embedded metadata + HDR DOL multiplier factor
  const hdrFactor =
    imager.hdrMode === 'Linear'
      ? 1.18
      : imager.hdrMode === 'Dual-Gain-LOFIC'
        ? 1.24
        : imager.hdrMode === 'Staggered-2Exp'
          ? 1.48
          : 1.72;
  return Math.round(rawMbps * hdrFactor * 100) / 100;
}

export function packWorkbenchParams(
  target: Float32Array,
  config: WorkbenchPipelineConfig,
  proxyWidth = WORKBENCH_PROXY_WIDTH,
  proxyHeight = WORKBENCH_PROXY_HEIGHT,
  useUploadedBayer = false
): Float32Array {
  const { imager, serdes, isp } = config;
  target.fill(0);
  target[PARAM_IDX.WIDTH] = proxyWidth;
  target[PARAM_IDX.HEIGHT] = proxyHeight;
  target[PARAM_IDX.SCENE_ID] = SCENE_ID_TO_CODE[imager.sceneId] ?? 0;
  target[PARAM_IDX.SEED] = config.seed >>> 0;
  target[PARAM_IDX.RAW_BIT_DEPTH] = imager.rawBitDepth;
  target[PARAM_IDX.HDR_MODE] = HDR_MODE_TO_CODE[imager.hdrMode] ?? 1;
  target[PARAM_IDX.DYNAMIC_RANGE_DB] = imager.dynamicRangeDb;
  target[PARAM_IDX.EXPOSURE_MS] = imager.exposureMs;
  target[PARAM_IDX.ANALOG_GAIN_DB] = imager.analogGainDb;
  target[PARAM_IDX.READ_NOISE_E] = imager.readNoiseE;
  target[PARAM_IDX.SHOT_NOISE_FACTOR] = imager.shotNoiseFactor;

  target[PARAM_IDX.SERDES_CAPACITY_MBPS] = serdes.capacityMbps;
  target[PARAM_IDX.REQUIRED_LINK_MBPS] = computeRequiredLinkMbps(imager);
  target[PARAM_IDX.SERDES_BER_EXP] = serdes.berExponent;
  target[PARAM_IDX.BURST_ERROR_RATE] = serdes.burstErrorRate;
  target[PARAM_IDX.PACKET_DROP_PROB] = serdes.packetDropProb;
  target[PARAM_IDX.LOCK_LOSS_PROB] = serdes.lockLossProb;
  target[PARAM_IDX.TIMING_JITTER_MS] = serdes.timingJitterMs;
  target[PARAM_IDX.DMA_QUEUE_DEPTH] = serdes.dmaQueueDepth;
  target[PARAM_IDX.HOLD_LAST_ON_DROP] = serdes.holdLastOnDrop ? 1 : 0;
  target[PARAM_IDX.ECC_CAPABLE] = serdes.eccCapable ? 1 : 0;

  target[PARAM_IDX.BLC_OFFSET] = isp.blcOffset;
  target[PARAM_IDX.LSC_STRENGTH] = isp.lscStrength;
  target[PARAM_IDX.AWB_R_GAIN] = isp.awbRGain;
  target[PARAM_IDX.AWB_G_GAIN] = isp.awbGGain;
  target[PARAM_IDX.AWB_B_GAIN] = isp.awbBGain;
  target[PARAM_IDX.DEMOSAIC_MODE] = isp.demosaicMode === 'edge-aware' ? 1 : 0;
  target[PARAM_IDX.CCM_SATURATION] = isp.ccmSaturation;
  target[PARAM_IDX.CCM_WARMTH] = isp.ccmWarmth;
  target[PARAM_IDX.DENOISE_SPATIAL] = isp.denoiseSpatial;
  target[PARAM_IDX.DENOISE_TEMPORAL] = isp.denoiseTemporal;
  target[PARAM_IDX.SHARPEN_STRENGTH] = isp.sharpenStrength;
  target[PARAM_IDX.LTM_STRENGTH] = isp.ltmStrength;
  target[PARAM_IDX.HIGHLIGHT_KNEE] = isp.highlightKnee;
  target[PARAM_IDX.HUMAN_GAMMA] = isp.humanGamma;
  target[PARAM_IDX.MACHINE_HDR_PRESERVE] = isp.machineHdrPreserve;
  target[PARAM_IDX.MACHINE_GAMMA] = isp.machineGamma;
  target[PARAM_IDX.MACHINE_EDGE_BOOST] = isp.machineEdgeBoost;
  target[PARAM_IDX.USE_UPLOADED_BAYER] = useUploadedBayer ? 1 : 0;
  target[PARAM_IDX.TARGET_FPS] = imager.targetFps;
  return target;
}

export function unpackMetricsSnapshot(
  metrics: Float32Array,
  seq: number,
  width: number,
  height: number,
  requiredLinkMbps: number
): DualVisionTelemetrySnapshot {
  const humanHist: number[] = [];
  const machineHist: number[] = [];
  for (let i = 0; i < 32; i += 1) {
    humanHist.push(Math.round((metrics[METRIC_IDX.HUMAN_HIST_START + i] ?? 0) * 100) / 100);
    machineHist.push(
      Math.round((metrics[METRIC_IDX.MACHINE_HIST_START + i] ?? 0) * 100) / 100
    );
  }

  const labels = ['Lead Vehicle', 'VRU / Pedestrian', 'Lane Marker ROI'];
  const rois: PerceptionRoiBox[] = [0, 1, 2].map((idx) => {
    const base = METRIC_IDX.ROI_START + idx * 4;
    const rawConf = metrics[METRIC_IDX.MACHINE_CONFIDENCE_AVG] ?? 0.85;
    const penalty = idx * 0.04;
    return {
      id: `roi-${idx}`,
      label: labels[idx] ?? `ROI-${idx}`,
      xNorm: metrics[base] ?? 0.1,
      yNorm: metrics[base + 1] ?? 0.3,
      wNorm: metrics[base + 2] ?? 0.15,
      hNorm: metrics[base + 3] ?? 0.2,
      confidence: Math.max(0.05, Math.min(0.99, rawConf - penalty)),
    };
  });

  const cap = Math.max(1, metrics[METRIC_IDX.LINK_CAPACITY_MBPS] ?? 6000);
  const eff = metrics[METRIC_IDX.LINK_EFFECTIVE_MBPS] ?? requiredLinkMbps;
  return {
    seq,
    width,
    height,
    engineMode: 'wasm-worker',
    humanHist,
    machineHist,
    humanHighlightClippingPct:
      Math.round((metrics[METRIC_IDX.HUMAN_CLIP_PCT] ?? 0) * 100) / 100,
    machineHighlightClippingPct:
      Math.round((metrics[METRIC_IDX.MACHINE_CLIP_PCT] ?? 0) * 100) / 100,
    shadowNoiseFloorDb: Math.round((metrics[METRIC_IDX.SHADOW_NOISE_DB] ?? -42) * 100) / 100,
    edgeMtf50: Math.round((metrics[METRIC_IDX.EDGE_MTF50] ?? 0) * 1000) / 1000,
    awbDeltaE: Math.round((metrics[METRIC_IDX.AWB_DELTA_E] ?? 0) * 100) / 100,
    linkEffectiveMbps: Math.round(eff * 100) / 100,
    linkCapacityMbps: Math.round(cap * 100) / 100,
    requiredLinkMbps: Math.round(requiredLinkMbps * 100) / 100,
    bandwidthUtilizationPct: Math.round((eff / cap) * 1000) / 10,
    bandwidthOverrun: (metrics[METRIC_IDX.BANDWIDTH_OVERRUN_FLAG] ?? 0) >= 0.5,
    crcErrors: Math.round(metrics[METRIC_IDX.CRC_ERROR_COUNT] ?? 0),
    eccCorrected: Math.round(metrics[METRIC_IDX.ECC_CORRECTED_COUNT] ?? 0),
    packetDrops: Math.round(metrics[METRIC_IDX.PACKET_DROPS_COUNT] ?? 0),
    lockLost: (metrics[METRIC_IDX.LOCK_LOST_FLAG] ?? 0) >= 0.5,
    lockRecoveryFrames: Math.round(metrics[METRIC_IDX.LOCK_RECOVERY_FRAMES] ?? 0),
    frameDropped: (metrics[METRIC_IDX.FRAME_DROPPED_FLAG] ?? 0) >= 0.5,
    vsyncJitterMs: Math.round((metrics[METRIC_IDX.VSYNC_JITTER_MS] ?? 0) * 100) / 100,
    dmaFreeDepth: Math.round(metrics[METRIC_IDX.DMA_QUEUE_FREE_DEPTH] ?? 0),
    stageLatenciesMs: {
      imager: Math.round((metrics[METRIC_IDX.STAGE_IMAGER_MS] ?? 0) * 100) / 100,
      serdes: Math.round((metrics[METRIC_IDX.STAGE_SERDES_MS] ?? 0) * 100) / 100,
      dma: Math.round((metrics[METRIC_IDX.STAGE_DMA_MS] ?? 0) * 100) / 100,
      isp: Math.round((metrics[METRIC_IDX.STAGE_ISP_MS] ?? 0) * 100) / 100,
      dualVision: Math.round((metrics[METRIC_IDX.STAGE_DUAL_VISION_MS] ?? 0) * 100) / 100,
      total: Math.round((metrics[METRIC_IDX.TOTAL_LATENCY_MS] ?? 0) * 100) / 100,
    },
    machineConfidenceAvg:
      Math.round((metrics[METRIC_IDX.MACHINE_CONFIDENCE_AVG] ?? 0) * 1000) / 1000,
    machineBoxStabilityPct:
      Math.round((metrics[METRIC_IDX.MACHINE_BOX_STABILITY_PCT] ?? 0) * 10) / 10,
    rois,
  };
}

export function createDefaultWorkbenchConfig(): WorkbenchPipelineConfig {
  return {
    seed: 1337,
    imager: {
      imagerId: 'IMX728',
      sceneId: 'tunnel-exit-hdr',
      sensorWidth: 3840,
      sensorHeight: 2160,
      targetFps: 30,
      bayerPattern: 'RGGB',
      rawBitDepth: 12,
      hdrMode: 'Dual-Gain-LOFIC',
      dynamicRangeDb: 120,
      exposureMs: 11.2,
      analogGainDb: 6,
      readNoiseE: 2.1,
      shotNoiseFactor: 1.0,
    },
    serdes: {
      serdesPairId: 'MAX96717_GMSL2',
      socId: 'ORIN_NVCSI',
      protocol: 'GMSL2',
      csiLanes: 4,
      csiLaneRateMbps: 1500,
      virtualChannel: 0,
      capacityMbps: 6000,
      berExponent: -8,
      burstErrorRate: 0.0,
      packetDropProb: 0.0,
      lockLossProb: 0.0,
      timingJitterMs: 0.35,
      dmaQueueDepth: 8,
      holdLastOnDrop: true,
      eccCapable: true,
    },
    isp: {
      blcOffset: 0.015,
      lscStrength: 0.42,
      awbRGain: 1.02,
      awbGGain: 1.0,
      awbBGain: 1.04,
      demosaicMode: 'edge-aware',
      ccmSaturation: 1.12,
      ccmWarmth: 0.0,
      denoiseSpatial: 0.25,
      denoiseTemporal: 0.2,
      sharpenStrength: 0.65,
      ltmStrength: 0.62,
      highlightKnee: 0.72,
      humanGamma: 2.2,
      machineHdrPreserve: 0.88,
      machineGamma: 1.12,
      machineEdgeBoost: 0.45,
    },
  };
}
