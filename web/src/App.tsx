import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Cloud,
  Cpu,
  FlaskConical,
  Layers,
  LayoutGrid,
  Loader2,
  Moon,
  SlidersHorizontal,
  Sun,
  Zap,
} from 'lucide-react';
import { createDefaultWorkbenchConfig } from '../../shared/workbench';
import { getLocalHardwareCatalog } from './api/localDiagnostics';
import {
  checkWorkerHealth,
  fetchCatalog,
  fetchScenarios,
  persistWorkerUrl,
  resolveInitialWorkerUrl,
  streamAnalyze,
} from './api/workerClient';
import { FleetMatrixView } from './components/FleetMatrixView';
import { HardwareSwapperView } from './components/HardwareSwapperView';
import { JsonCustomizerDrawer } from './components/JsonCustomizerDrawer';
import { LiveCheckView } from './components/LiveCheckView';
import { PlatformMappingView } from './components/PlatformMappingView';
import { ScenarioRunnerView } from './components/ScenarioRunnerView';
import { StudioWorkbenchView } from './components/StudioWorkbenchView';
import { WorkerSettingsModal } from './components/WorkerSettingsModal';
import type {
  AnalyzeResponsePayload,
  DualVisionTelemetrySnapshot,
  HardwareCatalogPayload,
  IqReport,
  IspParamsBundle,
  LinuxTraceLog,
  ScenarioCatalogSummary,
  ScenarioId,
  SerdesConfig,
  SerdesReport,
  TraceReport,
  WorkbenchPipelineConfig,
  WorkerHealthResponse,
} from './types/diagnostics';

