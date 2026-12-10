import type {
  BenchmarkRunRecord,
  ImagerControlConfig,
  IspControlConfig,
  SavedPresetRecord,
  ScenarioAssertionThresholds,
  ScenarioRunResult,
  SerdesFaultConfig,
  WorkbenchPipelineConfig,
} from './workbench.ts';

export interface KvListResult {
  keys: Array<{ name: string; metadata?: unknown }>;
  list_complete?: boolean;
  cursor?: string;
}

export interface KvNamespaceLike {
  get(key: string, type: 'json'): Promise<unknown | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number; metadata?: Record<string, unknown> }
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<KvListResult>;
}

const MAX_ISOLATE_ITEMS = 64;
const MAX_KV_LIST_ITEMS = 40;
const MAX_PRESET_ID_LEN = 64;
const PRESET_PREFIX = 'preset:';
const BENCHMARK_PREFIX = 'bench:';

export function sanitizeRecordId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_PRESET_ID_LEN);
  if (cleaned) return cleaned;
  return fallbackPrefix ? `${fallbackPrefix}-${Date.now().toString(36)}` : '';
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function clampFinite(val: unknown, min: number, max: number): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return Math.max(min, Math.min(max, val));
}

export function sanitizePipelineConfig(cfg: unknown): WorkbenchPipelineConfig | null {
  if (!isPlainObject(cfg)) return null;
  const seed = clampFinite(cfg.seed, 0, 0xffffffff);
  if (seed === null) return null;

  if (!isPlainObject(cfg.imager) || !isPlainObject(cfg.serdes) || !isPlainObject(cfg.isp)) {
    return null;
  }

  const rawIm = cfg.imager;
  const rawSd = cfg.serdes;
  const rawIsp = cfg.isp;

  if (typeof rawIm.imagerId !== 'string' || typeof rawSd.serdesPairId !== 'string') {
    return null;
  }

  const sceneId =
    rawIm.sceneId === 'tunnel-exit-hdr' ||
    rawIm.sceneId === 'night-rain' ||
    rawIm.sceneId === 'urban-crosswalk' ||
    rawIm.sceneId === 'highway-glare'
      ? rawIm.sceneId
      : null;
  if (!sceneId) return null;

  const rawBitDepth =
    rawIm.rawBitDepth === 10 ||
    rawIm.rawBitDepth === 12 ||
    rawIm.rawBitDepth === 14 ||
    rawIm.rawBitDepth === 16
      ? rawIm.rawBitDepth
      : 12;

  const hdrMode =
    rawIm.hdrMode === 'Linear' ||
    rawIm.hdrMode === 'Staggered-2Exp' ||
    rawIm.hdrMode === 'Dual-Gain-LOFIC' ||
    rawIm.hdrMode === '3-Exp-DOL'
      ? rawIm.hdrMode
      : 'Dual-Gain-LOFIC';

  const bayerPattern =
    rawIm.bayerPattern === 'RGGB' ||
    rawIm.bayerPattern === 'RCCB' ||
    rawIm.bayerPattern === 'RCCC'
      ? rawIm.bayerPattern
      : 'RGGB';

  const sensorWidth = clampFinite(rawIm.sensorWidth, 64, 8192);
  const sensorHeight = clampFinite(rawIm.sensorHeight, 64, 4320);
  const capacityMbps = clampFinite(rawSd.capacityMbps, 100, 32000);
  const awbRGain = clampFinite(rawIsp.awbRGain, 0.2, 4.0);
  const humanGamma = clampFinite(rawIsp.humanGamma, 0.8, 3.5);
  if (
    sensorWidth === null ||
    sensorHeight === null ||
    capacityMbps === null ||
    awbRGain === null ||
    humanGamma === null
  ) {
    return null;
  }

  const imager: ImagerControlConfig = {
    imagerId: rawIm.imagerId.slice(0, 48),
    sceneId,
    sensorWidth: Math.round(sensorWidth),
    sensorHeight: Math.round(sensorHeight),
    targetFps: Math.round(clampFinite(rawIm.targetFps, 1, 120) ?? 30),
    bayerPattern,
    rawBitDepth,
    hdrMode,
    dynamicRangeDb: clampFinite(rawIm.dynamicRangeDb, 60, 150) ?? 120,
    exposureMs: clampFinite(rawIm.exposureMs, 0.1, 100) ?? 11.2,
    analogGainDb: clampFinite(rawIm.analogGainDb, 0, 48) ?? 6,
    readNoiseE: clampFinite(rawIm.readNoiseE, 0.1, 30) ?? 2.1,
    shotNoiseFactor: clampFinite(rawIm.shotNoiseFactor, 0, 5) ?? 1.0,
  };

  const serdes: SerdesFaultConfig = {
    serdesPairId: rawSd.serdesPairId.slice(0, 48),
    socId: typeof rawSd.socId === 'string' ? rawSd.socId.slice(0, 48) : 'ORIN_NVCSI',
    protocol: typeof rawSd.protocol === 'string' ? rawSd.protocol.slice(0, 32) : 'GMSL2',
    csiLanes: Math.round(clampFinite(rawSd.csiLanes, 1, 16) ?? 4),
    csiLaneRateMbps: clampFinite(rawSd.csiLaneRateMbps, 100, 10000) ?? 1500,
    virtualChannel: Math.round(clampFinite(rawSd.virtualChannel, 0, 15) ?? 0),
    capacityMbps,
    berExponent: clampFinite(rawSd.berExponent, -10, -1.5) ?? -8,
    burstErrorRate: clampFinite(rawSd.burstErrorRate, 0, 1) ?? 0,
    packetDropProb: clampFinite(rawSd.packetDropProb, 0, 1) ?? 0,
    lockLossProb: clampFinite(rawSd.lockLossProb, 0, 0.95) ?? 0,
    timingJitterMs: clampFinite(rawSd.timingJitterMs, 0, 30) ?? 0.35,
    dmaQueueDepth: Math.round(clampFinite(rawSd.dmaQueueDepth, 2, 32) ?? 8),
    holdLastOnDrop: Boolean(rawSd.holdLastOnDrop ?? true),
    eccCapable: Boolean(rawSd.eccCapable ?? true),
  };

  const isp: IspControlConfig = {
    blcOffset: clampFinite(rawIsp.blcOffset, 0, 0.25) ?? 0.015,
    lscStrength: clampFinite(rawIsp.lscStrength, 0, 2.0) ?? 0.42,
    awbRGain,
    awbGGain: clampFinite(rawIsp.awbGGain, 0.2, 4.0) ?? 1.0,
    awbBGain: clampFinite(rawIsp.awbBGain, 0.2, 4.0) ?? 1.04,
    demosaicMode: rawIsp.demosaicMode === 'bilinear' ? 'bilinear' : 'edge-aware',
    ccmSaturation: clampFinite(rawIsp.ccmSaturation, 0, 2.5) ?? 1.12,
    ccmWarmth: clampFinite(rawIsp.ccmWarmth, -1, 1) ?? 0,
    denoiseSpatial: clampFinite(rawIsp.denoiseSpatial, 0, 1) ?? 0.25,
    denoiseTemporal: clampFinite(rawIsp.denoiseTemporal, 0, 0.95) ?? 0.2,
    sharpenStrength: clampFinite(rawIsp.sharpenStrength, 0, 3) ?? 0.65,
    ltmStrength: clampFinite(rawIsp.ltmStrength, 0, 1) ?? 0.62,
    highlightKnee: clampFinite(rawIsp.highlightKnee, 0.2, 1.5) ?? 0.72,
    humanGamma,
    machineHdrPreserve: clampFinite(rawIsp.machineHdrPreserve, 0, 1) ?? 0.88,
    machineGamma: clampFinite(rawIsp.machineGamma, 0.6, 2.2) ?? 1.12,
    machineEdgeBoost: clampFinite(rawIsp.machineEdgeBoost, 0, 2) ?? 0.45,
  };

  return { seed: seed >>> 0, imager, serdes, isp };
}

