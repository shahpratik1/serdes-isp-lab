import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCode2,
  Play,
  SlidersHorizontal,
  Zap,
  Settings,
  Image as ImageIcon,
  Layout,
  BarChart3,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import type { ImagerSpec, TwinConfig, TwinPreset, TwinResult } from '../api/twinClient';
import {
  exportTwinBundle,
  exportTwinMarkdownBrief,
  exportTwinPerfettoTrace,
  applyAllTwinRecommendations,
  getImagers,
  listTwinPresets,
  runTwinSimulation,
  twinLatencyBudget,
  twinPerfettoEvents,
  twinRecommendations,
} from '../api/twinClient';
import { MetricTile, StatusBadge } from './StatusBadge';

const SIMULATED_BANNER =
  'SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. No measurements come from real hardware or any employer.';

interface SimulateViewProps {
  activeResult: TwinResult | null;
  onAnalyse: (result: TwinResult) => void;
  onResultChange: (result: TwinResult | null) => void;
}

export const SimulateView: React.FC<SimulateViewProps> = ({
  activeResult,
  onAnalyse,
  onResultChange,
}) => {
  const [presets, setPresets] = useState<TwinPreset[]>([]);
  const [imagers, setImagers] = useState<ImagerSpec[]>([]);
  const [presetId, setPresetId] = useState<string>(
    () => localStorage.getItem('serdeslens.lastPreset') || 'healthy_d65'
  );
  const [overrides, setOverrides] = useState<Partial<TwinConfig>>(
    () => {
      try {
        const saved = localStorage.getItem('serdeslens.overrides');
        return saved ? JSON.parse(saved) : {};
      } catch {
        return {};
      }
    }
  );

  // Persist overrides to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem('serdeslens.overrides', JSON.stringify(overrides));
  }, [overrides]);
  useEffect(() => {
    localStorage.setItem('serdeslens.lastPreset', presetId);
  }, [presetId]);
  const [result, setResult] = useState<TwinResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'results' | 'engineering'>('results');

  const preset = presets.find((p) => p.id === presetId);

  const handleRun = useCallback(() => {
    if (!preset) return;
    setRunning(true);
    setError(null);
    try {
      const next = runTwinSimulation(presetId, {
        scenarioId: presetId,
        ...overrides,
      });
      setResult(next);
      onResultChange(next);
      // Do not auto-navigate — stay in Simulate view and show results inline
      // Use onAnalyse only when user explicitly clicks "Analyse This Run"
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setRunning(false);
    }
  }, [preset, presetId, overrides, onResultChange]);

  const handleApplyRecommendation = useCallback(() => {
    if (!result || result.recommendations.length === 0) return;
    setRunning(true);
    setError(null);
    try {
      const next = applyAllTwinRecommendations(result);
      setOverrides(next.config);
      setResult(next);
      onAnalyse(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setRunning(false);
    }
  }, [result, onAnalyse]);

  const handleResetOverrides = useCallback(() => {
    setOverrides({});
    localStorage.removeItem('serdeslens.overrides');
    if (preset) {
      try {
        const next = runTwinSimulation(presetId, { scenarioId: presetId });
        setResult(next);
        onAnalyse(next);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Simulation failed');
      }
    }
  }, [preset, presetId, onAnalyse]);

  const handleExport = (kind: 'bundle' | 'brief' | 'perfetto') => {
    if (!result) return;
    let text: string;
    let fileName: string;
    let mime: string;
    if (kind === 'bundle') {
      text = exportTwinBundle(result);
      fileName = `${result.config.scenarioId}_bundle.json`;
      mime = 'application/json';
    } else if (kind === 'brief') {
      text = exportTwinMarkdownBrief(result);
      fileName = `${result.config.scenarioId}_escalation_brief.md`;
      mime = 'text/markdown';
    } else {
      text = exportTwinPerfettoTrace(result);
      fileName = `${result.config.scenarioId}_perfetto_trace.json`;
      mime = 'application/json';
    }
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  React.useEffect(() => {
    setPresets(listTwinPresets());
    setImagers(getImagers());
  }, []);
  useEffect(() => {
    if (!activeResult) return;
    setResult(activeResult);
    setOverrides(activeResult.config);
    if (presets.some((item) => item.id === activeResult.config.scenarioId)) {
      setPresetId(activeResult.config.scenarioId);
    }
  }, [activeResult, presets]);

  if (!preset) return null;

  const dropped = result?.frames.filter((f: { dropped: boolean }) => f.dropped).length ?? 0;
  const budget = result ? twinLatencyBudget(result) : [];
  const perfetto = result ? twinPerfettoEvents(result) : [];
  const recommendations = result ? twinRecommendations(result) : [];

  return (
    <div className="space-y-6">
      {/* Simulated data banner */}
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-700">
        {SIMULATED_BANNER}
      </div>

      {/* Preset selection */}
      <section className="surface-card rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-primary">Simulate — Virtual Camera ECU</h2>
            <p className="text-muted text-sm">
              Choose a Twin preset and adjust sensor, link, and ISP parameters. All values are
              simulation output.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-muted uppercase tracking-wider">
              Twin source: @serdeslens/twin
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPresetId(p.id);
                setOverrides({});
                setResult(null);
                onResultChange(null);
                localStorage.setItem('serdeslens.lastPreset', p.id);
                localStorage.removeItem('serdeslens.overrides');
              }}
              className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition ${
                presetId === p.id
                  ? 'border-sky-500 bg-sky-500/10'
                  : 'border-border-muted bg-surface hover:border-border-strong'
              }`}
            >
              <div className="flex items-center gap-2">
                {presetId === p.id ? (
                  <CheckCircle2 className="h-4 w-4 text-sky-500" />
                ) : (
                  <Zap className="h-4 w-4 text-faint" />
                )}
                <span className="font-semibold text-sm">{p.label}</span>
              </div>
              <p className="text-[11px] text-muted">
                {imagers.find((i) => i.id === p.imagerId)?.label ?? p.imagerId} ·
                {p.serdesProtocol} · {p.illuminant} · gain {p.analogueGain}x
              </p>
              <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                p.fault === 'none' ? 'bg-ok-soft text-ok' : 'bg-crit-soft text-crit'
              }`}>
                {p.fault}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Parameter overrides */}
      <section className="surface-card rounded-xl p-5">
        <h3 className="text-sm font-semibold text-primary mb-4 flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4" /> Parameter Overrides
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">Imager</label>
            <select
              value={(overrides.imagerId ?? preset.imagerId) as string}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, imagerId: e.target.value as string }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            >
              {imagers.map((img) => (
                <option key={img.id} value={img.id}>
                  {img.label} ({img.part})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">SerDes Protocol</label>
            <select
              value={(overrides.serdesProtocol ?? preset.serdesProtocol) as string}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, serdesProtocol: e.target.value as TwinConfig['serdesProtocol'] }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            >
              <option value="GMSL2">GMSL2</option>
              <option value="GMSL3">GMSL3</option>
              <option value="FPD-Link III">FPD-Link III</option>
              <option value="FPD-Link IV">FPD-Link IV</option>
              <option value="ASA-ML">ASA-ML</option>
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">Illuminant</label>
            <select
              value={(overrides.illuminant ?? preset.illuminant) as string}
              onChange={(e) =>
                setOverrides((o: Partial<TwinConfig>) => ({
                  ...o,
                  illuminant: e.target.value as TwinConfig['illuminant'],
                }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            >
              <option value="D65">D65 daylight</option>
              <option value="A">Illuminant A (tungsten)</option>
              <option value="CWF">CWF fluorescent</option>
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">Brightness</label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="1"
              value={Number(overrides.brightness ?? preset.brightness)}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, brightness: Number(e.target.value) }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">Analogue Gain</label>
            <input
              type="number"
              step="0.5"
              min="1"
              max="16"
              value={Number(overrides.analogueGain ?? preset.analogueGain)}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, analogueGain: Number(e.target.value) }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">ISP Tuning</label>
            <select
              value={(overrides.ispTuning ?? preset.ispTuning) as string}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, ispTuning: e.target.value as TwinConfig['ispTuning'] }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            >
              <option value="baseline">baseline</option>
              <option value="tuned">tuned</option>
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">Temperature (°C)</label>
            <input
              type="number"
              step="0.5"
              value={Number(overrides.temperatureC ?? preset.temperatureC)}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, temperatureC: Number(e.target.value) }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">Frames</label>
            <input
              type="number"
              step="10"
              min="10"
              max="600"
              value={Number(overrides.frameCount ?? 120)}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, frameCount: Number(e.target.value) }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">SerDes Rate (Mbps)</label>
            <input
              type="number"
              step="500"
              value={Number(overrides.serdesLinkRateMbps ?? 6000)}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, serdesLinkRateMbps: Number(e.target.value) }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">CSI Lanes</label>
            <select
              value={String(overrides.csiLanes ?? 4)}
              onChange={(e) => setOverrides((o) => ({ ...o, csiLanes: Number(e.target.value) }))}
              className="theme-input rounded-xl px-3 py-2 text-sm"
            >
              <option value="2">2 lanes</option>
              <option value="4">4 lanes</option>
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs text-muted uppercase tracking-wider">Fault Injection</label>
            <select
              value={overrides.fault ?? preset.fault}
              onChange={(e) =>
                setOverrides((o) => ({ ...o, fault: e.target.value as TwinConfig['fault'] }))
              }
              className="theme-input rounded-xl px-3 py-2 text-sm"
            >
              <option value="none">None</option>
              <option value="crc_drop">SerDes CRC drop</option>
              <option value="dma_starvation">V4L2 DMA-BUF starvation</option>
              <option value="awb_regression">ISP AWB regression</option>
              <option value="link_margin">SerDes link margin</option>
              <option value="vc_collision">CSI-2 VC collision</option>
            </select>
          </div>
        </div>

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            className="flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-xs font-semibold text-white transition disabled:opacity-50 disabled:cursor-not-allowed hover:bg-sky-700"
          >
            {running ? (
              <>
                <Clock className="h-4 w-4 animate-spin" /> Running simulation...
              </>
            ) : (
              <>
                <Play className="h-4 w-4" /> Run Twin Simulation
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleApplyRecommendation}
            disabled={running || recommendations.length === 0}
            className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white transition disabled:opacity-50 disabled:cursor-not-allowed hover:bg-emerald-700"
          >
            <Settings className="h-4 w-4" /> Apply Recommendations
          </button>
          <button
            type="button"
            onClick={handleResetOverrides}
            disabled={running}
            className="flex items-center gap-2 rounded-xl border px-5 py-2.5 text-xs font-semibold text-muted transition disabled:opacity-50 hover:bg-surface-alt"
          >
            <RefreshCw className="h-4 w-4" /> Reset to Defaults
          </button>
          {error && (
            <span className="text-xs text-crit">{error}</span>
          )}
        </div>
      </section>

      {/* Results */}
      {result && (
        <section className="surface-card rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4" />
              <h3 className="text-sm font-semibold text-primary">
                Simulation Results — {result.config.scenarioId}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('results')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
                  activeTab === 'results'
                    ? 'bg-sky-500/10 text-sky-600 border border-sky-500/20'
                    : 'text-muted hover:text-primary hover:bg-surface-alt'
                }`}
              >
                Results
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('engineering')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${
                  activeTab === 'engineering'
                    ? 'bg-sky-500/10 text-sky-600 border border-sky-500/20'
                    : 'text-muted hover:text-primary hover:bg-surface-alt'
                }`}
              >
                Engineering Deep Dive
              </button>
            </div>
          </div>

          {activeTab === 'results' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <MetricTile
                  label="Overall Status"
                  value={result.overallStatus}
                  status={result.overallStatus as any}
                />
                <MetricTile label="DTC Codes" value={result.dtc.length.toString()} />
                <MetricTile
                  label="Frames Dropped"
                  value={dropped.toString()}
                  subvalue={`${result.frames.length} total`}
                />
                <MetricTile
                  label="Link Margin"
                  value={`${result.linkHealth.linkMarginDb} dB`}
                  subvalue={result.linkHealth.linkLocked ? 'Link locked' : 'Link unlocked'}
                />
                <MetricTile
                  label="Bandwidth Util"
                  value={`${result.linkHealth.bandwidthUtilizationPct}%`}
                  subvalue={`${result.linkHealth.requiredBandwidthMbps} Mbps required`}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                <div className="space-y-4">
                  <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                    Link Health
                  </h4>
                  <div className="space-y-2 text-xs font-mono">
                    <div className="flex justify-between">
                      <span className="text-muted">Temperature</span>
                      <span>{result.linkHealth.temperatureC}°C</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Required Bandwidth</span>
                      <span>{result.linkHealth.requiredBandwidthMbps} Mbps</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Utilization</span>
                      <span>{result.linkHealth.bandwidthUtilizationPct}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">AEQ Locked</span>
                      <span>{result.linkHealth.aeqLocked ? 'Yes' : 'No'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">AEQ Oscillation</span>
                      <span>{result.linkHealth.aeqOscillation ? 'Yes' : 'No'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">AEQ Retrains</span>
                      <span>{result.linkHealth.aeqRetrainCount}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">CRC Errors</span>
                      <span>{result.linkHealth.crcErrors}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">ECC Errors</span>
                      <span>{result.linkHealth.eccErrors}</span>
                    </div>
                  </div>
                </div>
                <div className="space-y-4">
                  <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                    ISP Metrics
                  </h4>
                  <div className="space-y-2 text-xs font-mono">
                    <div className="flex justify-between">
                      <span className="text-muted">Highlight Clipping</span>
                      <span>{result.isp.highlightClippingPct}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Shadow Noise Floor</span>
                      <span>{result.isp.shadowNoiseFloorDb} dB</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">AWB Delta-E</span>
                      <span>{result.isp.awbDeltaE}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Edge MTF50</span>
                      <span>{result.isp.edgeMt50} cy/px</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Payload Bytes/Frame</span>
                      <span>{result.isp.payloadBytesPerFrame}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">ISP Latency</span>
                      <span>{result.isp.ispLatencyMs} ms</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                  Latency Budget
                </h4>
                <div className="space-y-2">
                  {budget.map((b) => (
                    <div
                      key={b.stage}
                      className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono"
                    >
                      <span className="text-muted">{b.stage}</span>
                      <div className="flex items-center gap-3">
                        <span className="text-secondary">{b.measuredMs} ms</span>
                        <span className="text-faint">/ {b.budgetMs} ms</span>
                        <StatusBadge
                          status={(
                            b.status === 'OK' ? 'PASS' : b.status === 'WARN' ? 'WARN' : 'FAIL'
                          ) as any}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                  Recommendations
                </h4>
                {recommendations.length === 0 ? (
                  <div className="pill-ok flex items-center gap-2 rounded-md px-3 py-2 text-xs">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>No recommendations — all checks passed.</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recommendations.map((rec) => (
                      <div
                        key={rec.id}
                        className={`flex items-center justify-between px-3 py-2 rounded border text-xs font-mono ${
                          rec.severity === 'CRITICAL'
                            ? 'border-crit-soft bg-crit-soft/20 text-crit'
                            : rec.severity === 'WARNING'
                              ? 'border-warn-soft bg-warn-soft/20 text-warn'
                              : 'border-ok-soft bg-ok-soft/20 text-ok'
                        }`}
                      >
                        <div className="flex-1">
                          <div className="flex items-center gap-1">
                            <span className="font-semibold">{rec.title}</span>
                            <span className="text-[10px] uppercase">{rec.severity}</span>
                          </div>
                          <div className="text-[10px] text-secondary">{rec.message}</div>
                          <div className="text-[10px] text-muted">
                            Rule: {rec.rule} · Stage: {rec.stage}
                          </div>
                        </div>
                        <span className="text-[10px] text-secondary">{rec.action}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                  Parameter Impact Snapshots
                </h4>
                <p className="text-[10px] text-muted">
                  Shows how each parameter change affects image quality vs. baseline. All values are
                  simulation output.
                </p>
                {result.paramImpacts.length === 0 ? (
                  <div className="pill-ok flex items-center gap-2 rounded-md px-3 py-2 text-xs">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>No significant parameter changes from baseline.</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {result.paramImpacts.map((impact) => (
                      <div
                        key={impact.param}
                        className={`flex items-center justify-between px-3 py-2 rounded border text-xs font-mono ${
                          impact.impact === 'HIGH'
                            ? 'border-crit-soft bg-crit-soft/20 text-crit'
                            : impact.impact === 'MEDIUM'
                              ? 'border-warn-soft bg-warn-soft/20 text-warn'
                              : 'border-ok-soft bg-ok-soft/20 text-ok'
                        }`}
                      >
                        <div className="flex-1">
                          <div className="flex items-center gap-1">
                            <span className="font-semibold">{impact.param}</span>
                            <span className="text-[10px] uppercase">{impact.impact}</span>
                          </div>
                          <div className="text-[10px] text-secondary">{impact.description}</div>
                          <div className="text-[10px] text-muted">
                            {impact.baselineValue} → {impact.changedValue}
                          </div>
                        </div>
                        <span className="text-[10px] text-muted">{impact.affectedMetric}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Parameter Impact Visualizer - shows how image changes with parameters */}
              <div className="space-y-4">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                  Parameter Impact Visualizer
                </h4>
                <p className="text-[10px] text-muted">
                  See how key image quality metrics respond to parameter changes. All values are
                  simulation output.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="surface-card rounded-md p-3 border border-border-muted">
                    <span className="text-[10px] text-muted uppercase tracking-wider font-medium block mb-2">
                      Highlight Clipping
                    </span>
                    <div className="flex items-end gap-1 h-16">
                      <div className="flex-1 bg-border-muted rounded-t h-full w-full" />
                      <div className="flex-1 bg-warn-soft/40 rounded-t h-full w-full" style={{ height: '60%' }} />
                      <div className="flex-1 bg-crit-soft/60 rounded-t h-full w-full" style={{ height: '100%' }} />
                    </div>
                    <div className="flex justify-between mt-1 text-[10px] font-mono">
                      <span className="text-muted">Baseline: 0.8%</span>
                      <span className={`text-${result.isp.highlightClippingPct > 2.5 ? 'crit' : 'ok'}`}>
                        {result.isp.highlightClippingPct}%
                      </span>
                    </div>
                  </div>
                  <div className="surface-card rounded-md p-3 border border-border-muted">
                    <span className="text-[10px] text-muted uppercase tracking-wider font-medium block mb-2">
                      AWB Delta-E
                    </span>
                    <div className="flex items-end gap-1 h-16">
                      <div className="flex-1 bg-border-muted rounded-t h-full w-full" />
                      <div className="flex-1 bg-warn-soft/40 rounded-t h-full w-full" style={{ height: '50%' }} />
                      <div className="flex-1 bg-crit-soft/60 rounded-t h-full w-full" style={{ height: '100%' }} />
                    </div>
                    <div className="flex justify-between mt-1 text-[10px] font-mono">
                      <span className="text-muted">Baseline: 1.6</span>
                      <span className={`text-${result.isp.awbDeltaE > 4.0 ? 'crit' : 'ok'}`}>
                        {result.isp.awbDeltaE}
                      </span>
                    </div>
                  </div>
                  <div className="surface-card rounded-md p-3 border border-border-muted">
                    <span className="text-[10px] text-muted uppercase tracking-wider font-medium block mb-2">
                      Edge MTF50
                    </span>
                    <div className="flex items-end gap-1 h-16">
                      <div className="flex-1 bg-border-muted rounded-t h-full w-full" />
                      <div className="flex-1 bg-warn-soft/40 rounded-t h-full w-full" style={{ height: '80%' }} />
                      <div className="flex-1 bg-ok-soft/60 rounded-t h-full w-full" style={{ height: '40%' }} />
                    </div>
                    <div className="flex justify-between mt-1 text-[10px] font-mono">
                      <span className="text-muted">Baseline: 0.4</span>
                      <span className="text-primary">{result.isp.edgeMt50}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Imager preset cards with parameter impact snapshots */}
              <div className="space-y-4">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                  Imager Presets & Parameter Impact
                </h4>
                <p className="text-[10px] text-muted">
                  Select an imager to see its specifications and how parameter changes affect image
                  quality. All values are simulation output.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {imagers.map((img) => (
                    <div
                      key={img.id}
                      className={`surface-card rounded-md p-3 border border-border-muted transition-all hover:border-border-strong ${
                        preset?.imagerId === img.id ? 'border-sky-500 bg-sky-500/5' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-primary">{img.label}</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          preset?.imagerId === img.id ? 'bg-sky-500/20 text-sky-600 border border-sky-500/30' : 'bg-border-muted text-muted border border-border-muted'
                        }`}>
                          {img.vendor}
                        </span>
                      </div>
                      <div className="space-y-1 text-[10px] font-mono text-muted mb-2">
                        <div className="flex justify-between">
                          <span>Resolution</span>
                          <span className="text-primary">{img.width}×{img.height}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Format</span>
                          <span className="text-primary">{img.format}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>FPS</span>
                          <span className="text-primary">{img.fps}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>QE</span>
                          <span className="text-primary">{img.qe}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>SerDes</span>
                          <span className="text-primary">{preset?.serdesProtocol ?? 'GMSL2'}</span>
                        </div>
                      </div>
                      <div className="flex items-end gap-1 h-12 mb-2">
                        <div className="flex-1 bg-border-muted rounded-t h-full w-full" />
                        <div className="flex-1 bg-ok-soft/40 rounded-t h-full w-full" style={{ height: '70%' }} />
                        <div className="flex-1 bg-warn-soft/60 rounded-t h-full w-full" style={{ height: '40%' }} />
                      </div>
                      <div className="flex justify-between text-[10px] font-mono">
                        <span className="text-muted">Noise Floor</span>
                        <span className="text-primary">{img.darkCurrent} e⁻/s/px</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPresetId(presets.find((p) => p.imagerId === img.id)?.id || presetId);
                          setOverrides((o) => ({ ...o, imagerId: img.id }));
                        }}
                        className="w-full mt-2 rounded-xl border px-2 py-1 text-[10px] font-medium text-muted transition hover:bg-surface-alt"
                      >
                        <ArrowRight className="h-3 w-3 mr-1" /> Use this imager
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-6 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onAnalyse(result)}
                  className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
                >
                  <Play className="h-3.5 w-3.5 mr-1.5" /> Analyse This Run
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('bundle')}
                  className="rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
                >
                  <FileCode2 className="h-3.5 w-3.5 mr-1.5" /> Export Bundle JSON
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('brief')}
                  className="rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
                >
                  <FileCode2 className="h-3.5 w-3.5 mr-1.5" /> Export Markdown Brief
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('perfetto')}
                  className="rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
                >
                  <FileCode2 className="h-3.5 w-3.5 mr-1.5" /> Export Perfetto Trace
                </button>
                <span className="text-[10px] text-faint font-mono">
                  {perfetto.length} trace events · simulated
                </span>
              </div>
            </>
          )}

          {activeTab === 'engineering' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* SerDes & CSI-2 Link View */}
              <div className="surface-card rounded-xl p-5">
                <div className="flex items-center gap-2 mb-4">
                  <ImageIcon className="h-4 w-4 text-sky-500" />
                  <h4 className="text-sm font-semibold text-primary">SerDes & CSI-2 Link</h4>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Protocol</span>
                    <span className="text-primary font-mono">{result.linkHealth.protocol}</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Required Bandwidth</span>
                    <span className="text-primary font-mono">{result.linkHealth.requiredBandwidthMbps} Mbps</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Bandwidth Utilization</span>
                    <span className="text-primary font-mono">{result.linkHealth.bandwidthUtilizationPct}%</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Link Margin</span>
                    <span className="text-primary font-mono">{result.linkHealth.linkMarginDb} dB</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">AEQ Locked</span>
                    <span className={`text-primary font-mono ${result.linkHealth.aeqLocked ? 'text-ok' : 'text-crit'}`}>
                      {result.linkHealth.aeqLocked ? 'LOCKED' : 'UNLOCKED'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">AEQ Oscillation</span>
                    <span className={`text-primary font-mono ${result.linkHealth.aeqOscillation ? 'text-crit' : 'text-ok'}`}>
                      {result.linkHealth.aeqOscillation ? 'YES' : 'NO'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">AEQ Retrains</span>
                    <span className="text-primary font-mono">{result.linkHealth.aeqRetrainCount}</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">CRC Errors</span>
                    <span className="text-primary font-mono">{result.linkHealth.crcErrors}</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">ECC Errors</span>
                    <span className="text-primary font-mono">{result.linkHealth.eccErrors}</span>
                  </div>
                </div>
              </div>

              {/* Linux Media Trace View */}
              <div className="surface-card rounded-xl p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Layout className="h-4 w-4 text-sky-500" />
                  <h4 className="text-sm font-semibold text-primary">Linux Media Trace</h4>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Total Frames</span>
                    <span className="text-primary font-mono">{result.frames.length}</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Dropped Frames</span>
                    <span className={`text-primary font-mono ${dropped > 0 ? 'text-crit' : 'text-ok'}`}>
                      {dropped}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Drop Rate</span>
                    <span className="text-primary font-mono">{((dropped / result.frames.length) * 100).toFixed(2)}%</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">V4L2 Allocator</span>
                    <span className="text-primary font-mono">vb2-dma-contig</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">DMA-BUF Ring Size</span>
                    <span className="text-primary font-mono">4</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Target FPS</span>
                    <span className="text-primary font-mono">{result.config.fps}</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Nominal Latency</span>
                    <span className="text-primary font-mono">10.0 ms</span>
                  </div>
                </div>
              </div>

              {/* ISP IQ Gate View */}
              <div className="surface-card rounded-xl p-5">
                <div className="flex items-center gap-2 mb-4">
                  <BarChart3 className="h-4 w-4 text-sky-500" />
                  <h4 className="text-sm font-semibold text-primary">ISP IQ Gate</h4>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Highlight Clipping</span>
                    <span className={`text-primary font-mono ${result.isp.highlightClippingPct > 2.5 ? 'text-crit' : 'text-ok'}`}>
                      {result.isp.highlightClippingPct}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Shadow Noise Floor</span>
                    <span className="text-primary font-mono">{result.isp.shadowNoiseFloorDb} dB</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">AWB Delta-E</span>
                    <span className={`text-primary font-mono ${result.isp.awbDeltaE > 4.0 ? 'text-crit' : 'text-ok'}`}>
                      {result.isp.awbDeltaE}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Edge MTF50</span>
                    <span className="text-primary font-mono">{result.isp.edgeMt50} cy/px</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">ISP Latency</span>
                    <span className="text-primary font-mono">{result.isp.ispLatencyMs} ms</span>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                    <span className="text-muted">Payload Bytes/Frame</span>
                    <span className="text-primary font-mono">{result.isp.payloadBytesPerFrame}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

