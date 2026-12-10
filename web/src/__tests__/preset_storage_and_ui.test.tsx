import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EdgePresetRepository,
  parseStoredPresetRecord,
  sanitizeRecordId,
  type KvNamespaceLike,
} from '../../../shared/presets';
import { createDefaultWorkbenchConfig } from '../../../shared/workbench';
import { getLocalHardwareCatalog, runOfflineAnalyze, runOfflineSwap } from '../api/localDiagnostics';
import { isAllowedQueryApiUrl, resolveInitialWorkerUrl } from '../api/workerClient';
import {
  deletePresetWithFallback,
  getSharedPresetWithFallback,
  listBenchmarksWithFallback,
  listPresetsWithFallback,
  saveBenchmarkWithFallback,
  savePresetWithFallback,
} from '../api/presetStorageClient';
import { HardwareSwapperView } from '../components/HardwareSwapperView';
import { PlatformMappingView } from '../components/PlatformMappingView';

function createMemoryKv(): KvNamespaceLike {
  const store = new Map<string, string>();
  return {
    async get(key) {
      const val = store.get(key);
      return val ? (JSON.parse(val) as unknown) : null;
    },
    async put(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix = '' } = {}) {
      const keys = Array.from(store.keys())
        .filter((k) => k.startsWith(prefix))
        .map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
}

describe('Cloudflare KV / Isolate Repository, Offline Fallback & Component Integration', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('persists, lists, and deletes presets cleanly via Cloudflare KV and isolate fallback', async () => {
    const repo = new EdgePresetRepository();
    const kv = createMemoryKv();
    const cfg = createDefaultWorkbenchConfig();

    expect(sanitizeRecordId('My Cool!! Preset #1')).toBe('my-cool-preset-1');

    const saved = await repo.savePreset(
      { name: 'Orin Highway Baseline', author: 'Test', config: cfg },
      kv
    );
    expect(saved?.storageMode).toBe('kv');
    const listed = await repo.listPresets(kv);
    expect(listed.presets).toHaveLength(1);
    expect(listed.presets[0]?.id).toBe('orin-highway-baseline');

    const deleted = await repo.deletePreset('orin-highway-baseline', kv);
    expect(deleted.deleted).toBe(true);
    expect((await repo.listPresets(kv)).presets).toHaveLength(0);

    // Ephemeral fallback when KV is omitted
    const eph = await repo.savePreset({ name: 'Local Edge', config: cfg });
    expect(eph?.storageMode).toBe('ephemeral-isolate');
  });

  it('falls back gracefully to localStorage when Edge Worker is offline or errors', async () => {
    const cfg = createDefaultWorkbenchConfig();

    // Simulate unreachable worker
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network offline')));

    const saved = await savePresetWithFallback('https://example.workers.dev', {
      name: 'Offline Tunnel Tune',
      author: 'QA',
      config: cfg,
    });
    expect(saved.storageMode).toBe('local-storage');
    expect(saved.syncNotice).toContain('Network offline');

    const listed = await listPresetsWithFallback('https://example.workers.dev');
    expect(listed.items.some((p) => p.name === 'Offline Tunnel Tune')).toBe(true);

    const bench = await saveBenchmarkWithFallback('https://example.workers.dev', {
      presetName: 'Offline Bench',
      scenarioId: 'tunnel-exit-hdr-glare',
      passed: true,
      dropRatePct: 0,
      p95LatencyMs: 12.1,
      boxStabilityPct: 96,
      edgeMtf50: 0.31,
      report: {
        scenarioId: 'tunnel-exit-hdr-glare',
        title: 'Tunnel Exit HDR',
        passed: true,
        executedFrames: 8,
        droppedFrames: 0,
        dropRatePct: 0,
        lockLossFrames: 0,
        totalCrcErrors: 0,
        totalEccCorrected: 0,
        maxLatencyMs: 12.5,
        p95LatencyMs: 12.1,
        avgEdgeMtf50: 0.31,
        avgHumanClipPct: 1.2,
        avgMachineClipPct: 0.3,
        worstShadowNoiseDb: -41,
        avgBoxStabilityPct: 96,
        avgAwbDeltaE: 1.8,
        assertions: [],
        lastTelemetry: {} as never,
        timestampIso: new Date().toISOString(),
      },
    });
    expect(bench.storageMode).toBe('local-storage');
    expect((await listBenchmarksWithFallback('')).items).toHaveLength(1);

    await deletePresetWithFallback('', saved.preset.id);
    expect((await listPresetsWithFallback('')).items).toHaveLength(0);
  });

  it('syncs presets and benchmarks with online Cloudflare Edge Worker when available', async () => {
    const cfg = createDefaultWorkbenchConfig();
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/presets') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        return { ok: true, status: 201, json: async () => ({ storageMode: 'kv', preset: body }) };
      }
      if (url.endsWith('/api/presets') && init?.method === 'GET') {
        return { ok: true, status: 200, json: async () => ({ storageMode: 'kv', presets: [] }) };
      }
      if (url.includes('/api/presets/') && init?.method === 'DELETE') {
        return { ok: true, status: 200, json: async () => ({ storageMode: 'kv', deleted: true }) };
      }
      if (url.endsWith('/api/benchmarks') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        return { ok: true, status: 201, json: async () => ({ storageMode: 'kv', benchmark: body }) };
      }
      return { ok: true, status: 200, json: async () => ({ storageMode: 'kv', benchmarks: [] }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const saved = await savePresetWithFallback('https://serdes.workers.dev', {
      name: 'Cloud KV Tune',
      author: 'Principal',
      config: cfg,
    });
    expect(saved.storageMode).toBe('kv');
    expect((await listPresetsWithFallback('https://serdes.workers.dev')).storageMode).toBe('kv');
    expect((await deletePresetWithFallback('https://serdes.workers.dev', saved.preset.id)).storageMode).toBe('kv');

    const bench = await saveBenchmarkWithFallback('https://serdes.workers.dev', {
      presetName: 'Cloud Bench',
      scenarioId: 'camera-sync-jitter',
      passed: false,
      dropRatePct: 1.5,
      p95LatencyMs: 28.1,
      boxStabilityPct: 72.0,
      edgeMtf50: 0.25,
      report: {
        scenarioId: 'camera-sync-jitter',
        title: 'Jitter Bench',
        passed: false,
        executedFrames: 16,
        droppedFrames: 1,
        dropRatePct: 1.5,
        lockLossFrames: 0,
        totalCrcErrors: 0,
        totalEccCorrected: 0,
        maxLatencyMs: 29.0,
        p95LatencyMs: 28.1,
        avgEdgeMtf50: 0.25,
        avgHumanClipPct: 1.4,
        avgMachineClipPct: 0.5,
        worstShadowNoiseDb: -40,
        avgBoxStabilityPct: 72,
        avgAwbDeltaE: 2.1,
        assertions: [],
        lastTelemetry: {} as never,
        timestampIso: new Date().toISOString(),
      },
    });
    expect(bench.storageMode).toBe('kv');
    expect((await listBenchmarksWithFallback('https://serdes.workers.dev')).storageMode).toBe('kv');
  });

  it('runs offline SerDes/Trace/IQ analysis and hardware swap accurately', () => {
    const catalog = getLocalHardwareCatalog();
    expect(Object.keys(catalog.imagers).length).toBeGreaterThanOrEqual(5);

    const serdes = {
      scenario_id: 'offline_test',
      link_protocol: 'GMSL2',
      sensor: { part: 'Sony IMX728', width: 3840, height: 2160, fps: 30, bpp: 12 },
      serializer: { part: 'MAX96717', protocol: 'GMSL2', serdes_link_rate_mbps: 6000 },
      deserializer: { part: 'MAX96724', protocol: 'GMSL2' },
      soc_receiver: { part: 'NVIDIA Jetson Orin CSI-2', interface: 'NVCSI-A' },
      csi2: {
        phy_type: 'D-PHY' as const,
        tx_lanes: 4,
        rx_lanes: 4,
        tx_lane_rate_mbps: 1500,
        rx_lane_rate_mbps: 1500,
        virtual_channels: [{ sensor_id: 'cam0', tx_vc_id: 0, rx_vc_id: 0, port_id: 'port0', datatype: 'RAW12' }],
        embedded_metadata: {
          embedded_lines_top: { expected: 2, configured: 2 },
          embedded_lines_bottom: { expected: 0, configured: 0 },
          metadata_offset_bytes: { expected: 128, configured: 128 },
        },
      },
      link_margin_db: 7.5,
      temperature_c: 45,
      aeq_locked: true,
      aeq_oscillation: false,
      aeq_retrain_count: 0,
      i2c: {
        reset_to_i2c_ms: 8,
        min_boot_delay_ms: 5,
        i2c_freq_khz: 400,
        max_i2c_freq_khz: 400,
        init_sequence: [],
        register_readbacks: [],
      },
      power_rails: [],
    };
    const trace = {
      scenario_id: 'offline_test',
      target_fps: 30,
      v4l2: { allocator: 'vb2-dma-contig', dmabuf_ring_size: 8 },
      frames: [
        { frame_id: 1, ts_ms: 33.3, vsync_jitter_ms: 0.3, latency_ms: 10, dmabuf_free_count: 6, dropped: false, drop_reason: null, irq_delay_ms: 0.4, sched_latency_ms: 0.5 },
        { frame_id: 2, ts_ms: 66.6, vsync_jitter_ms: 0.3, latency_ms: 10, dmabuf_free_count: 6, dropped: false, drop_reason: null, irq_delay_ms: 0.4, sched_latency_ms: 0.5 },
      ],
      events: [],
      pcap_csi_summary: { csi_crc_errors: 0, csi_ecc_errors: 0 },
    };
    const metricsProfile = {
      highlight_clipping_pct: 0.8,
      shadow_noise_floor_db: -42,
      awb_delta_e: 1.5,
      edge_mtf50: 0.38,
    };
    const isp = {
      scenario_id: 'offline_test',
      baseline: { version: 'v1', params: { tone_mapping_knee: 0.65 }, metrics: metricsProfile },
      candidate: { version: 'v1', params: { tone_mapping_knee: 0.65 }, metrics: metricsProfile },
    };

    const res = runOfflineAnalyze(serdes, trace, isp);
    expect(res.report.overall_status).toBe('PASS');

    const swapped = runOfflineSwap('offline_test', serdes, trace, isp, {
      imagerId: 'AR0823AT',
      serdesPairId: 'DS90UB953_FPD3',
    });
    expect(swapped.swappedConfigs.serdes.link_protocol).toBe('FPD-Link III');
  });

  it('renders PlatformMappingView & HardwareSwapperView cleanly with valid catalog defaults', () => {
    const cfg = createDefaultWorkbenchConfig();
    render(<PlatformMappingView config={cfg} liveTelemetry={null} />);
    expect(screen.getByText(/AUTOSAR Adaptive · Android Automotive · QNX Neutrino/i)).toBeTruthy();

    const catalog = getLocalHardwareCatalog();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          baselineReport: { overall_status: 'PASS', triage_synthesis: { root_cause_title: 'OK', root_cause_summary: 'OK' } },
          swappedReport: { overall_status: 'PASS', serdes_report: { metrics: { protocol: 'GMSL2', bandwidth_utilization_pct: 59.7 } }, triage_synthesis: { root_cause_title: 'OK', root_cause_summary: 'OK' } },
          swappedAttribution: { link: { status: 'PASS' } },
          swappedPlainEnglish: { headline: 'Nominal', statusLabel: 'PASS', whereItFailed: 'None', whatHappened: 'Nominal' },
          variantMatrix: { imagers: [], serdes_pairs: [], cells: [] },
          edgeColo: 'LOCAL',
          serverTimingMs: 1,
        }),
      })
    );
    render(
      <HardwareSwapperView
        workerUrl=""
        scenarios={[]}
        catalog={catalog}
        initialScenarioId="scenario_1_gmsl_crc_drop"
        onInspectScenario={() => {}}
      />
    );
    expect(screen.getByText(/Same-Scenario Hardware Swapper/i)).toBeTruthy();
  });

  it('preserves historical updatedAt timestamps, handles Storage QuotaExceededError, and restricts ?api= query URLs', async () => {
    const cfg = createDefaultWorkbenchConfig();
    const historicalIso = '2025-11-15T10:30:00.000Z';
    const parsed = parseStoredPresetRecord({
      id: 'historical-tune',
      name: 'Historical Tune',
      author: 'Principal',
      createdAt: '2025-11-14T09:00:00.000Z',
      updatedAt: historicalIso,
      config: cfg,
    });
    expect(parsed?.updatedAt).toBe(historicalIso);

    expect(isAllowedQueryApiUrl('https://serdes-preset-worker.example.workers.dev')).toBe(true);
    expect(isAllowedQueryApiUrl('http://localhost:8787')).toBe(true);
    expect(isAllowedQueryApiUrl('https://attacker.example.com')).toBe(false);
    expect(isAllowedQueryApiUrl('https://user:pass@serdes.workers.dev')).toBe(false);

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    const res = await savePresetWithFallback('', {
      name: 'Quota Overflow Test',
      author: 'QA',
      config: cfg,
    });
    expect(res.storageMode).toBe('local-storage');
    expect(res.syncNotice).toMatch(/quota exceeded/i);
  });

  it('defaults to empty Worker URL when VITE_CF_WORKER_URL is unset and supports shareable preset fallback', async () => {
    expect(resolveInitialWorkerUrl()).toBe('');

    const cfg = createDefaultWorkbenchConfig();
    await savePresetWithFallback('', {
      id: 'offline-shared-preset',
      name: 'Offline Shared Preset',
      author: 'PE',
      config: cfg,
    });
    const offlineLookup = await getSharedPresetWithFallback('', 'offline-shared-preset');
    expect(offlineLookup.storageMode).toBe('local-storage');
    expect(offlineLookup.preset?.name).toBe('Offline Shared Preset');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          storageMode: 'kv',
          preset: {
            id: 'edge-shared',
            name: 'Edge Shared',
            author: 'Cloud',
            notes: '',
            createdAt: '2026-12-09T00:00:00.000Z',
            updatedAt: '2026-12-09T00:00:00.000Z',
            config: cfg,
          },
        }),
      })
    );
    const onlineLookup = await getSharedPresetWithFallback('https://serdes.workers.dev', 'edge-shared');
    expect(onlineLookup.storageMode).toBe('kv');
    expect(onlineLookup.preset?.name).toBe('Edge Shared');
  });
});