export function isValidPipelineConfig(cfg: unknown): cfg is WorkbenchPipelineConfig {
  return sanitizePipelineConfig(cfg) !== null;
}

function parseIsoTimestamp(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 40);
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return fallback;
  return trimmed;
}

function parsePresetInternal(payload: unknown, preserveUpdatedAt: boolean): SavedPresetRecord | null {
  if (!isPlainObject(payload)) return null;
  const cleanConfig = sanitizePipelineConfig(payload.config);
  if (!cleanConfig) return null;

  const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : '';
  if (!name) return null;

  const now = new Date().toISOString();
  const id = sanitizeRecordId(
    typeof payload.id === 'string' && payload.id.trim() ? payload.id : name,
    'preset'
  );
  const author =
    typeof payload.author === 'string' && payload.author.trim()
      ? payload.author.trim().slice(0, 60)
      : 'Principal Engineer';
  const notes = typeof payload.notes === 'string' ? payload.notes.trim().slice(0, 500) : undefined;
  const osTarget =
    payload.osTarget === 'linux_v4l2' ||
    payload.osTarget === 'autosar_adaptive' ||
    payload.osTarget === 'android_automotive' ||
    payload.osTarget === 'qnx_neutrino'
      ? payload.osTarget
      : 'autosar_adaptive';

  const createdAt = parseIsoTimestamp(payload.createdAt, now);
  const updatedAt = preserveUpdatedAt ? parseIsoTimestamp(payload.updatedAt, createdAt) : now;

  return {
    id,
    name,
    author,
    notes,
    createdAt,
    updatedAt,
    config: cleanConfig,
    osTarget,
  };
}

