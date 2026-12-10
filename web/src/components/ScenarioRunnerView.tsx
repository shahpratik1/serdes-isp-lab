import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  Play,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { WORKBENCH_SCENARIOS } from '../../../shared/engine/scenarioRunner';
import { parseSavedPresetInput } from '../../../shared/presets';
import {
  WORKBENCH_PROXY_HEIGHT,
  WORKBENCH_PROXY_WIDTH,
  type BenchmarkRunRecord,
  type CloudflareStorageMode,
  type SavedPresetRecord,
  type ScenarioRunResult,
  type WorkbenchPipelineConfig,
  type WorkbenchScenarioCase,
} from '../../../shared/workbench';
import {
  deletePresetWithFallback,
  listBenchmarksWithFallback,
  listPresetsWithFallback,
  saveBenchmarkWithFallback,
  savePresetWithFallback,
} from '../api/presetStorageClient';
import { WasmPipelineWorkerClient } from '../workers/pipelineClient';

interface ScenarioRunnerViewProps {
  workerUrl: string;
  onApplyConfigToStudio: (config: WorkbenchPipelineConfig) => void;
}

const MAX_JSON_UPLOAD_BYTES = 2 * 1024 * 1024;

export function ScenarioRunnerView({
  workerUrl,
  onApplyConfigToStudio,
}: ScenarioRunnerViewProps) {
  const [results, setResults] = useState<Record<string, ScenarioRunResult>>({});
  const [runningId, setRunningId] = useState<string | null>(null);
  const [runnerError, setRunnerError] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<CloudflareStorageMode>('local-storage');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [presets, setPresets] = useState<SavedPresetRecord[]>([]);
  const [benchmarks, setBenchmarks] = useState<BenchmarkRunRecord[]>([]);

  const workerRef = useRef<WasmPipelineWorkerClient | null>(null);
  const mountedRef = useRef(true);
  const [ready, setReady] = useState(false);

  const refreshCloudData = useCallback(async () => {
    try {
      const [pRes, bRes] = await Promise.all([
        listPresetsWithFallback(workerUrl),
        listBenchmarksWithFallback(workerUrl),
      ]);
      if (!mountedRef.current) return;
      setPresets(pRes.items);
      setBenchmarks(bRes.items);
      setStorageMode(pRes.storageMode);
      setSyncNotice(pRes.syncNotice ?? bRes.syncNotice ?? null);
    } catch (err) {
      if (!mountedRef.current) return;
      setRunnerError(err instanceof Error ? err.message : 'Failed to refresh presets/benchmarks');
    }
  }, [workerUrl]);

  useEffect(() => {
    mountedRef.current = true;
    void refreshCloudData();
    return () => {
      mountedRef.current = false;
    };
  }, [refreshCloudData]);

  useEffect(() => {
    let cancelled = false;
    const client = new WasmPipelineWorkerClient(WORKBENCH_PROXY_WIDTH, WORKBENCH_PROXY_HEIGHT, 2);
    workerRef.current = client;
    void client
      .init(
        (evt) => {
          client.releaseSlot(evt.buffer);
        },
        (err) => {
          if (!cancelled) setRunnerError(err);
        }
      )
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setRunnerError(err instanceof Error ? err.message : 'WASM Scenario Runner failed');
        }
      });

    return () => {
      cancelled = true;
      client.dispose();
      workerRef.current = null;
    };
  }, []);

  const executeScenarioOnly = async (sc: WorkbenchScenarioCase): Promise<ScenarioRunResult | null> => {
    if (!workerRef.current || !ready) return null;
    const { result } = await workerRef.current.runScenario(sc);
    if (!mountedRef.current) return null;
    setResults((prev) => ({ ...prev, [sc.id]: result }));
    const benchSave = await saveBenchmarkWithFallback(workerUrl, {
      presetName: sc.title,
      scenarioId: sc.id,
      passed: result.passed,
      dropRatePct: result.dropRatePct,
      p95LatencyMs: result.p95LatencyMs,
      boxStabilityPct: result.avgBoxStabilityPct,
      edgeMtf50: result.avgEdgeMtf50,
      report: result,
    });
    if (mountedRef.current) {
      setStorageMode(benchSave.storageMode);
      if (benchSave.syncNotice) setSyncNotice(benchSave.syncNotice);
    }
    return result;
  };

  const runOneScenario = async (sc: WorkbenchScenarioCase) => {
    setRunningId(sc.id);
    setRunnerError(null);
    try {
      await executeScenarioOnly(sc);
      await refreshCloudData();
    } catch (err) {
      if (mountedRef.current) {
        setRunnerError(err instanceof Error ? err.message : 'Scenario execution failed');
      }
    } finally {
      if (mountedRef.current) setRunningId(null);
    }
  };

  const runAllScenariosSuite = async () => {
    setRunnerError(null);
    try {
      for (const sc of WORKBENCH_SCENARIOS) {
        if (!mountedRef.current) break;
        setRunningId(sc.id);
        await executeScenarioOnly(sc);
      }
      await refreshCloudData();
    } catch (err) {
      if (mountedRef.current) {
        setRunnerError(err instanceof Error ? err.message : 'Scenario suite run failed');
      }
    } finally {
      if (mountedRef.current) setRunningId(null);
    }
  };

  const handleExportPresetsJson = () => {
    const blob = new Blob([JSON.stringify({ presets, benchmarks }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'serdeslens_scenarios_and_presets.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportPresetJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_JSON_UPLOAD_BYTES) {
      setRunnerError('Imported JSON file must be 2 MB or smaller.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const list = Array.isArray(parsed)
        ? parsed.slice(0, 32)
        : isPresetBundle(parsed)
          ? parsed.presets.slice(0, 32)
          : [parsed];
      let importedCount = 0;
      let skippedCount = 0;
      for (const item of list) {
        const clean = parseSavedPresetInput(item);
        if (clean) {
          await savePresetWithFallback(workerUrl, clean);
          importedCount += 1;
        } else {
          skippedCount += 1;
        }
      }
      if (importedCount === 0) {
        setRunnerError('No valid preset objects found in uploaded JSON.');
      } else {
        setRunnerError(null);
        setSyncNotice(
          `Imported ${importedCount} preset(s)${skippedCount > 0 ? ` (${skippedCount} invalid skipped)` : ''}.`
        );
      }
      await refreshCloudData();
    } catch (err) {
      setRunnerError(err instanceof Error ? err.message : 'Failed to parse preset JSON');
    }
  };

  const handleDeletePreset = async (id: string) => {
    try {
      const res = await deletePresetWithFallback(workerUrl, id);
      if (res.syncNotice) setSyncNotice(res.syncNotice);
      await refreshCloudData();
    } catch (err) {
      setRunnerError(err instanceof Error ? err.message : 'Failed to delete preset');
    }
  };

  return (
    <div className="space-y-4">
      <section className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 shadow-sm">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Deterministic Scenario & Test-Case Runner (WASM + Edge Storage)
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Executes seeded multi-frame SerDes + ISP + Dual-Vision assertions in WASM Web Workers
            and syncs presets/benchmarks with Cloudflare KV or offline localStorage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="pill-accent inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-[11px] font-semibold">
            <Cloud className="h-3.5 w-3.5" />
            Storage: {storageMode}
          </span>
          <button
            type="button"
            disabled={!ready || runningId !== null}
            onClick={() => void runAllScenariosSuite()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {runningId ? 'Running...' : 'Run All 4 Edge Scenarios'}
          </button>
          <button
            type="button"
            onClick={handleExportPresetsJson}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium hover:bg-[var(--bg-subtle)]"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium hover:bg-[var(--bg-subtle)]">
            <Upload className="h-3.5 w-3.5" />
            Import Preset
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleImportPresetJson(e)}
            />
          </label>
        </div>
      </section>

      {syncNotice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-600 dark:text-amber-300">
          {syncNotice}
        </div>
      )}
      {runnerError && (
        <div className="pill-crit rounded-xl px-4 py-2 text-xs">{runnerError}</div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {WORKBENCH_SCENARIOS.map((sc) => {
          const res = results[sc.id];
          return (
            <div key={sc.id} className="surface-card space-y-3 rounded-2xl p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-sky-500">
                    {sc.category} · {sc.frameCount} frames
                  </span>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">{sc.title}</h3>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">{sc.description}</p>
                </div>
                {res ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                      res.passed ? 'pill-ok' : 'pill-crit'
                    }`}
                  >
                    {res.passed ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    {res.passed ? 'PASS' : 'FAIL'}
                  </span>
                ) : (
                  <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-[10px]">
                    Not Run
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!ready || runningId !== null}
                  onClick={() => void runOneScenario(sc)}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  Run Scenario Assertions
                </button>
                <button
                  type="button"
                  onClick={() => onApplyConfigToStudio(sc.config)}
                  className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                >
                  Open in Studio Workbench →
                </button>
              </div>

              {res && (
                <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-2.5 py-1.5">Assertion</th>
                        <th className="px-2.5 py-1.5">Observed</th>
                        <th className="px-2.5 py-1.5">Gate</th>
                        <th className="px-2.5 py-1.5">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {res.assertions.map((a) => (
                        <tr key={a.key}>
                          <td className="px-2.5 py-1.5 font-medium">{a.label}</td>
                          <td className="px-2.5 py-1.5 font-mono">{a.observed}</td>
                          <td className="px-2.5 py-1.5 font-mono text-[var(--text-secondary)]">
                            {a.expected}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono font-bold">
                            <span className={a.passed ? 'text-emerald-500' : 'text-rose-500'}>
                              {a.passed ? 'PASS' : 'FAIL'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="surface-card rounded-2xl p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Saved Camera Presets ({presets.length})
            </h3>
            <button
              type="button"
              onClick={() => void refreshCloudData()}
              className="inline-flex items-center gap-1 text-xs text-sky-500 hover:underline"
            >
              <RefreshCw className="h-3 w-3" />
              Sync
            </button>
          </div>
          {presets.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Save any configuration from Studio Workbench to persist it to Cloudflare KV / localStorage.
            </p>
          ) : (
            <div className="space-y-2">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{p.name}</div>
                    <div className="font-mono text-[10px] text-[var(--text-secondary)]">
                      {p.config.imager.imagerId} · {p.config.serdes.protocol} ·{' '}
                      {p.config.imager.sceneId}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onApplyConfigToStudio(p.config)}
                      className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePreset(p.id)}
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10"
                      aria-label={`Delete preset ${p.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="surface-card rounded-2xl p-4 shadow-sm">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Recent Scenario Benchmark Runs ({benchmarks.length})
          </h3>
          {benchmarks.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Run any scenario above to record deterministic pass/fail benchmarks here.
            </p>
          ) : (
            <div className="space-y-2">
              {benchmarks.slice(0, 8).map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{b.presetName}</div>
                    <div className="font-mono text-[10px] text-[var(--text-secondary)]">
                      Drops {b.dropRatePct}% · P95 {b.p95LatencyMs}ms · Stab {b.boxStabilityPct}% · MTF {b.edgeMtf50}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                      b.passed ? 'pill-ok' : 'pill-crit'
                    }`}
                  >
                    {b.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function isPresetBundle(v: unknown): v is { presets: unknown[] } {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    Array.isArray((v as { presets?: unknown[] }).presets)
  );
}
