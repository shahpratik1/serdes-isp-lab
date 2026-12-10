import type {
  AiSummaryRequestPayload,
  AnalyzeRequestPayload,
  AnalyzeResponsePayload,
  ComponentSwapOptions,
  HardwareCatalogPayload,
  IspParamsBundle,
  LinuxTraceLog,
  MatrixApiResponsePayload,
  ScenarioId,
  SerdesConfig,
  StreamEventPayload,
  SwapResponsePayload,
  WorkerHealthResponse,
} from '../../shared/diagnostics';
import type { Env } from '../cloudflare.config';
import {
  PRESET_MAX_BODY_BYTES,
  buildCorsHeaders,
  isOriginAllowed,
  jsonWithCors,
  readBoundedJson,
  safeDecodeUriSegment,
} from '../../shared/http';
import { EdgePresetRepository, type KvNamespaceLike } from '../../shared/presets';
import { getScenarioBundle, SCENARIO_LIST, SCENARIO_SUMMARIES } from './data/fixtures';
import {
  analyzeLinuxTrace,
  attributeReportComponents,
  buildComponentCoverageMatrix,
  buildPlainEnglishDiagnosis,
  buildSwappedConfigs,
  DESERIALIZERS,
  evaluateIspIq,
  evaluateVariantMatrix,
  generateSupplierEscalationMarkdown,
  IMAGERS,
  ISP_PROFILES,
  runAllScenarios,
  runFullAnalysis,
  SERDES_PAIRS,
  SERIALIZERS,
  simulateComponentSwap,
  SOC_RECEIVERS,
  STAGE_LABELS,
  STAGE_ORDER,
  synthesizeTriage,
  validateSerdesConfig,
} from '../../shared/engine/index';
import { generateEdgeAiSummary } from './services/aiSummary';

type WorkerRuntimeEnv = Env & { PRESET_STORE?: KvNamespaceLike };
const presetRepo = new EdgePresetRepository();

const DEFAULT_SCENARIO_ID: ScenarioId = 'scenario_1_gmsl_crc_drop';

function logStructured(
  level: 'info' | 'warn' | 'error',
  message: string,
  meta: Record<string, unknown> = {}
): void {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    message,
    ...meta,
  });
  if (level === 'error') {
    console.error(payload);
  } else if (level === 'warn') {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}

function getEdgeColo(request: Request): string {
  const cfData = (request as Request & { cf?: { colo?: string } }).cf;
  return cfData?.colo ?? 'LOCAL';
}

function validateBundleObjects(
  serdes: unknown,
  trace: unknown,
  isp: unknown
): { ok: true } | { ok: false; error: string } {
  const isObj = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

  if (!isObj(serdes) || typeof (serdes.link_protocol ?? serdes.protocol) !== 'string' || !isObj(serdes.csi2)) {
    return {
      ok: false,
      error: 'Invalid serdes config: expected object with "link_protocol" and "csi2".',
    };
  }
  if (!isObj(trace) || !Array.isArray(trace.frames) || typeof trace.target_fps !== 'number') {
    return {
      ok: false,
      error: 'Invalid linux trace: expected object with numeric "target_fps" and array "frames".',
    };
  }
  if (!isObj(isp) || !isObj(isp.baseline) || !isObj(isp.candidate)) {
    return {
      ok: false,
      error: 'Invalid isp params: expected object with "baseline" and "candidate" profiles.',
    };
  }
  return { ok: true };
}

function resolveInputConfigs(body: AnalyzeRequestPayload): {
  scenarioId: string;
  serdes: SerdesConfig;
  trace: LinuxTraceLog;
  isp: IspParamsBundle;
} | { error: string; status: number } {
  const sid = body.scenarioId ?? DEFAULT_SCENARIO_ID;
  const fallbackBundle = getScenarioBundle(sid);
  if (!fallbackBundle && !(body.serdes && body.trace && body.isp)) {
    return { error: `Unknown scenario "${sid}".`, status: 404 };
  }

  let serdes = body.serdes ?? body.custom?.serdes ?? fallbackBundle!.serdes;
  let trace = body.trace ?? body.custom?.trace ?? fallbackBundle!.trace;
  let isp = body.isp ?? body.custom?.isp ?? fallbackBundle!.isp;

  const check = validateBundleObjects(serdes, trace, isp);
  if (!check.ok) {
    return { error: check.error, status: 400 };
  }

  if (body.swap) {
    const swapped = buildSwappedConfigs(serdes, trace, isp, body.swap);
    serdes = swapped.serdes;
    trace = swapped.trace;
    isp = swapped.isp;
  }

  return { scenarioId: sid, serdes, trace, isp };
}