export function parseSavedPresetInput(payload: unknown): SavedPresetRecord | null {
  return parsePresetInternal(payload, false);
}

export function parseStoredPresetRecord(payload: unknown): SavedPresetRecord | null {
  return parsePresetInternal(payload, true);
}

export function parseBenchmarkInput(payload: unknown): BenchmarkRunRecord | null {
  if (!isPlainObject(payload) || !isPlainObject(payload.report)) return null;
  const r = payload.report;
  const scenarioId = typeof r.scenarioId === 'string' ? r.scenarioId.trim().slice(0, 64) : '';
  if (
    !scenarioId ||
    typeof r.passed !== 'boolean' ||
    typeof r.dropRatePct !== 'number' ||
    !Number.isFinite(r.dropRatePct) ||
    typeof r.p95LatencyMs !== 'number' ||
    !Number.isFinite(r.p95LatencyMs)
  ) {
    return null;
  }

  const title =
    typeof r.title === 'string' && r.title.trim() ? r.title.trim().slice(0, 120) : scenarioId;
  const presetName =
    typeof payload.presetName === 'string' && payload.presetName.trim()
      ? payload.presetName.trim().slice(0, 80)
      : title;
  const now = new Date().toISOString();
  const id = sanitizeRecordId(
    typeof payload.id === 'string' && payload.id.trim()
      ? payload.id
      : `${scenarioId}-${Date.now()}`,
    'bench'
  );

  const rawAssertions = Array.isArray(r.assertions) ? r.assertions.slice(0, 20) : [];
  const cleanAssertions = rawAssertions
    .filter((a): a is Record<string, unknown> => isPlainObject(a))
    .map((a) => ({
      key: (typeof a.key === 'string' ? a.key : 'maxFrameDropPct') as keyof ScenarioAssertionThresholds,
      label: typeof a.label === 'string' ? a.label.slice(0, 80) : 'Check',
      observed: typeof a.observed === 'string' ? a.observed.slice(0, 40) : '',
      expected: typeof a.expected === 'string' ? a.expected.slice(0, 40) : '',
      passed: Boolean(a.passed),
    }));

  const reportSummary: ScenarioRunResult = {
    scenarioId,
    title,
    passed: r.passed,
    executedFrames: Math.round(clampFinite(r.executedFrames, 1, 500) ?? 1),
    droppedFrames: Math.round(clampFinite(r.droppedFrames, 0, 500) ?? 0),
    dropRatePct: clampFinite(r.dropRatePct, 0, 100) ?? 0,
    lockLossFrames: Math.round(clampFinite(r.lockLossFrames, 0, 500) ?? 0),
    totalCrcErrors: Math.round(clampFinite(r.totalCrcErrors, 0, 1_000_000) ?? 0),
    totalEccCorrected: Math.round(clampFinite(r.totalEccCorrected, 0, 1_000_000) ?? 0),
    maxLatencyMs: clampFinite(r.maxLatencyMs, 0, 5000) ?? 0,
    p95LatencyMs: clampFinite(r.p95LatencyMs, 0, 5000) ?? 0,
    avgEdgeMtf50: clampFinite(r.avgEdgeMtf50, 0, 2) ?? 0,
    avgHumanClipPct: clampFinite(r.avgHumanClipPct, 0, 100) ?? 0,
    avgMachineClipPct: clampFinite(r.avgMachineClipPct, 0, 100) ?? 0,
    worstShadowNoiseDb: clampFinite(r.worstShadowNoiseDb, -80, 0) ?? -40,
    avgBoxStabilityPct: clampFinite(r.avgBoxStabilityPct, 0, 100) ?? 0,
    avgAwbDeltaE: clampFinite(r.avgAwbDeltaE, 0, 50) ?? 0,
    assertions: cleanAssertions,
    lastTelemetry: {} as ScenarioRunResult['lastTelemetry'],
    timestampIso: parseIsoTimestamp(r.timestampIso, now),
  };

  return {
    id,
    presetName,
    scenarioId,
    passed: r.passed,
    dropRatePct: reportSummary.dropRatePct,
    p95LatencyMs: reportSummary.p95LatencyMs,
    boxStabilityPct: reportSummary.avgBoxStabilityPct,
    edgeMtf50: reportSummary.avgEdgeMtf50,
    createdAt: parseIsoTimestamp(payload.createdAt, now),
    report: reportSummary,
  };
}

