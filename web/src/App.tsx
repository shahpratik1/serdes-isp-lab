import { useCallback, useState } from 'react';
import {
  Activity,
  BookOpen,
  Layers,
  Zap,
  Camera,
  Link,
  Settings,
  Cpu,
  Film,
} from 'lucide-react';
import { PipelineWizard } from './components/PipelineWizard';
import { SimulateView } from './components/SimulateView';
import { ResultsView } from './components/ResultsView';
import { DocsView } from './components/DocsView';
import type { TwinResult } from './api/twinClient';

type StudioView = 'pipeline' | 'simulate' | 'results' | 'docs';

export function App() {
  const [view, setView] = useState<StudioView>('pipeline');
  const [twinResult, setTwinResult] = useState<TwinResult | null>(null);

  const handleAnalyse = useCallback((result: TwinResult) => {
    setTwinResult(result);
    setView('results');
  }, []);
  const handleResultChange = useCallback((result: TwinResult | null) => {
    setTwinResult(result);
  }, []);

  const navItems: { id: StudioView; label: string; icon: React.ElementType }[] = [
    { id: 'pipeline', label: 'Pipeline', icon: Film },
    { id: 'simulate', label: 'Simulate', icon: Zap },
    { id: 'results', label: 'Results', icon: Activity },
    { id: 'docs', label: 'Docs', icon: BookOpen },
  ];

  const PIPELINE_STAGES: { id: string; label: string; icon: React.ElementType; desc: string }[] = [
    { id: 'lens', label: 'Lens', icon: Camera, desc: 'Optics & Focus' },
    { id: 'imager', label: 'Image Sensor', icon: Zap, desc: 'Photon to Electron' },
    { id: 'serializer', label: 'Serializer', icon: Layers, desc: 'Parallel to Serial' },
    { id: 'link', label: 'SerDes Link', icon: Link, desc: 'GMSL / FPD-Link / ASA-ML' },
    { id: 'deserializer', label: 'Deserializer', icon: Layers, desc: 'Serial to Parallel' },
    { id: 'soc_capture', label: 'SoC CSI-2', icon: Cpu, desc: 'MIPI CSI-2 Receiver' },
    { id: 'isp', label: 'ISP Pipeline', icon: Settings, desc: 'Image Processing' },
  ];

  return (
    <div className="surface-canvas min-h-screen">
      <header className="sticky top-0 z-30 border-b border-border-muted bg-surface/95 backdrop-blur text-primary shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-primary sm:text-base">
                SerDesLens
              </h1>
              <p className="text-[11px] text-muted">
                Camera Bring-Up · SerDes · ISP · Diagnostics — Simulated
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-lg border border-border-muted bg-surface-alt p-1">
            {navItems.map((tab) => {
              const Icon = tab.icon;
              const active = view === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setView(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-muted hover:text-primary hover:bg-surface'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="text-[10px] text-faint font-mono uppercase tracking-wider">
            Studio · Single UI
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Camera Pipeline Flow Chain */}
        <section className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider">
              Camera Pipeline Flow Chain
            </h3>
            <p className="text-[10px] text-muted">
              Light → Lens → Sensor → SerDes → CSI-2 → ISP → Analysis
            </p>
          </div>
          <div className="flex items-center gap-1 overflow-x-auto pb-4">
            {PIPELINE_STAGES.map((stage, i) => (
              <div
                key={stage.id}
                className={`flex flex-col items-center gap-1.5 ${
                  i < PIPELINE_STAGES.length - 1 ? 'flex-shrink-0' : ''
                }`}
              >
                <div className={`flex items-center justify-center w-10 h-10 rounded-full border ${
                  view === 'simulate'
                    ? 'border-blue-500 bg-blue-500/10 text-blue-600'
                    : 'border-border-muted bg-surface text-muted'
                }`}>
                  <stage.icon className="h-4 w-4" />
                </div>
                <span className="text-[10px] font-mono font-medium text-muted">
                  {stage.label}
                </span>
                <span className="text-[9px] text-faint font-mono">
                  {stage.desc}
                </span>
                {i < PIPELINE_STAGES.length - 1 && (
                  <div className="w-3 h-0.5 bg-border-muted mx-1 mt-4" />
                )}
              </div>
            ))}
          </div>
        </section>

        <div hidden={view !== 'pipeline'}>
          <PipelineWizard activeResult={twinResult} onAnalyse={handleAnalyse} />
        </div>
        <div hidden={view !== 'simulate'}>
          <SimulateView
            activeResult={twinResult}
            onAnalyse={handleAnalyse}
            onResultChange={handleResultChange}
          />
        </div>
        <div hidden={view !== 'results'}>
          <ResultsView result={twinResult} onResultChange={handleResultChange} />
        </div>
        <div hidden={view !== 'docs'}>
          <DocsView />
        </div>
      </main>

      <footer className="border-t border-border-muted bg-surface px-4 py-4 text-[10px] text-muted">
        <div className="mx-auto max-w-7xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span>
            All Twin data is simulation output. Not real hardware measurement.
          </span>
          <span className="flex items-center gap-1">
            <Layers className="h-3 w-3" /> One source · one contract · one UI
          </span>
        </div>
      </footer>
    </div>
  );
}

export default App;