function buildCompletePayload(params: {
  scenarioId: string;
  serdes: SerdesConfig;
  trace: LinuxTraceLog;
  isp: IspParamsBundle;
  edgeColo: string;
  startMs: number;
  includeVariantMatrix?: boolean;
}): AnalyzeResponsePayload {
  const report = runFullAnalysis(params.serdes, params.trace, params.isp);
  const attribution = attributeReportComponents(report);
  const plainEnglish = buildPlainEnglishDiagnosis(report, attribution);
  const escalationMarkdown = generateSupplierEscalationMarkdown(
    report,
    params.serdes,
    params.trace,
    params.isp
  );
  const variantMatrix = params.includeVariantMatrix
    ? evaluateVariantMatrix(params.serdes, params.trace, params.isp, params.scenarioId)
    : undefined;

  return {
    report,
    attribution,
    plainEnglish,
    escalationMarkdown,
    variantMatrix,
    configs: {
      serdes: params.serdes,
      trace: params.trace,
      isp: params.isp,
    },
    serverTimingMs: Math.max(1, Math.round(Date.now() - params.startMs)),
    edgeColo: params.edgeColo,
  };
}

function handleCatalog(corsHeaders: Headers): Response {
  const payload: HardwareCatalogPayload = {
    imagers: IMAGERS,
    serializers: SERIALIZERS,
    deserializers: DESERIALIZERS,
    serdesPairs: SERDES_PAIRS,
    socReceivers: SOC_RECEIVERS,
    ispProfiles: ISP_PROFILES,
    stageOrder: STAGE_ORDER,
    stageLabels: STAGE_LABELS,
  };
  return jsonWithCors(payload, corsHeaders, 200, {
    'Cache-Control': 'public, max-age=300',
  });
}

function handleMatrix(request: Request, corsHeaders: Headers): Response {
  const startedAt = Date.now();
  const edgeColo = getEdgeColo(request);
  const batch = runAllScenarios(SCENARIO_LIST);
  const coverage = buildComponentCoverageMatrix(batch.entries);

  const summaryById = new Map(SCENARIO_SUMMARIES.map((s) => [s.id, s]));
  const rows = coverage.rows.map((row) => ({
    summary: summaryById.get(row.bundle.id)!,
    report: row.report,
    stages: row.stages,
    plainEnglish: buildPlainEnglishDiagnosis(row.report, row.stages),
  }));

  const payload: MatrixApiResponsePayload = {
    schema_version: '1.0.0',
    total_scenarios: batch.total_scenarios,
    passed: batch.passed_count,
    warned: batch.warn_count,
    failed: batch.failed_count,
    overall_status: batch.overall_status,
    rows,
    by_component: coverage.by_component,
    serverTimingMs: Math.max(1, Math.round(Date.now() - startedAt)),
    edgeColo,
  };
  return jsonWithCors(payload, corsHeaders);
}

async function handleAnalyze(request: Request, corsHeaders: Headers): Promise<Response> {
  const startedAt = Date.now();
  const bodyRes = await readBoundedJson<AnalyzeRequestPayload>(request);
  if (!bodyRes.ok) {
    return jsonWithCors({ error: bodyRes.error }, corsHeaders, bodyRes.status);
  }
  const resolved = resolveInputConfigs(bodyRes.data);
  if ('error' in resolved) {
    return jsonWithCors({ error: resolved.error }, corsHeaders, resolved.status);
  }
  const payload = buildCompletePayload({
    ...resolved,
    edgeColo: getEdgeColo(request),
    startMs: startedAt,
    includeVariantMatrix: Boolean(bodyRes.data.includeVariantMatrix),
  });
  return jsonWithCors(payload, corsHeaders);
}