function setBoundedMapEntry<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= MAX_ISOLATE_ITEMS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

async function listKvRecords<T>(
  kv: KvNamespaceLike,
  prefix: string,
  parser: (raw: unknown) => T | null
): Promise<T[]> {
  const collected: T[] = [];
  let cursor: string | undefined;

  do {
    const listed = await kv.list({
      prefix,
      limit: Math.min(25, MAX_KV_LIST_ITEMS - collected.length),
      cursor,
    });

    const missingKeys: string[] = [];
    for (const entry of listed.keys) {
      const fromMeta = entry.metadata ? parser(entry.metadata) : null;
      if (fromMeta) {
        collected.push(fromMeta);
      } else {
        missingKeys.push(entry.name);
      }
    }

    if (missingKeys.length > 0) {
      const fetched = await Promise.all(
        missingKeys.slice(0, 20).map((name) => kv.get(name, 'json'))
      );
      for (const raw of fetched) {
        const parsed = parser(raw);
        if (parsed) collected.push(parsed);
      }
    }

    cursor = listed.list_complete === false ? listed.cursor : undefined;
  } while (cursor && collected.length < MAX_KV_LIST_ITEMS);

  return collected;
}

export class EdgePresetRepository {
  private readonly fallbackPresets = new Map<string, SavedPresetRecord>();
  private readonly fallbackBenchmarks = new Map<string, BenchmarkRunRecord>();

  storageMode(kv?: KvNamespaceLike): 'kv' | 'ephemeral-isolate' {
    return kv ? 'kv' : 'ephemeral-isolate';
  }

