import {
  PRESET_MAX_BODY_BYTES,
  buildCorsHeaders,
  isOriginAllowed,
  jsonWithCors,
  readBoundedJson,
  safeDecodeUriSegment,
} from '../../../shared/http.ts';
import { EdgePresetRepository, type KvNamespaceLike } from '../../../shared/presets.ts';

export interface PresetWorkerEnv {
  PRESET_STORE?: KVNamespace;
  ALLOWED_ORIGINS?: string;
}

const repo = new EdgePresetRepository();

function logEvent(
  level: 'info' | 'warn' | 'error',
  message: string,
  meta: Record<string, unknown> = {}
): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, message, ...meta });
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export default {
  async fetch(request: Request, env: PresetWorkerEnv, ctx?: ExecutionContext): Promise<Response> {
    void ctx;
    const reqId = crypto.randomUUID();
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const origin = request.headers.get('origin');
    const allowedOrigins = env.ALLOWED_ORIGINS ?? '';
    const cors = buildCorsHeaders(origin, allowedOrigins);

    if (origin && !isOriginAllowed(origin, allowedOrigins)) {
      logEvent('warn', 'Blocked disallowed origin', { reqId, path: url.pathname, origin });
      return jsonWithCors({ error: 'Origin not allowed by CORS policy' }, cors, 403);
    }

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const kv = env.PRESET_STORE as unknown as KvNamespaceLike | undefined;
    logEvent('info', 'Preset Worker request', {
      reqId,
      method,
      path: url.pathname,
      storageMode: repo.storageMode(kv),
    });

    try {
      if (method === 'GET' && (url.pathname === '/api/health' || url.pathname === '/')) {
        return jsonWithCors(
          {
            ok: true,
            service: 'serdes-preset-worker',
            presetStorageMode: repo.storageMode(kv),
          },
          cors
        );
      }

      if (method === 'GET' && url.pathname === '/api/presets') {
        return jsonWithCors(await repo.listPresets(kv), cors);
      }

      if (method === 'POST' && url.pathname === '/api/presets') {
        const parsed = await readBoundedJson<Record<string, unknown>>(request, PRESET_MAX_BODY_BYTES);
        if (!parsed.ok) {
          return jsonWithCors({ error: parsed.error }, cors, parsed.status);
        }
        const saved = await repo.savePreset(parsed.data, kv);
        if (!saved) {
          return jsonWithCors({ error: 'Invalid preset schema' }, cors, 400);
        }
        return jsonWithCors(saved, cors, 201);
      }

      const presetItemMatch = url.pathname.match(/^\/api\/presets\/([^/]+)$/);
      if (method === 'GET' && presetItemMatch) {
        const decoded = safeDecodeUriSegment(presetItemMatch[1]);
        if (!decoded) {
          return jsonWithCors({ error: 'Invalid preset ID encoding' }, cors, 400);
        }
        const found = await repo.getPreset(decoded, kv);
        if (!found.preset) {
          return jsonWithCors({ error: 'Preset not found' }, cors, 404);
        }
        return jsonWithCors(found, cors);
      }

      if (method === 'DELETE' && presetItemMatch) {
        const decoded = safeDecodeUriSegment(presetItemMatch[1]);
        if (!decoded) {
          return jsonWithCors({ error: 'Invalid preset ID encoding' }, cors, 400);
        }
        return jsonWithCors(await repo.deletePreset(decoded, kv), cors);
      }

      if (method === 'GET' && url.pathname === '/api/benchmarks') {
        return jsonWithCors(await repo.listBenchmarks(kv), cors);
      }

      if (method === 'POST' && url.pathname === '/api/benchmarks') {
        const parsed = await readBoundedJson<Record<string, unknown>>(request, PRESET_MAX_BODY_BYTES);
        if (!parsed.ok) {
          return jsonWithCors({ error: parsed.error }, cors, parsed.status);
        }
        const saved = await repo.saveBenchmark(parsed.data, kv);
        if (!saved) {
          return jsonWithCors({ error: 'Invalid benchmark schema' }, cors, 400);
        }
        return jsonWithCors(saved, cors, 201);
      }

      return jsonWithCors({ error: 'Not found' }, cors, 404);
    } catch (err) {
      logEvent('error', 'Unexpected preset worker error', {
        reqId,
        error: err instanceof Error ? err.message : 'Unexpected preset worker error',
      });
      return jsonWithCors({ error: 'Internal server error' }, cors, 500);
    }
  },
} satisfies ExportedHandler<PresetWorkerEnv>;
