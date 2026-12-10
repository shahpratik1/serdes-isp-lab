import { describe, expect, it } from 'vitest';
import { exports } from 'cloudflare:workers';
import type {
  AiSummaryResponsePayload,
  AnalyzeResponsePayload,
  HardwareCatalogPayload,
  MatrixApiResponsePayload,
  ScenarioBundle,
  ScenarioCatalogSummary,
  SwapResponsePayload,
  WorkerHealthResponse,
} from '../../shared/diagnostics';

describe('serdes-isp-api Worker endpoints', () => {
  it('returns health status and 7 scenarios metadata', async () => {
    const healthRes = await exports.default.fetch('http://localhost/api/health');
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as WorkerHealthResponse;
    expect(health.ok).toBe(true);
    expect(health.service).toBe('serdes-isp-api');
    expect(health.scenarioCount).toBe(7);

    const scenRes = await exports.default.fetch('http://localhost/api/scenarios');
    expect(scenRes.status).toBe(200);
    const scenBody = (await scenRes.json()) as { scenarios: ScenarioCatalogSummary[] };
    expect(scenBody.scenarios).toHaveLength(7);
    expect(scenBody.scenarios.some((s) => s.id === 'scenario_6_orin_multicam_healthy')).toBe(true);
  });

  it('serves hardware catalog and full scenario bundles', async () => {
    const catRes = await exports.default.fetch('http://localhost/api/catalog');
    expect(catRes.status).toBe(200);
    const catalog = (await catRes.json()) as HardwareCatalogPayload;
    expect(Object.keys(catalog.imagers).length).toBeGreaterThanOrEqual(4);
    expect(Object.keys(catalog.serdesPairs).length).toBeGreaterThanOrEqual(4);

    const bundleRes = await exports.default.fetch(
      'http://localhost/api/scenarios/scenario_4_fpdlink_vc_bringup'
    );
    expect(bundleRes.status).toBe(200);
    const bundle = (await bundleRes.json()) as ScenarioBundle;
    expect(bundle.id).toBe('scenario_4_fpdlink_vc_bringup');
    expect(bundle.telemetrySvg).toContain('<svg');
  });

  it('analyzes scenarios via POST /api/analyze and returns plainEnglish + attribution', async () => {
    const res = await exports.default.fetch('http://localhost/api/analyze', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://shahpratik1.github.io',
      },
      body: JSON.stringify({
        scenarioId: 'scenario_1_gmsl_crc_drop',
        includeVariantMatrix: true,
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://shahpratik1.github.io');
    const data = (await res.json()) as AnalyzeResponsePayload;
    expect(data.report.overall_status).toBe('FAIL');
    expect(data.report.primary_domain).toBe('serdes');
    expect(data.plainEnglish.whereItFailed.length).toBeGreaterThan(0);
    expect(data.variantMatrix?.cells.length).toBeGreaterThan(0);
    expect(data.escalationMarkdown).toContain('Supplier Escalation Brief');
  });

  it('streams progressive SSE diagnostic stages on POST /api/analyze/stream', async () => {
    const res = await exports.default.fetch('http://localhost/api/analyze/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenarioId: 'scenario_3_hdr_awb_regression' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/event-stream');

    const text = await res.text();
    expect(text).toContain('event: init');
    expect(text).toContain('event: serdes');
    expect(text).toContain('event: trace');
    expect(text).toContain('event: iq');
    expect(text).toContain('event: complete');
    expect(text).toContain('"primary_domain":"isp_iq"');
  });

  it('computes full batch matrix on GET /api/matrix and hardware swap on POST /api/swap', async () => {
    const matrixRes = await exports.default.fetch('http://localhost/api/matrix');
    expect(matrixRes.status).toBe(200);
    const matrix = (await matrixRes.json()) as MatrixApiResponsePayload;
    expect(matrix.total_scenarios).toBe(7);
    expect(matrix.passed).toBe(1);
    expect(matrix.warned).toBe(1);
    expect(matrix.failed).toBe(5);
    expect(matrix.by_component.length).toBeGreaterThan(0);

    const swapRes = await exports.default.fetch('http://localhost/api/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenarioId: 'scenario_4_fpdlink_vc_bringup',
        imagerId: 'IMX728',
        serdesPairId: 'MAX96717_GMSL2',
      }),
    });
    expect(swapRes.status).toBe(200);
    const swap = (await swapRes.json()) as SwapResponsePayload;
    expect(swap.baselineReport.scenario_id).toBe('scenario_4_fpdlink_vc_bringup');
    const sensorNode = swap.swappedConfigs.serdes.sensor;
    const sensorPart = typeof sensorNode === 'string' ? sensorNode : sensorNode?.part;
    expect(sensorPart).toBe('Sony IMX728');
    expect(swap.swappedConfigs.serdes.link_protocol).toBe('GMSL2');
    expect(swap.variantMatrix.cells.length).toBeGreaterThan(0);
  });

  it('saves, lists, validates, and deletes custom presets and benchmark runs', async () => {
    const createRes = await exports.default.fetch('http://localhost/api/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Tunnel-Exit Tuned LTM',
        author: 'Principal Eng',
        osTarget: 'autosar_adaptive',
        config: {
          seed: 42,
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
            burstErrorRate: 0,
            packetDropProb: 0,
            lockLossProb: 0,
            timingJitterMs: 0.3,
            dmaQueueDepth: 8,
            holdLastOnDrop: true,
            eccCapable: true,
          },
          isp: {
            blcOffset: 0.015,
            lscStrength: 0.4,
            awbRGain: 1.15,
            awbGGain: 1.0,
            awbBGain: 1.1,
            demosaicMode: 'edge-aware',
            ccmSaturation: 1.1,
            ccmWarmth: 0,
            denoiseSpatial: 0.25,
            denoiseTemporal: 0.2,
            sharpenStrength: 0.6,
            ltmStrength: 0.72,
            highlightKnee: 0.75,
            humanGamma: 2.2,
            machineHdrPreserve: 0.9,
            machineGamma: 1.12,
            machineEdgeBoost: 0.4,
          },
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      storageMode: string;
      preset: { id: string; name: string };
    };
    expect(created.preset.id).toBe('tunnel-exit-tuned-ltm');
    expect(['kv', 'ephemeral-isolate']).toContain(created.storageMode);

    const listRes = await exports.default.fetch('http://localhost/api/presets');
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { presets: Array<{ id: string }> };
    expect(listed.presets.some((p) => p.id === 'tunnel-exit-tuned-ltm')).toBe(true);

    const shareGet = await exports.default.fetch('http://localhost/api/presets/tunnel-exit-tuned-ltm');
    expect(shareGet.status).toBe(200);
    expect(shareGet.headers.get('Cross-Origin-Resource-Policy')).toBe('cross-origin');
    const sharedBody = (await shareGet.json()) as { preset: { id: string } };
    expect(sharedBody.preset.id).toBe('tunnel-exit-tuned-ltm');

    const delRes = await exports.default.fetch(
      'http://localhost/api/presets/tunnel-exit-tuned-ltm',
      { method: 'DELETE' }
    );
    expect(delRes.status).toBe(200);

    const shareAfterDelete = await exports.default.fetch('http://localhost/api/presets/tunnel-exit-tuned-ltm');
    expect(shareAfterDelete.status).toBe(404);

    const badPreset = await exports.default.fetch('http://localhost/api/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Broken Preset' }),
    });
    expect(badPreset.status).toBe(400);

    const benchRes = await exports.default.fetch('http://localhost/api/benchmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetName: 'Night Rain Benchmark',
        report: {
          scenarioId: 'night-rain-high-gain',
          title: 'Night Rain',
          passed: true,
          executedFrames: 16,
          droppedFrames: 0,
          dropRatePct: 0,
          lockLossFrames: 0,
          totalCrcErrors: 0,
          totalEccCorrected: 1,
          maxLatencyMs: 14.2,
          p95LatencyMs: 13.8,
          avgEdgeMtf50: 0.28,
          avgHumanClipPct: 1.1,
          avgMachineClipPct: 0.3,
          worstShadowNoiseDb: -40.2,
          avgBoxStabilityPct: 95.2,
          avgAwbDeltaE: 1.8,
          assertions: [],
          lastTelemetry: {},
          timestampIso: new Date().toISOString(),
        },
      }),
    });
    expect(benchRes.status).toBe(201);
    const benchListRes = await exports.default.fetch('http://localhost/api/benchmarks');
    expect(benchListRes.status).toBe(200);
    const benchList = (await benchListRes.json()) as { benchmarks: Array<{ scenarioId: string }> };
    expect(benchList.benchmarks.some((b) => b.scenarioId === 'night-rain-high-gain')).toBe(true);
  });

  it('falls back cleanly on POST /api/ai-summary and rejects malformed payloads with 400', async () => {
    const aiRes = await exports.default.fetch('http://localhost/api/ai-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenarioId: 'scenario_2_v4l2_dma_starvation', useWorkersAi: false }),
    });
    expect(aiRes.status).toBe(200);
    const ai = (await aiRes.json()) as AiSummaryResponsePayload;
    expect(ai.provider).toBe('deterministic-fallback');
    expect(ai.executiveSummary.length).toBeGreaterThan(20);

    const badJson = await exports.default.fetch('http://localhost/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badJson.status).toBe(400);

    const blockedCors = await exports.default.fetch('http://localhost/api/health', {
      headers: { Origin: 'https://evil-untrusted.example.com' },
    });
    expect(blockedCors.status).toBe(403);

    const blockedPreflight = await exports.default.fetch('http://localhost/api/analyze', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil-untrusted.example.com' },
    });
    expect(blockedPreflight.status).toBe(403);

    const protoLookup = await exports.default.fetch('http://localhost/api/scenarios/constructor');
    expect(protoLookup.status).toBe(404);

    const ssrfBlocked = await exports.default.fetch('http://localhost/api/ai-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scenarioId: 'scenario_1_gmsl_crc_drop',
        useWorkersAi: false,
        byokEndpoint: 'http://127.0.0.1:8787/internal',
        byokApiKey: 'test-key-ignored',
      }),
    });
    expect(ssrfBlocked.status).toBe(200);
    const ssrfJson = (await ssrfBlocked.json()) as AiSummaryResponsePayload;
    expect(ssrfJson.provider).toBe('deterministic-fallback');
  });
});