  async listPresets(kv?: KvNamespaceLike): Promise<{
    storageMode: 'kv' | 'ephemeral-isolate';
    presets: SavedPresetRecord[];
  }> {
    if (!kv) {
      const items = Array.from(this.fallbackPresets.values()).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      );
      return { storageMode: 'ephemeral-isolate', presets: items };
    }

    const presets = (await listKvRecords(kv, PRESET_PREFIX, parseStoredPresetRecord)).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
    return { storageMode: 'kv', presets };
  }

  async getPreset(
    id: string,
    kv?: KvNamespaceLike
  ): Promise<{ storageMode: 'kv' | 'ephemeral-isolate'; preset: SavedPresetRecord | null }> {
    const cleanId = sanitizeRecordId(id, '');
    if (!cleanId) return { storageMode: this.storageMode(kv), preset: null };
    if (!kv) {
      return {
        storageMode: 'ephemeral-isolate',
        preset: this.fallbackPresets.get(cleanId) ?? null,
      };
    }
    const raw = await kv.get(`${PRESET_PREFIX}${cleanId}`, 'json');
    return {
      storageMode: 'kv',
      preset: parseStoredPresetRecord(raw),
    };
  }

  async savePreset(
    payload: unknown,
    kv?: KvNamespaceLike
  ): Promise<{ storageMode: 'kv' | 'ephemeral-isolate'; preset: SavedPresetRecord } | null> {
    const parsed = parseSavedPresetInput(payload);
    if (!parsed) return null;

    if (!kv) {
      setBoundedMapEntry(this.fallbackPresets, parsed.id, parsed);
      return { storageMode: 'ephemeral-isolate', preset: parsed };
    }

    const encoded = JSON.stringify(parsed);
    await kv.put(`${PRESET_PREFIX}${parsed.id}`, encoded, {
      metadata: encoded.length <= 950 ? (parsed as unknown as Record<string, unknown>) : undefined,
    });
    return { storageMode: 'kv', preset: parsed };
  }

  async deletePreset(
    id: string,
    kv?: KvNamespaceLike
  ): Promise<{ storageMode: 'kv' | 'ephemeral-isolate'; deleted: boolean }> {
    const cleanId = sanitizeRecordId(id, '');
    if (!cleanId) return { storageMode: this.storageMode(kv), deleted: false };
    if (!kv) {
      const deleted = this.fallbackPresets.delete(cleanId);
      return { storageMode: 'ephemeral-isolate', deleted };
    }
    await kv.delete(`${PRESET_PREFIX}${cleanId}`);
    return { storageMode: 'kv', deleted: true };
  }

  async listBenchmarks(kv?: KvNamespaceLike): Promise<{
    storageMode: 'kv' | 'ephemeral-isolate';
    benchmarks: BenchmarkRunRecord[];
  }> {
    if (!kv) {
      const items = Array.from(this.fallbackBenchmarks.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      return { storageMode: 'ephemeral-isolate', benchmarks: items };
    }

    const benchmarks = (await listKvRecords(kv, BENCHMARK_PREFIX, parseBenchmarkInput)).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    return { storageMode: 'kv', benchmarks };
  }

  async saveBenchmark(
    payload: unknown,
    kv?: KvNamespaceLike
  ): Promise<{ storageMode: 'kv' | 'ephemeral-isolate'; benchmark: BenchmarkRunRecord } | null> {
    const parsed = parseBenchmarkInput(payload);
    if (!parsed) return null;

    if (!kv) {
      setBoundedMapEntry(this.fallbackBenchmarks, parsed.id, parsed);
      return { storageMode: 'ephemeral-isolate', benchmark: parsed };
    }

    const encoded = JSON.stringify(parsed);
    await kv.put(`${BENCHMARK_PREFIX}${parsed.id}`, encoded, {
      metadata: encoded.length <= 950 ? (parsed as unknown as Record<string, unknown>) : undefined,
    });
    return { storageMode: 'kv', benchmark: parsed };
  }
}