async function handleAnalyzeStream(request: Request, corsHeaders: Headers): Promise<Response> {
  const startedAt = Date.now();
  const edgeColo = getEdgeColo(request);
  const bodyRes = await readBoundedJson<AnalyzeRequestPayload>(request);
  if (!bodyRes.ok) {
    return jsonWithCors({ error: bodyRes.error }, corsHeaders, bodyRes.status);
  }

  const resolved = resolveInputConfigs(bodyRes.data);
  if ('error' in resolved) {
    return jsonWithCors({ error: resolved.error }, corsHeaders, resolved.status);
  }

  const { scenarioId, serdes, trace, isp } = resolved;
  const includeVariantMatrix = Boolean(bodyRes.data.includeVariantMatrix);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (payload: StreamEventPayload) => {
        const line = `event: ${payload.step}\ndata: ${JSON.stringify(payload)}\n\n`;
        controller.enqueue(encoder.encode(line));
      };

      try {
        const sensorLabel =
          typeof serdes.sensor === 'string' ? serdes.sensor : serdes.sensor?.part ?? 'camera';
        emit({
          step: 'init',
          progress: 12,
          label: `Validating ${sensorLabel} pipeline at edge (${edgeColo})...`,
          scenarioId,
          edgeColo,
        });

        const serdesReport = validateSerdesConfig(serdes);
        emit({
          step: 'serdes',
          progress: 38,
          label: 'Checked SerDes PHY, CSI-2 lanes & I2C bring-up sequence',
          serdesReport,
        });

        const traceReport = analyzeLinuxTrace(trace);
        emit({
          step: 'trace',
          progress: 64,
          label: 'Profiled Linux V4L2 queues, DMA-BUF depth & IRQ latency',
          traceReport,
        });

        const iqReport = evaluateIspIq(isp);
        emit({
          step: 'iq',
          progress: 86,
          label: 'Evaluated HDR highlights, shadow noise, AWB & MTF50 gates',
          iqReport,
        });

        const sid =
          serdes.scenario_id || trace.scenario_id || isp.scenario_id || scenarioId;
        const synthesis = synthesizeTriage(
          sid,
          serdes,
          trace,
          isp,
          serdesReport,
          traceReport,
          iqReport
        );
        const report = {
          schema_version: '1.0.0' as const,
          scenario_id: sid,
          overall_status: synthesis.overall_status,
          severity: synthesis.severity,
          primary_domain: synthesis.primary_domain,
          serdes_report: serdesReport,
          trace_report: traceReport,
          iq_report: iqReport,
          triage_synthesis: synthesis.triage_synthesis,
        };
        const attribution = attributeReportComponents(report);
        const plainEnglish = buildPlainEnglishDiagnosis(report, attribution);
        const escalationMarkdown = generateSupplierEscalationMarkdown(report, serdes, trace, isp);
        const variantMatrix = includeVariantMatrix
          ? evaluateVariantMatrix(serdes, trace, isp, sid)
          : undefined;

        emit({
          step: 'complete',
          progress: 100,
          label: 'Completed attribution & escalation synthesis',
          result: {
            report,
            attribution,
            plainEnglish,
            escalationMarkdown,
            variantMatrix,
            configs: { serdes, trace, isp },
            serverTimingMs: Math.max(1, Math.round(Date.now() - startedAt)),
            edgeColo,
          },
        });
      } catch (err) {
        emit({
          step: 'error',
          progress: 100,
          error: err instanceof Error ? err.message : 'Streaming diagnostic failure',
        });
      } finally {
        controller.close();
      }
    },
  });

  const sseHeaders = new Headers(corsHeaders);
  sseHeaders.set('Content-Type', 'text/event-stream; charset=utf-8');
  sseHeaders.set('Cache-Control', 'no-cache');
  sseHeaders.set('Connection', 'keep-alive');

  return new Response(stream, { status: 200, headers: sseHeaders });
}

