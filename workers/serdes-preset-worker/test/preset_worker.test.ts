import { describe, expect, it } from 'vitest';
import { createDefaultWorkbenchConfig } from '../../../shared/workbench.ts';
import worker, { type PresetWorkerEnv } from '../src/index.ts';

function createMockKv(): KVNamespace {
  const store = new Map<string, { value: string; metadata?: unknown }>();
  return {
    async get(key: string, type?: string) {
      const hit = store.get(key);
      if (!hit) return null;
      return type === 'json' ? (JSON.parse(hit.value) as unknown) : hit.value;
    },
    async put(key: string, value: string | ArrayBuffer | ArrayBufferView | ReadableStream, options?: { metadata?: unknown }) {
      const text = typeof value === 'string' ? value : '';
      store.set(key, { value: text, metadata: options?.metadata });
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list(options?: { prefix?: string; limit?: number }) {
      const prefix = options?.prefix ?? '';
      const keys = Array.from(store.entries())
        .filter(([k]) => k.startsWith(prefix))
        .slice(0, options?.limit ?? 100)
        .map(([name, entry]) => ({ name, metadata: entry.metadata }));
      return { keys, list_complete: true, cacheStatus: null };
    },
    async getWithMetadata() {
      return { value: null, metadata: null, cacheStatus: null };
    },
  } as unknown as KVNamespace;
}

describe('serdes-preset-worker HTTP handler', () => {
  it('enforces strict CORS for localhost, GitHub Pages, ALLOWED_ORIGINS, and rejects untrusted origins', async () => {
    const env: PresetWorkerEnv = { ALLOWED_ORIGINS: 'https://custom-bench.example.com' };

    const okGh = await worker.fetch(
      new Request('https://worker.example/api/health', {
        headers: { Origin: 'https://shahpratik1.github.io' },
      }),
      env
    );
    expect(okGh.status).toBe(200);
    expect(okGh.headers.get('Access-Control-Allow-Origin')).toBe('https://shahpratik1.github.io');
    expect(okGh.headers.get('Cross-Origin-Resource-Policy')).toBe('cross-origin');

    const okLocal = await worker.fetch(
      new Request('https://worker.example/api/health', {
        headers: { Origin: 'http://localhost:4173' },
      }),
      env
    );
    expect(okLocal.status).toBe(200);
    expect(okLocal.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:4173');

    const okCustom = await worker.fetch(
      new Request('https://worker.example/api/health', {
        headers: { Origin: 'https://custom-bench.example.com' },
      }),
      env
    );
    expect(okCustom.status).toBe(200);

    const blocked = await worker.fetch(
      new Request('https://worker.example/api/presets', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil-phish.example.net' },
      }),
      env
    );
    expect(blocked.status).toBe(403);
  });

  it('persists, shares by ID, lists, validates size, and deletes presets and benchmarks with KV', async () => {
    const env: PresetWorkerEnv = { PRESET_STORE: createMockKv() };
    const healthRes = await worker.fetch(new Request('https://worker.example/api/health'), env);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { presetStorageMode: string };
    expect(healthJson.presetStorageMode).toBe('kv');

    const cfg = createDefaultWorkbenchConfig();
    const saveRes = await worker.fetch(
      new Request('https://worker.example/api/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Orin Tunnel Share',
          author: 'Principal',
          notes: 'Shareable HDR knee preset',
          config: cfg,
        }),
      }),
      env
    );
    expect(saveRes.status).toBe(201);
    const saved = (await saveRes.json()) as { storageMode: string; preset: { id: string } };
    expect(saved.storageMode).toBe('kv');
    expect(saved.preset.id).toBe('orin-tunnel-share');

    const shareGet = await worker.fetch(
      new Request('https://worker.example/api/presets/orin-tunnel-share'),
      env
    );
    expect(shareGet.status).toBe(200);
    const shareBody = (await shareGet.json()) as { preset: { id: string; notes: string } };
    expect(shareBody.preset.notes).toBe('Shareable HDR knee preset');

    const tooLarge = await worker.fetch(
      new Request('https://worker.example/api/presets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(256 * 1024),
        },
        body: JSON.stringify({ name: 'Oversized' }),
      }),
      env
    );
    expect(tooLarge.status).toBe(413);

    const badSchema = await worker.fetch(
      new Request('https://worker.example/api/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Missing config' }),
      }),
      env
    );
    expect(badSchema.status).toBe(400);

    const delRes = await worker.fetch(
      new Request('https://worker.example/api/presets/orin-tunnel-share', { method: 'DELETE' }),
      env
    );
    expect(delRes.status).toBe(200);

    const missingAfterDelete = await worker.fetch(
      new Request('https://worker.example/api/presets/orin-tunnel-share'),
      env
    );
    expect(missingAfterDelete.status).toBe(404);

    const benchRes = await worker.fetch(
      new Request('https://worker.example/api/benchmarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presetName: 'Orin Tunnel Share',
          report: {
            scenarioId: 'tunnel-exit-hdr-glare',
            title: 'Tunnel Exit',
            passed: true,
            executedFrames: 16,
            droppedFrames: 0,
            dropRatePct: 0,
            lockLossFrames: 0,
            totalCrcErrors: 0,
            totalEccCorrected: 0,
            maxLatencyMs: 11.4,
            p95LatencyMs: 10.9,
            avgEdgeMtf50: 0.31,
            avgHumanClipPct: 1.0,
            avgMachineClipPct: 0.2,
            worstShadowNoiseDb: -41.5,
            avgBoxStabilityPct: 95.8,
            avgAwbDeltaE: 1.4,
            assertions: [],
            lastTelemetry: {},
            timestampIso: new Date().toISOString(),
          },
        }),
      }),
      env
    );
    expect(benchRes.status).toBe(201);

    const benchList = await worker.fetch(new Request('https://worker.example/api/benchmarks'), env);
    expect(benchList.status).toBe(200);
    const benchJson = (await benchList.json()) as { benchmarks: Array<{ presetName: string }> };
    expect(benchJson.benchmarks).toHaveLength(1);
    expect(benchJson.benchmarks[0]?.presetName).toBe('Orin Tunnel Share');
  });
});