type AppView = 'studio' | 'scenarios' | 'platforms' | 'live' | 'swap' | 'matrix';
type ThemeMode = 'hybrid' | 'dark';

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('serdeslens.theme');
      return saved === 'dark' ? 'dark' : 'hybrid';
    } catch {
      return 'hybrid';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('serdeslens.theme', theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  const [view, setView] = useState<AppView>('studio');
  const [workbenchConfig, setWorkbenchConfig] = useState<WorkbenchPipelineConfig>(() =>
    createDefaultWorkbenchConfig()
  );
  const [liveTelemetry, setLiveTelemetry] = useState<DualVisionTelemetrySnapshot | null>(null);
  const [workerUrl, setWorkerUrl] = useState<string>(() => resolveInitialWorkerUrl());
  const [connectingWorker, setConnectingWorker] = useState<boolean>(() => Boolean(workerUrl));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inlineUrlDraft, setInlineUrlDraft] = useState(workerUrl);

  const [health, setHealth] = useState<WorkerHealthResponse | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioCatalogSummary[]>([]);
  const [catalog, setCatalog] = useState<HardwareCatalogPayload | null>(() =>
    getLocalHardwareCatalog()
  );

  const [scenarioId, setScenarioId] = useState<ScenarioId>('scenario_1_gmsl_crc_drop');
  const [customOverride, setCustomOverride] = useState<{
    serdes: SerdesConfig;
    trace: LinuxTraceLog;
    isp: IspParamsBundle;
  } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('Waiting for Cloudflare Worker...');
  const [edgeColo, setEdgeColo] = useState<string | null>(null);
  const [serdesReport, setSerdesReport] = useState<SerdesReport | null>(null);
  const [traceReport, setTraceReport] = useState<TraceReport | null>(null);
  const [iqReport, setIqReport] = useState<IqReport | null>(null);
  const [analysisResult, setAnalysisResult] = useState<AnalyzeResponsePayload | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const connectSeqRef = useRef(0);

  const runLiveStream = useCallback(
    async (
      targetUrl: string,
      targetScenarioId: ScenarioId,
      override?: { serdes: SerdesConfig; trace: LinuxTraceLog; isp: IspParamsBundle } | null
    ) => {
      if (!targetUrl) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setStreaming(true);
      setProgress(5);
      setProgressLabel('Connecting to Cloudflare Worker edge...');
      setStreamError(null);
      setSerdesReport(null);
      setTraceReport(null);
      setIqReport(null);
      setAnalysisResult(null);

      try {
        await streamAnalyze(
          targetUrl,
          override
            ? {
                scenarioId: targetScenarioId,
                serdes: override.serdes,
                trace: override.trace,
                isp: override.isp,
              }
            : { scenarioId: targetScenarioId },
          (evt) => {
            if (evt.step === 'init') {
              setProgress(evt.progress);
              setProgressLabel(evt.label);
              setEdgeColo(evt.edgeColo);
            } else if (evt.step === 'serdes') {
              setProgress(evt.progress);
              setProgressLabel(evt.label);
              setSerdesReport(evt.serdesReport);
            } else if (evt.step === 'trace') {
              setProgress(evt.progress);
              setProgressLabel(evt.label);
              setTraceReport(evt.traceReport);
            } else if (evt.step === 'iq') {
              setProgress(evt.progress);
              setProgressLabel(evt.label);
              setIqReport(evt.iqReport);
            } else if (evt.step === 'complete') {
              setProgress(100);
              setProgressLabel(evt.label);
              setAnalysisResult(evt.result);
              setEdgeColo(evt.result.edgeColo);
            } else if (evt.step === 'error') {
              setStreamError(evt.error);
            }
          },
          controller.signal
        );
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setStreamError(err instanceof Error ? err.message : 'Live stream interrupted');
          setProgressLabel('Check interrupted — check Cloudflare Worker connection');
        }
      } finally {
        if (abortRef.current === controller) {
          setStreaming(false);
        }
      }
    },
    []
  );

  const connectWorker = useCallback(
    async (rawUrl: string, persistChoice = true) => {
      const seq = ++connectSeqRef.current;
      const normalized = persistChoice ? persistWorkerUrl(rawUrl) : rawUrl.trim().replace(/\/+$/, '');
      setWorkerUrl(normalized);
      setInlineUrlDraft(normalized);
      if (!normalized) {
        abortRef.current?.abort();
        setConnectingWorker(false);
        setHealth(null);
        setConnectionError('Enter a Cloudflare Worker URL to run live checks.');
        return;
      }

      setConnectingWorker(true);
      try {
        setConnectionError(null);
        const [h, scList, cat] = await Promise.all([
          checkWorkerHealth(normalized),
          fetchScenarios(normalized),
          fetchCatalog(normalized),
        ]);
        if (seq !== connectSeqRef.current) return;
        setHealth(h);
        setScenarios(scList);
        setCatalog(cat);
        setEdgeColo(h.edgeColo);
        void runLiveStream(normalized, scenarioId, customOverride);
      } catch (err) {
        if (seq !== connectSeqRef.current) return;
        setHealth(null);
        setConnectionError(
          err instanceof Error ? err.message : 'Unable to reach Cloudflare Worker.'
        );
      } finally {
        if (seq === connectSeqRef.current) {
          setConnectingWorker(false);
        }
      }
    },
    [scenarioId, customOverride, runLiveStream]
  );

  useEffect(() => {
    if (workerUrl) {
      void connectWorker(workerUrl, false);
    }
    return () => abortRef.current?.abort();
    // Initial mount bootstrap only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectScenario = (nextId: ScenarioId) => {
    setScenarioId(nextId);
    setCustomOverride(null);
    setView('live');
    void runLiveStream(workerUrl, nextId, null);
  };

  const activeConfigs = customOverride ?? analysisResult?.configs;
  const activeScenarioSummary = scenarios.find((s) => s.id === scenarioId);

  return (
    <div className="surface-canvas min-h-screen">
      {/* Dark Header Anchor */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-900 text-slate-100 shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-white sm:text-base">
                  SerDesLens
                </h1>
                <span className="rounded-full border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                  Edge Diagnostics
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Automotive Camera Bring-Up · Live SSE Streaming via Cloudflare Workers
              </p>
            </div>
          </div>

          {/* Top Navigation Views */}
          <nav className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-800/90 p-1">
            {(
              [
                { id: 'studio', label: 'Dual-Vision Studio', icon: Cpu },
                { id: 'scenarios', label: 'Scenario Runner', icon: FlaskConical },
                { id: 'platforms', label: 'AUTOSAR / Android / QNX', icon: Layers },
                { id: 'live', label: 'Edge Triage', icon: Zap },
                { id: 'swap', label: 'Swapper', icon: SlidersHorizontal },
                { id: 'matrix', label: 'Matrix', icon: LayoutGrid },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = view === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setView(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-700/70 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Edge Status & Theme Toggle */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                health?.ok
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : connectingWorker
                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              }`}
            >
              {connectingWorker && !health?.ok ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Cloud className="h-3.5 w-3.5" />
              )}
              {health?.ok
                ? `Cloudflare Edge · ${health.edgeColo}`
                : connectingWorker
                  ? 'Connecting Edge...'
                  : 'Connect Cloudflare Worker'}
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'hybrid' ? 'dark' : 'hybrid'))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-slate-700"
              title="Toggle Hybrid Daylight / Dark Bench Theme"
            >
              {theme === 'hybrid' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>Daylight</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-sky-400" />
                  <span>Dark</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {view === 'studio' && (
          <StudioWorkbenchView
            config={workbenchConfig}
            onChangeConfig={setWorkbenchConfig}
            onTelemetryUpdate={setLiveTelemetry}
            workerUrl={workerUrl}
          />
        )}

        {view === 'scenarios' && (
          <ScenarioRunnerView
            workerUrl={workerUrl}
            onApplyConfigToStudio={(nextCfg) => {
              setWorkbenchConfig(nextCfg);
              setView('studio');
            }}
          />
        )}

        {view === 'platforms' && (
          <PlatformMappingView config={workbenchConfig} liveTelemetry={liveTelemetry} />
        )}

        {(view === 'live' || view === 'swap' || view === 'matrix') && !health?.ok && connectingWorker ? (
          <section className="surface-card mx-auto max-w-xl rounded-2xl p-8 text-center shadow-sm">
            <div className="pill-accent mx-auto flex h-12 w-12 items-center justify-center rounded-2xl">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-[var(--text-primary)]">
              Connecting to Cloudflare Edge...
            </h2>
            <p className="mt-2 font-mono text-xs text-[var(--text-secondary)]">
              {workerUrl}
            </p>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Loading camera bench catalog and hardware combinations from the live Worker API.
            </p>
          </section>
        ) : (view === 'live' || view === 'swap' || view === 'matrix') && !health?.ok ? (
          <section className="surface-card mx-auto max-w-2xl rounded-2xl p-6 text-center shadow-sm">
            <div className="pill-accent mx-auto flex h-12 w-12 items-center justify-center rounded-2xl">
              <Cloud className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-[var(--text-primary)]">
              Connect Your Cloudflare Worker Backend
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
              Dual-Vision Studio, Scenario Runner, and Platform Mapping run offline in Web Workers + WASM. Connect your local Worker (<code>http://127.0.0.1:8787</code>) or deployed <code>workers.dev</code> URL for Edge SSE Triage and Workers AI.
            </p>

            {connectionError && (
              <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-600 dark:text-amber-300">
                {connectionError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void connectWorker(inlineUrlDraft);
              }}
              className="mt-5 flex flex-col gap-2 sm:flex-row"
            >
              <input
                type="url"
                value={inlineUrlDraft}
                onChange={(e) => setInlineUrlDraft(e.target.value)}
                placeholder="https://serdes-isp-api.<your-subdomain>.workers.dev"
                className="theme-input flex-1 rounded-xl px-3.5 py-2.5 font-mono text-xs"
                required
              />
              <button
                type="submit"
                className="rounded-xl bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-sky-700"
              >
                Connect Edge API
              </button>
            </form>

            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="text-xs font-medium text-sky-500 hover:underline"
              >
                View Worker Setup & Deploy Commands
              </button>
            </div>
          </section>
        ) : (view === 'live' || view === 'swap' || view === 'matrix') ? (
          <>
            {view === 'live' && (
              <LiveCheckView
                workerUrl={workerUrl}
                scenarios={scenarios}
                activeScenarioId={scenarioId}
                onSelectScenario={handleSelectScenario}
                onRunCheck={(override) =>
                  void runLiveStream(workerUrl, scenarioId, override ?? customOverride)
                }
                onOpenJsonDrawer={() => setDrawerOpen(true)}
                onOpenSwapper={(id) => {
                  setScenarioId(id);
                  setView('swap');
                }}
                isCustomized={Boolean(customOverride)}
                streaming={streaming}
                progress={progress}
                progressLabel={progressLabel}
                edgeColo={edgeColo}
                serdesReport={serdesReport}
                traceReport={traceReport}
                iqReport={iqReport}
                analysisResult={analysisResult}
                streamError={streamError}
              />
            )}

            {view === 'swap' && (
              <HardwareSwapperView
                workerUrl={workerUrl}
                scenarios={scenarios}
                catalog={catalog}
                initialScenarioId={scenarioId}
                onInspectScenario={handleSelectScenario}
              />
            )}

            {view === 'matrix' && (
              <FleetMatrixView
                workerUrl={workerUrl}
                onInspectScenario={handleSelectScenario}
              />
            )}
          </>
        ) : null}
      </main>

      <WorkerSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        workerUrl={workerUrl}
        health={health}
        error={connectionError}
        onSaveUrl={connectWorker}
      />

      {activeConfigs && (
        <JsonCustomizerDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          scenarioLabel={activeScenarioSummary?.label ?? scenarioId}
          isCustomized={Boolean(customOverride)}
          serdes={activeConfigs.serdes}
          trace={activeConfigs.trace}
          isp={activeConfigs.isp}
          onApply={(next) => {
            setCustomOverride(next);
            void runLiveStream(workerUrl, scenarioId, next);
          }}
          onReset={() => {
            setCustomOverride(null);
            void runLiveStream(workerUrl, scenarioId, null);
          }}
        />
      )}
    </div>
  );
}

export default App;