async function handleSwap(request: Request, corsHeaders: Headers): Promise<Response> {
  const startedAt = Date.now();
  const edgeColo = getEdgeColo(request);
  const bodyRes = await readBoundedJson<AnalyzeRequestPayload & ComponentSwapOptions>(request);
  if (!bodyRes.ok) {
    return jsonWithCors({ error: bodyRes.error }, corsHeaders, bodyRes.status);
  }

  const data = bodyRes.data;
  const swapOpts: ComponentSwapOptions = {
    ...(data.swap ?? {}),
    imagerId: data.swap?.imagerId ?? data.imagerId,
    serializerId: data.swap?.serializerId ?? data.serializerId,
    deserializerId: data.swap?.deserializerId ?? data.deserializerId,
    serdesPairId: data.swap?.serdesPairId ?? data.serdesPairId,
    socId: data.swap?.socId ?? data.socId,
    ispProfileId: data.swap?.ispProfileId ?? data.ispProfileId,
  };

  const resolvedBase = resolveInputConfigs({
    scenarioId: data.scenarioId,
    custom: data.custom,
    serdes: data.serdes,
    trace: data.trace,
    isp: data.isp,
  });
  if ('error' in resolvedBase) {
    return jsonWithCors({ error: resolvedBase.error }, corsHeaders, resolvedBase.status);
  }

  const baselineReport = runFullAnalysis(
    resolvedBase.serdes,
    resolvedBase.trace,
    resolvedBase.isp
  );
  const sim = simulateComponentSwap(
    resolvedBase.serdes,
    resolvedBase.trace,
    resolvedBase.isp,
    swapOpts
  );
  const swappedPlainEnglish = buildPlainEnglishDiagnosis(sim.report, sim.attribution);
  const swappedEscalationMarkdown = generateSupplierEscalationMarkdown(
    sim.report,
    sim.swappedSerdes,
    sim.swappedTrace,
    sim.swappedIsp
  );
  const variantMatrix = evaluateVariantMatrix(
    resolvedBase.serdes,
    resolvedBase.trace,
    resolvedBase.isp,
    resolvedBase.scenarioId,
    undefined,
    undefined,
    swapOpts.ispProfileId,
    swapOpts.socId
  );

  const payload: SwapResponsePayload = {
    baselineReport,
    swappedReport: sim.report,
    swappedAttribution: sim.attribution,
    swappedPlainEnglish,
    swappedEscalationMarkdown,
    swappedConfigs: {
      serdes: sim.swappedSerdes,
      trace: sim.swappedTrace,
      isp: sim.swappedIsp,
    },
    variantMatrix,
    serverTimingMs: Math.max(1, Math.round(Date.now() - startedAt)),
    edgeColo,
  };
  return jsonWithCors(payload, corsHeaders);
}

async function handleAiSummary(
  request: Request,
  env: Env,
  corsHeaders: Headers
): Promise<Response> {
  const startedAt = Date.now();
  const edgeColo = getEdgeColo(request);
  const bodyRes = await readBoundedJson<AiSummaryRequestPayload>(request);
  if (!bodyRes.ok) {
    return jsonWithCors({ error: bodyRes.error }, corsHeaders, bodyRes.status);
  }

  const data = bodyRes.data;
  const resolved = resolveInputConfigs({
    scenarioId: data.scenarioId,
    serdes: data.serdes,
    trace: data.trace,
    isp: data.isp,
  });
  if ('error' in resolved) {
    return jsonWithCors({ error: resolved.error }, corsHeaders, resolved.status);
  }

  const report =
    data.report ?? runFullAnalysis(resolved.serdes, resolved.trace, resolved.isp);
  const attribution = attributeReportComponents(report);
  const plainEnglish = buildPlainEnglishDiagnosis(report, attribution);
  const deterministicMarkdown = generateSupplierEscalationMarkdown(
    report,
    resolved.serdes,
    resolved.trace,
    resolved.isp
  );

  const summary = await generateEdgeAiSummary({
    envAi: env.AI,
    edgeColo,
    report,
    plainEnglish,
    deterministicMarkdown,
    userPrompt: data.userPrompt,
    useWorkersAi: data.useWorkersAi,
    byok: data.byok,
  });

  return jsonWithCors(
    {
      ...summary,
      serverTimingMs: Math.max(1, Math.round(Date.now() - startedAt)),
    },
    corsHeaders
  );
}

