import {
  AssertionCheckResult,
  DualVisionTelemetrySnapshot,
  ScenarioAssertionThresholds,
  ScenarioRunResult,
  WorkbenchPipelineConfig,
  WorkbenchScenarioCase,
  createDefaultWorkbenchConfig,
} from '../workbench.ts';

function buildScenarioCase(
  base: Omit<WorkbenchScenarioCase, 'config'> & {
    patch: {
      seed?: number;
      imager?: Partial<WorkbenchPipelineConfig['imager']>;
      serdes?: Partial<WorkbenchPipelineConfig['serdes']>;
      isp?: Partial<WorkbenchPipelineConfig['isp']>;
    };
  }
): WorkbenchScenarioCase {
  const d = createDefaultWorkbenchConfig();
  return {
    id: base.id,
    title: base.title,
    category: base.category,
    symptom: base.symptom,
    description: base.description,
    frameCount: base.frameCount,
    thresholds: base.thresholds,
    config: {
      seed: base.patch.seed ?? d.seed,
      imager: { ...d.imager, ...base.patch.imager },
      serdes: { ...d.serdes, ...base.patch.serdes },
      isp: { ...d.isp, ...base.patch.isp },
    },
  };
}

export const WORKBENCH_SCENARIOS: WorkbenchScenarioCase[] = [
  buildScenarioCase({
    id: 'tunnel-exit-hdr-glare',
    title: 'Tunnel Exit HDR Glare (Spec-Fail Baseline vs Tuned)',
    category: 'hdr',
    symptom: 'Specular portal saturates Human display & perception blinds oncoming vehicle',
    description:
      '120dB bright solar tunnel portal with elevated exposure (24ms) and weak LTM knee (0.14). Tests Human vs Machine HDR clipping separation.',
    frameCount: 16,
    patch: {
      seed: 4201,
      imager: {
        imagerId: 'IMX728',
        sceneId: 'tunnel-exit-hdr',
        hdrMode: 'Dual-Gain-LOFIC',
        dynamicRangeDb: 120,
        exposureMs: 24.0,
        analogGainDb: 6,
      },
      serdes: {
        serdesPairId: 'MAX96717_GMSL2',
        socId: 'ORIN_NVCSI',
        berExponent: -8,
      },
      isp: {
        ltmStrength: 0.14,
        highlightKnee: 0.48,
        humanGamma: 2.1,
        machineHdrPreserve: 0.92,
        machineGamma: 1.15,
        machineEdgeBoost: 0.55,
      },
    },
    thresholds: {
      maxFrameDropPct: 1.0,
      maxPipelineLatencyMs: 30.0,
      minEdgeMtf50: 0.14,
      maxHumanClipPct: 8.0,
      maxMachineClipPct: 3.5,
      minShadowSnrDb: -34.0,
      minBoxStabilityPct: 82.0,
      maxAwbDeltaE: 4.5,
      allowLockLoss: false,
    },
  }),
  buildScenarioCase({
    id: 'night-rain-high-gain',
    title: 'Night Rain + High Gain Noise vs MTF Blur',
    category: 'low-light',
    symptom: 'Low-light wet reflection glare with high analog gain noise or heavy-3DNR lane blur',
    description:
      '26dB analog gain amplifies shot/read noise floor during wet night driving; excessive spatial denoise drops Edge MTF50.',
    frameCount: 16,
    patch: {
      seed: 7309,
      imager: {
        imagerId: 'AR0823AT',
        sceneId: 'night-rain',
        hdrMode: 'Staggered-2Exp',
        dynamicRangeDb: 120,
        exposureMs: 18.5,
        analogGainDb: 26,
        readNoiseE: 4.2,
        shotNoiseFactor: 1.8,
      },
      serdes: {
        serdesPairId: 'DS90UB953_FPD3',
        protocol: 'FPD-Link III',
        capacityMbps: 4160,
        csiLanes: 4,
        csiLaneRateMbps: 1040,
      },
      isp: {
        denoiseSpatial: 0.72,
        denoiseTemporal: 0.55,
        sharpenStrength: 0.35,
        ltmStrength: 0.68,
        machineHdrPreserve: 0.85,
      },
    },
    thresholds: {
      maxFrameDropPct: 1.0,
      maxPipelineLatencyMs: 32.0,
      minEdgeMtf50: 0.14,
      maxHumanClipPct: 6.5,
      maxMachineClipPct: 4.0,
      minShadowSnrDb: -35.0,
      minBoxStabilityPct: 78.0,
      maxAwbDeltaE: 4.8,
      allowLockLoss: false,
    },
  }),
  buildScenarioCase({
    id: 'serdes-burst-crc-drop',
    title: 'SerDes Burst CRC & Frame Drop Recovery',
    category: 'serdes-fault',
    symptom: 'Thermal coax fade injects burst CRC tears, packet drops & AEQ lock-loss windows',
    description:
      'Injects uncorrectable burst CRC scanline errors (BER 1e-3.6), 30% packet drops, and transient lock loss to validate SerDes fault resilience & recovery.',
    frameCount: 20,
    patch: {
      seed: 9012,
      imager: {
        imagerId: 'IMX728',
        sceneId: 'urban-crosswalk',
        rawBitDepth: 12,
        hdrMode: 'Dual-Gain-LOFIC',
      },
      serdes: {
        serdesPairId: 'MAX96717_GMSL2',
        berExponent: -3.6,
        burstErrorRate: 0.55,
        packetDropProb: 0.3,
        lockLossProb: 0.2,
        timingJitterMs: 1.6,
        eccCapable: false,
        holdLastOnDrop: true,
      },
    },
    thresholds: {
      maxFrameDropPct: 2.0,
      maxPipelineLatencyMs: 28.0,
      minEdgeMtf50: 0.16,
      maxHumanClipPct: 5.0,
      maxMachineClipPct: 3.5,
      minShadowSnrDb: -35.0,
      minBoxStabilityPct: 85.0,
      maxAwbDeltaE: 4.0,
      allowLockLoss: false,
    },
  }),
  buildScenarioCase({
    id: 'camera-sync-jitter',
    title: 'Multi-Cam Sync Jitter & DMA Starvation',
    category: 'sync-jitter',
    symptom: '10.5ms VSync jitter + shallow 3-buffer DMA ring triggers perception box jitter & deadline breach',
    description:
      'Simulates IRQ/scheduler contention on Linux/RT capture ingress with minimal DMA ring headroom and AWB warm drift.',
    frameCount: 16,
    patch: {
      seed: 5510,
      imager: {
        imagerId: 'OX08B40',
        sceneId: 'highway-glare',
        targetFps: 30,
        exposureMs: 15.0,
      },
      serdes: {
        serdesPairId: 'ASA_ML_8G',
        protocol: 'ASA-ML',
        capacityMbps: 16000,
        timingJitterMs: 10.5,
        dmaQueueDepth: 3,
      },
      isp: {
        awbRGain: 1.52,
        awbGGain: 1.0,
        awbBGain: 0.78,
        ltmStrength: 0.72,
      },
    },
    thresholds: {
      maxFrameDropPct: 1.0,
      maxPipelineLatencyMs: 24.0,
      minEdgeMtf50: 0.16,
      maxHumanClipPct: 5.5,
      maxMachineClipPct: 3.5,
      minShadowSnrDb: -34.0,
      minBoxStabilityPct: 86.0,
      maxAwbDeltaE: 3.8,
      allowLockLoss: false,
    },
  }),
];

