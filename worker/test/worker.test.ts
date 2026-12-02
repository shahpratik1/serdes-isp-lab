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
        serdesPairId: 'GMSL2_96717_96724',
      }),
    });
    expect(swapRes.status).toBe(200);
    const swap = (await swapRes.json()) as SwapResponsePayload;
    expect(swap.baselineReport.scenario_id).toBe('scenario_4_fpdlink_vc_bringup');
    const sensorNode = swap.swappedConfigs.serdes.sensor;
    const sensorPart = typeof sensorNode === 'string' ? sensorNode : sensorNode?.part;
    expect(sensorPart).toBe('Sony IMX728');
    expect(swap.variantMatrix.cells.length).toBeGreaterThan(0);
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
  });
});