export default {
  async fetch(request: Request, env: WorkerRuntimeEnv, ctx: ExecutionContext): Promise<Response> {
    void ctx;
    const reqId = crypto.randomUUID();
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const origin = request.headers.get('origin');
    const allowedOrigins = env.ALLOWED_ORIGINS ?? '';
    const corsHeaders = buildCorsHeaders(origin, allowedOrigins);

    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      logStructured('warn', 'Blocked disallowed origin', { reqId, path, origin });
      return jsonWithCors({ error: 'Origin not allowed by CORS policy' }, corsHeaders, 403);
    }

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    logStructured('info', 'Worker request', {
      reqId,
      method,
      path,
      colo: getEdgeColo(request),
    });

    try {
      if (method === 'GET' && (path === '/api/health' || path === '/')) {
        const health: WorkerHealthResponse = {
          ok: true,
          service: 'serdes-isp-api',
          version: '2.1.0',
          edgeColo: getEdgeColo(request),
          aiBindingConfigured: Boolean(env.AI),
          presetStorageMode: presetRepo.storageMode(env.PRESET_STORE),
          scenarioCount: SCENARIO_SUMMARIES.length,
          timestamp: new Date().toISOString(),
        };
        return jsonWithCors(health, corsHeaders);
      }

      if (method === 'GET' && path === '/api/presets') {
        const result = await presetRepo.listPresets(env.PRESET_STORE);
        return jsonWithCors(result, corsHeaders);
      }

      if (method === 'POST' && path === '/api/presets') {
        const bodyRes = await readBoundedJson<Record<string, unknown>>(
          request,
          PRESET_MAX_BODY_BYTES
        );
        if (!bodyRes.ok) {
          return jsonWithCors({ error: bodyRes.error }, corsHeaders, bodyRes.status);
        }
        const saved = await presetRepo.savePreset(bodyRes.data, env.PRESET_STORE);
        if (!saved) {
          return jsonWithCors(
            { error: 'Invalid preset payload: expected { name, config: { seed, imager, serdes, isp } }.' },
            corsHeaders,
            400
          );
        }
        return jsonWithCors(saved, corsHeaders, 201);
      }

      const presetItemMatch = path.match(/^\/api\/presets\/([^/]+)$/);
      if (method === 'GET' && presetItemMatch) {
        const decodedId = safeDecodeUriSegment(presetItemMatch[1]);
        if (!decodedId) {
          return jsonWithCors({ error: 'Invalid preset ID encoding' }, corsHeaders, 400);
        }
        const result = await presetRepo.getPreset(decodedId, env.PRESET_STORE);
        if (!result.preset) {
          return jsonWithCors({ error: 'Preset not found' }, corsHeaders, 404);
        }
        return jsonWithCors(result, corsHeaders);
      }

      if (method === 'DELETE' && presetItemMatch) {
        const decodedId = safeDecodeUriSegment(presetItemMatch[1]);
        if (!decodedId) {
          return jsonWithCors({ error: 'Invalid preset ID encoding' }, corsHeaders, 400);
        }
        const removed = await presetRepo.deletePreset(decodedId, env.PRESET_STORE);
        return jsonWithCors(removed, corsHeaders);
      }

      if (method === 'GET' && path === '/api/benchmarks') {
        const result = await presetRepo.listBenchmarks(env.PRESET_STORE);
        return jsonWithCors(result, corsHeaders);
      }

      if (method === 'POST' && path === '/api/benchmarks') {
        const bodyRes = await readBoundedJson<Record<string, unknown>>(
          request,
          PRESET_MAX_BODY_BYTES
        );
        if (!bodyRes.ok) {
          return jsonWithCors({ error: bodyRes.error }, corsHeaders, bodyRes.status);
        }
        const saved = await presetRepo.saveBenchmark(bodyRes.data, env.PRESET_STORE);
        if (!saved) {
          return jsonWithCors(
            { error: 'Invalid benchmark payload: expected { report: { scenarioId, passed, dropRatePct, p95LatencyMs } }.' },
            corsHeaders,
            400
          );
        }
        return jsonWithCors(saved, corsHeaders, 201);
      }

      if (method === 'GET' && path === '/api/catalog') {
        return handleCatalog(corsHeaders);
      }

      if (method === 'GET' && path === '/api/scenarios') {
        return jsonWithCors({ scenarios: SCENARIO_SUMMARIES }, corsHeaders, 200, {
          'Cache-Control': 'public, max-age=120',
        });
      }

      const scenarioMatch = path.match(/^\/api\/scenarios\/([^/]+)$/);
      if (method === 'GET' && scenarioMatch) {
        const decodedId = safeDecodeUriSegment(scenarioMatch[1]);
        if (!decodedId) {
          return jsonWithCors({ error: 'Invalid scenario ID encoding' }, corsHeaders, 400);
        }
        const bundle = getScenarioBundle(decodedId);
        if (!bundle) {
          return jsonWithCors({ error: 'Scenario not found' }, corsHeaders, 404);
        }
        return jsonWithCors(bundle, corsHeaders, 200, {
          'Cache-Control': 'public, max-age=120',
        });
      }

      if (method === 'GET' && path === '/api/matrix') {
        return handleMatrix(request, corsHeaders);
      }

      if (method === 'POST' && path === '/api/analyze') {
        return await handleAnalyze(request, corsHeaders);
      }

      if (method === 'POST' && path === '/api/analyze/stream') {
        return await handleAnalyzeStream(request, corsHeaders);
      }

      if (method === 'POST' && path === '/api/swap') {
        return await handleSwap(request, corsHeaders);
      }

      if (method === 'POST' && path === '/api/ai-summary') {
        return await handleAiSummary(request, env, corsHeaders);
      }

      return jsonWithCors({ error: `Route ${method} ${path} not found` }, corsHeaders, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Internal server error';
      logStructured('error', 'Unhandled worker error', { reqId, path, error: msg });
      return jsonWithCors({ error: 'Internal server error' }, corsHeaders, 500);
    }
  },
} satisfies ExportedHandler<Env>;
