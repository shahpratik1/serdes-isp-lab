import {
  parseBenchmarkInput,
  parseSavedPresetInput,
  parseStoredPresetRecord,
} from '../../../shared/presets';
import type {
  BenchmarkRunRecord,
  CloudflareStorageMode,
  SavedPresetRecord,
} from '../../../shared/workbench';
import { normalizeWorkerUrl } from './workerClient';

const LOCAL_PRESETS_KEY = 'serdeslens.customPresets.v1';
const LOCAL_BENCHMARKS_KEY = 'serdeslens.benchmarks.v1';
const EDGE_TIMEOUT_MS = 4500;

function readLocalList<T>(key: string, parser: (item: unknown) => T | null): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map(parser).filter((item): item is T => item !== null);
  } catch {
    return [];
  }
}

function writeLocalList<T>(key: string, items: T[]): string | null {
  if (typeof window === 'undefined') return null;
  try {
    localStorage.setItem(key, JSON.stringify(items.slice(0, 32)));
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Browser localStorage quota exceeded';
  }
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EDGE_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export interface StorageLoadResult<T> {
  storageMode: CloudflareStorageMode;
  items: T[];
  syncNotice?: string;
}

export async function listPresetsWithFallback(
  workerUrl: string
): Promise<StorageLoadResult<SavedPresetRecord>> {
  const localItems = readLocalList(LOCAL_PRESETS_KEY, parseStoredPresetRecord);
  const cleanUrl = normalizeWorkerUrl(workerUrl);
  if (!cleanUrl) {
    return {
      storageMode: 'local-storage',
      items: localItems,
      syncNotice: 'No Worker URL configured — using offline localStorage presets.',
    };
  }

  try {
    const resp = await fetchWithTimeout(`${cleanUrl}/api/presets`, { method: 'GET' });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as {
      storageMode?: CloudflareStorageMode;
      presets?: unknown[];
    };
    const remoteItems = (Array.isArray(payload.presets) ? payload.presets : [])
      .map(parseStoredPresetRecord)
      .filter((item): item is SavedPresetRecord => item !== null);
    const mergedMap = new Map<string, SavedPresetRecord>();
    for (const item of localItems) mergedMap.set(item.id, item);
    for (const item of remoteItems) mergedMap.set(item.id, item);
    const items = Array.from(mergedMap.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
    const storageWarn = writeLocalList(LOCAL_PRESETS_KEY, items);
    return {
      storageMode: payload.storageMode ?? 'ephemeral-isolate',
      items,
      syncNotice: storageWarn ? `Synced with Edge (local cache skipped: ${storageWarn})` : undefined,
    };
  } catch (err) {
    return {
      storageMode: 'local-storage',
      items: localItems,
      syncNotice: `Edge sync unavailable (${err instanceof Error ? err.message : 'offline'}) — serving localStorage fallback.`,
    };
  }
}

export async function getSharedPresetWithFallback(
  workerUrl: string,
  id: string
): Promise<{
  storageMode: CloudflareStorageMode;
  preset: SavedPresetRecord | null;
  syncNotice?: string;
}> {
  const cleanId = id.trim().toLowerCase();
  const localItems = readLocalList(LOCAL_PRESETS_KEY, parseStoredPresetRecord);
  const localMatch = localItems.find((p) => p.id === cleanId) ?? null;
  const cleanUrl = normalizeWorkerUrl(workerUrl);
  if (!cleanUrl || !cleanId) {
    return {
      storageMode: 'local-storage',
      preset: localMatch,
      syncNotice: !cleanUrl
        ? 'No Worker URL configured — checked localStorage presets.'
        : undefined,
    };
  }
  try {
    const resp = await fetchWithTimeout(`${cleanUrl}/api/presets/${encodeURIComponent(cleanId)}`, {
      method: 'GET',
    });
    if (resp.status === 404) {
      return { storageMode: 'kv', preset: localMatch };
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = (await resp.json()) as {
      storageMode?: CloudflareStorageMode;
      preset?: unknown;
    };
    const preset = parseStoredPresetRecord(payload.preset) ?? localMatch;
    return {
      storageMode: payload.storageMode ?? 'ephemeral-isolate',
      preset,
    };
  } catch (err) {
    return {
      storageMode: 'local-storage',
      preset: localMatch,
      syncNotice: `Edge lookup unavailable (${err instanceof Error ? err.message : 'offline'}).`,
    };
  }
}

export async function savePresetWithFallback(
  workerUrl: string,
  input: Omit<SavedPresetRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<{
  storageMode: CloudflareStorageMode;
  preset: SavedPresetRecord;
  syncNotice?: string;
}> {
  const localValidated = parseSavedPresetInput(input);
  if (!localValidated) {
    throw new Error('Invalid preset payload — ensure preset name and config fields are complete.');
  }

  const localItems = readLocalList(LOCAL_PRESETS_KEY, parseStoredPresetRecord);
  const cleanUrl = normalizeWorkerUrl(workerUrl);

  if (!cleanUrl) {
    const updated = [localValidated, ...localItems.filter((p) => p.id !== localValidated.id)];
    const warn = writeLocalList(LOCAL_PRESETS_KEY, updated);
    return {
      storageMode: 'local-storage',
      preset: localValidated,
      syncNotice: warn
        ? `Local storage write failed (${warn}).`
        : 'Saved offline in browser localStorage.',
    };
  }

  try {
    const resp = await fetchWithTimeout(`${cleanUrl}/api/presets`, {
      method: 'POST',
      body: JSON.stringify(localValidated),
    });
    if (!resp.ok) {
      const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error || `HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as {
      storageMode?: CloudflareStorageMode;
      preset?: unknown;
    };
    const saved = parseStoredPresetRecord(payload.preset) ?? localValidated;
    const updated = [saved, ...localItems.filter((p) => p.id !== saved.id)];
    const warn = writeLocalList(LOCAL_PRESETS_KEY, updated);
    return {
      storageMode: payload.storageMode ?? 'ephemeral-isolate',
      preset: saved,
      syncNotice: warn ? `Saved to Edge (local cache warning: ${warn})` : undefined,
    };
  } catch (err) {
    const updated = [localValidated, ...localItems.filter((p) => p.id !== localValidated.id)];
    const warn = writeLocalList(LOCAL_PRESETS_KEY, updated);
    return {
      storageMode: 'local-storage',
      preset: localValidated,
      syncNotice: warn
        ? `Edge unreachable & localStorage error (${warn}).`
        : `Saved locally (${err instanceof Error ? err.message : 'Edge unreachable'}).`,
    };
  }
}

export async function deletePresetWithFallback(
  workerUrl: string,
  id: string
): Promise<{ storageMode: CloudflareStorageMode; syncNotice?: string }> {
  const localItems = readLocalList(LOCAL_PRESETS_KEY, parseStoredPresetRecord).filter(
    (p) => p.id !== id
  );
  const warn = writeLocalList(LOCAL_PRESETS_KEY, localItems);

  const cleanUrl = normalizeWorkerUrl(workerUrl);
  if (!cleanUrl) {
    return {
      storageMode: 'local-storage',
      syncNotice: warn ? `Local cache update failed (${warn}).` : undefined,
    };
  }
  try {
    const resp = await fetchWithTimeout(`${cleanUrl}/api/presets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as { storageMode?: CloudflareStorageMode };
    return {
      storageMode: data.storageMode ?? 'ephemeral-isolate',
      syncNotice: warn ? `Deleted at Edge (local cache warning: ${warn}).` : undefined,
    };
  } catch (err) {
    return {
      storageMode: 'local-storage',
      syncNotice: `Deleted locally; Edge delete failed (${err instanceof Error ? err.message : 'offline'}).`,
    };
  }
}

export async function listBenchmarksWithFallback(
  workerUrl: string
): Promise<StorageLoadResult<BenchmarkRunRecord>> {
  const localItems = readLocalList(LOCAL_BENCHMARKS_KEY, parseBenchmarkInput);
  const cleanUrl = normalizeWorkerUrl(workerUrl);
  if (!cleanUrl) {
    return {
      storageMode: 'local-storage',
      items: localItems,
      syncNotice: 'No Worker URL configured — using offline localStorage benchmarks.',
    };
  }

  try {
    const resp = await fetchWithTimeout(`${cleanUrl}/api/benchmarks`, { method: 'GET' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = (await resp.json()) as {
      storageMode?: CloudflareStorageMode;
      benchmarks?: unknown[];
    };
    const remoteItems = (Array.isArray(payload.benchmarks) ? payload.benchmarks : [])
      .map(parseBenchmarkInput)
      .filter((item): item is BenchmarkRunRecord => item !== null);
    const mergedMap = new Map<string, BenchmarkRunRecord>();
    for (const b of localItems) mergedMap.set(b.id, b);
    for (const b of remoteItems) mergedMap.set(b.id, b);
    const items = Array.from(mergedMap.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const warn = writeLocalList(LOCAL_BENCHMARKS_KEY, items);
    return {
      storageMode: payload.storageMode ?? 'ephemeral-isolate',
      items,
      syncNotice: warn ? `Synced benchmarks (local cache skipped: ${warn}).` : undefined,
    };
  } catch (err) {
    return {
      storageMode: 'local-storage',
      items: localItems,
      syncNotice: `Benchmark edge fetch unavailable (${err instanceof Error ? err.message : 'offline'}).`,
    };
  }
}

export async function saveBenchmarkWithFallback(
  workerUrl: string,
  record: Omit<BenchmarkRunRecord, 'id' | 'createdAt'>
): Promise<{
  storageMode: CloudflareStorageMode;
  benchmark: BenchmarkRunRecord;
  syncNotice?: string;
}> {
  const parsed = parseBenchmarkInput(record);
  if (!parsed) {
    throw new Error('Invalid benchmark result payload.');
  }

  const localItems = readLocalList(LOCAL_BENCHMARKS_KEY, parseBenchmarkInput);
  const cleanUrl = normalizeWorkerUrl(workerUrl);
  if (!cleanUrl) {
    const updated = [parsed, ...localItems.filter((b) => b.id !== parsed.id)];
    const warn = writeLocalList(LOCAL_BENCHMARKS_KEY, updated);
    return {
      storageMode: 'local-storage',
      benchmark: parsed,
      syncNotice: warn ? `Local cache skipped (${warn}).` : undefined,
    };
  }

  try {
    const resp = await fetchWithTimeout(`${cleanUrl}/api/benchmarks`, {
      method: 'POST',
      body: JSON.stringify(parsed),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = (await resp.json()) as {
      storageMode?: CloudflareStorageMode;
      benchmark?: unknown;
    };
    const saved = parseBenchmarkInput(payload.benchmark) ?? parsed;
    const updated = [saved, ...localItems.filter((b) => b.id !== saved.id)];
    const warn = writeLocalList(LOCAL_BENCHMARKS_KEY, updated);
    return {
      storageMode: payload.storageMode ?? 'ephemeral-isolate',
      benchmark: saved,
      syncNotice: warn ? `Saved benchmark at Edge (local cache skipped: ${warn}).` : undefined,
    };
  } catch (err) {
    const updated = [parsed, ...localItems.filter((b) => b.id !== parsed.id)];
    const warn = writeLocalList(LOCAL_BENCHMARKS_KEY, updated);
    return {
      storageMode: 'local-storage',
      benchmark: parsed,
      syncNotice: warn
        ? `Edge unreachable & localStorage error (${warn}).`
        : `Benchmark saved offline (${err instanceof Error ? err.message : 'Edge unreachable'}).`,
    };
  }
}
