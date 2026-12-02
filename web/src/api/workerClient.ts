import type {
  AiSummaryRequestPayload,
  AiSummaryResponsePayload,
  AnalyzeRequestPayload,
  AnalyzeResponsePayload,
  ComponentSwapOptions,
  HardwareCatalogPayload,
  MatrixApiResponsePayload,
  ScenarioBundle,
  ScenarioCatalogSummary,
  StreamEventPayload,
  SwapResponsePayload,
  WorkerHealthResponse,
} from '../types/diagnostics';

export const WORKER_URL_STORAGE_KEY = 'serdeslens.workerUrl';
export const DEFAULT_PROD_WORKER_URL = 'https://serdes-isp-api.11shahpratik.workers.dev';

export function normalizeWorkerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function isLocalBrowserHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export function resolveInitialWorkerUrl(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const paramUrl = params.get('api');
    if (paramUrl) {
      const normalized = normalizeWorkerUrl(paramUrl);
      if (/^https?:\/\//i.test(normalized)) {
        try {
          localStorage.setItem(WORKER_URL_STORAGE_KEY, normalized);
        } catch {
          // Ignore storage quota / private mode issues
        }
        return normalized;
      }
    }
    try {
      const stored = localStorage.getItem(WORKER_URL_STORAGE_KEY);
      if (stored && /^https?:\/\//i.test(stored.trim())) {
        return normalizeWorkerUrl(stored);
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const envUrl = import.meta.env.VITE_WORKER_API_URL as string | undefined;
  if (envUrl && /^https?:\/\//i.test(envUrl.trim())) {
    return normalizeWorkerUrl(envUrl);
  }

  if (isLocalBrowserHost()) {
    return 'http://127.0.0.1:8787';
  }

  return DEFAULT_PROD_WORKER_URL;
}

export function persistWorkerUrl(url: string): string {
  const normalized = normalizeWorkerUrl(url);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        localStorage.setItem(WORKER_URL_STORAGE_KEY, normalized);
      } else {
        localStorage.removeItem(WORKER_URL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

export class WorkerRequestError extends Error {
  constructor(
    message: string,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'WorkerRequestError';
  }
}

async function fetchJson<T>(
  baseUrl: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const cleanBase = normalizeWorkerUrl(baseUrl);
  if (!cleanBase) {
    throw new WorkerRequestError('Cloudflare Worker endpoint URL is not configured.');
  }
  const response = await fetch(`${cleanBase}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    },
  });

  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { error?: string; detail?: string };
      if (errBody.error) {
        message = errBody.detail ? `${errBody.error}: ${errBody.detail}` : errBody.error;
      }
    } catch {
      const txt = await response.text().catch(() => '');
      if (txt) message = txt.slice(0, 140);
    }
    throw new WorkerRequestError(message, response.status);
  }

  return (await response.json()) as T;
}

export async function checkWorkerHealth(baseUrl: string): Promise<WorkerHealthResponse> {
  return fetchJson<WorkerHealthResponse>(baseUrl, '/api/health');
}

export async function fetchScenarios(baseUrl: string): Promise<ScenarioCatalogSummary[]> {
  const data = await fetchJson<{ scenarios: ScenarioCatalogSummary[] }>(baseUrl, '/api/scenarios');
  return data.scenarios;
}

export async function fetchCatalog(baseUrl: string): Promise<HardwareCatalogPayload> {
  return fetchJson<HardwareCatalogPayload>(baseUrl, '/api/catalog');
}

export async function fetchScenarioBundle(
  baseUrl: string,
  scenarioId: string
): Promise<ScenarioBundle> {
  return fetchJson<ScenarioBundle>(baseUrl, `/api/scenarios/${encodeURIComponent(scenarioId)}`);
}

export async function analyzeDiagnostic(
  baseUrl: string,
  payload: AnalyzeRequestPayload
): Promise<AnalyzeResponsePayload> {
  return fetchJson<AnalyzeResponsePayload>(baseUrl, '/api/analyze', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchMatrix(baseUrl: string): Promise<MatrixApiResponsePayload> {
  return fetchJson<MatrixApiResponsePayload>(baseUrl, '/api/matrix');
}

export async function simulateSwap(
  baseUrl: string,
  payload: AnalyzeRequestPayload & ComponentSwapOptions
): Promise<SwapResponsePayload> {
  return fetchJson<SwapResponsePayload>(baseUrl, '/api/swap', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function generateAiSummary(
  baseUrl: string,
  payload: AiSummaryRequestPayload
): Promise<AiSummaryResponsePayload> {
  return fetchJson<AiSummaryResponsePayload>(baseUrl, '/api/ai-summary', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function streamAnalyze(
  baseUrl: string,
  payload: AnalyzeRequestPayload,
  onEvent: (event: StreamEventPayload) => void,
  signal?: AbortSignal
): Promise<void> {
  const cleanBase = normalizeWorkerUrl(baseUrl);
  if (!cleanBase) {
    throw new WorkerRequestError('Cloudflare Worker endpoint URL is not configured.');
  }

  const response = await fetch(`${cleanBase}/api/analyze/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok || !response.body) {
    let msg = `Stream request failed (HTTP ${response.status})`;
    try {
      const errBody = (await response.json()) as { error?: string };
      if (errBody.error) msg = errBody.error;
    } catch {
      // Ignore parse failures on non-JSON errors
    }
    throw new WorkerRequestError(msg, response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchChunk = (block: string) => {
    const dataLines = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart());
    if (dataLines.length === 0) return;
    const rawJson = dataLines.join('\n');
    try {
      const parsed = JSON.parse(rawJson) as StreamEventPayload;
      onEvent(parsed);
    } catch {
      // Ignore malformed SSE keepalive frames
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separatorIdx = buffer.indexOf('\n\n');
    while (separatorIdx !== -1) {
      const block = buffer.slice(0, separatorIdx);
      buffer = buffer.slice(separatorIdx + 2);
      if (block.trim()) {
        dispatchChunk(block);
      }
      separatorIdx = buffer.indexOf('\n\n');
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    dispatchChunk(buffer);
  }
}
