export const DEFAULT_WORKER_MAX_BODY_BYTES = 2 * 1024 * 1024;
export const PRESET_MAX_BODY_BYTES = 128 * 1024;

export function isOriginAllowed(origin: string | null, allowedRaw: string): boolean {
  if (!origin) return true;
  const allowList = allowedRaw
    .split(',')
    .map((s) => s.trim())
    .filter((entry) => Boolean(entry) && entry !== '*');
  if (allowList.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'shahpratik1.github.io' ||
        parsed.hostname === 'serdes-isp-lab.pages.dev' ||
        /^[a-z0-9-]+\.serdes-isp-lab\.pages\.dev$/.test(parsed.hostname)) &&
      !parsed.port
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function buildCorsHeaders(origin: string | null, allowedRaw: string): Headers {
  const headers = new Headers();
  if (origin && isOriginAllowed(origin, allowedRaw)) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  headers.set('Access-Control-Max-Age', '86400');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  headers.set('Vary', 'Origin');
  return headers;
}

export function jsonWithCors(
  data: unknown,
  corsHeaders: Headers,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(extraHeaders)) {
    headers.set(k, v);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export async function readBoundedJson<T>(
  request: Request,
  maxBytes = DEFAULT_WORKER_MAX_BODY_BYTES
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const clHeader = request.headers.get('content-length');
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (!Number.isFinite(cl) || cl < 0 || cl > maxBytes) {
      return { ok: false, status: 413, error: `Payload exceeds ${maxBytes} bytes limit.` };
    }
  }
  if (!request.body) {
    return { ok: true, data: {} as T };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: `Payload exceeds ${maxBytes} bytes limit.` };
      }
      chunks.push(value);
    }
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder().decode(merged).trim();
  if (!text) return { ok: true, data: {} as T };

  try {
    const parsed = JSON.parse(text) as T;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Request JSON body must be an object.' };
    }
    return { ok: true, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 400,
      error: `Invalid JSON body: ${err instanceof Error ? err.message : 'parse error'}`,
    };
  }
}

export function safeDecodeUriSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}