function percentile95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.95));
  return sorted[idx] ?? 0;
}

export function evaluateScenarioAssertions(
  scenarioId: string,
  title: string,
  frames: DualVisionTelemetrySnapshot[],
  thresholds: ScenarioAssertionThresholds
): ScenarioRunResult {
  const executedFrames = Math.max(1, frames.length);
  const droppedFrames = frames.filter((f) => f.frameDropped).length;
  const dropRatePct = Math.round((droppedFrames / executedFrames) * 1000) / 10;
  const lockLossFrames = frames.filter((f) => f.lockLost).length;
  const totalCrcErrors = frames.reduce((s, f) => s + f.crcErrors, 0);
  const totalEccCorrected = frames.reduce((s, f) => s + f.eccCorrected, 0);
  const latencies = frames.map((f) => f.stageLatenciesMs.total);
  const maxLatencyMs = Math.round(Math.max(...latencies, 0) * 100) / 100;
  const p95LatencyMs = Math.round(percentile95(latencies) * 100) / 100;

  const avg = (arr: number[]) =>
    arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;

  const avgEdgeMtf50 = Math.round(avg(frames.map((f) => f.edgeMtf50)) * 1000) / 1000;
  const avgHumanClipPct =
    Math.round(avg(frames.map((f) => f.humanHighlightClippingPct)) * 100) / 100;
  const avgMachineClipPct =
    Math.round(avg(frames.map((f) => f.machineHighlightClippingPct)) * 100) / 100;
  const worstShadowNoiseDb =
    Math.round(Math.max(...frames.map((f) => f.shadowNoiseFloorDb), -55) * 100) / 100;
  const avgBoxStabilityPct =
    Math.round(avg(frames.map((f) => f.machineBoxStabilityPct)) * 10) / 10;
  const avgAwbDeltaE = Math.round(avg(frames.map((f) => f.awbDeltaE)) * 100) / 100;

  const assertions: AssertionCheckResult[] = [
    {
      key: 'maxFrameDropPct',
      label: 'Frame Drop Rate (%)',
      observed: `${dropRatePct}%`,
      expected: `<= ${thresholds.maxFrameDropPct}%`,
      passed: dropRatePct <= thresholds.maxFrameDropPct,
    },
    {
      key: 'allowLockLoss',
      label: 'SerDes Lock Stability',
      observed: `${lockLossFrames} lock-loss frame(s)`,
      expected: thresholds.allowLockLoss ? 'Lock loss allowed' : '0 lock-loss frames',
      passed: thresholds.allowLockLoss || lockLossFrames === 0,
    },
    {
      key: 'maxPipelineLatencyMs',
      label: 'P95 Pipeline Latency (ms)',
      observed: `${p95LatencyMs} ms`,
      expected: `<= ${thresholds.maxPipelineLatencyMs} ms`,
      passed: p95LatencyMs <= thresholds.maxPipelineLatencyMs,
    },
    {
      key: 'maxHumanClipPct',
      label: 'Human Vision Highlight Clipping (%)',
      observed: `${avgHumanClipPct}%`,
      expected: `<= ${thresholds.maxHumanClipPct}%`,
      passed: avgHumanClipPct <= thresholds.maxHumanClipPct,
    },
    {
      key: 'maxMachineClipPct',
      label: 'Machine Vision HDR Clipping (%)',
      observed: `${avgMachineClipPct}%`,
      expected: `<= ${thresholds.maxMachineClipPct}%`,
      passed: avgMachineClipPct <= thresholds.maxMachineClipPct,
    },
    {
      key: 'minEdgeMtf50',
      label: 'Edge MTF50 Sharpness',
      observed: `${avgEdgeMtf50}`,
      expected: `>= ${thresholds.minEdgeMtf50}`,
      passed: avgEdgeMtf50 >= thresholds.minEdgeMtf50,
    },
    {
      key: 'minShadowSnrDb',
      label: 'Shadow Noise Floor (dB)',
      observed: `${worstShadowNoiseDb} dB`,
      expected: `<= ${thresholds.minShadowSnrDb} dB`,
      passed: worstShadowNoiseDb <= thresholds.minShadowSnrDb,
    },
    {
      key: 'maxAwbDeltaE',
      label: 'AWB Neutral Delta-E',
      observed: `${avgAwbDeltaE}`,
      expected: `<= ${thresholds.maxAwbDeltaE}`,
      passed: avgAwbDeltaE <= thresholds.maxAwbDeltaE,
    },
    {
      key: 'minBoxStabilityPct',
      label: 'Perception ROI Box Stability (%)',
      observed: `${avgBoxStabilityPct}%`,
      expected: `>= ${thresholds.minBoxStabilityPct}%`,
      passed: avgBoxStabilityPct >= thresholds.minBoxStabilityPct,
    },
  ];

  const lastTelemetry = frames[frames.length - 1]!;
  return {
    scenarioId,
    title,
    passed: assertions.every((a) => a.passed),
    executedFrames,
    droppedFrames,
    dropRatePct,
    lockLossFrames,
    totalCrcErrors,
    totalEccCorrected,
    maxLatencyMs,
    p95LatencyMs,
    avgEdgeMtf50,
    avgHumanClipPct,
    avgMachineClipPct,
    worstShadowNoiseDb,
    avgBoxStabilityPct,
    avgAwbDeltaE,
    assertions,
    lastTelemetry,
    timestampIso: new Date().toISOString(),
  };
}
