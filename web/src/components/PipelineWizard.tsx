import React, { useCallback, useMemo, useState } from 'react';
import {
  Camera,
  AlertTriangle,
  CheckCircle2,
  Play,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  Thermometer,
  Film,
} from 'lucide-react';
import type {
  ImagerSpec,
  TwinPreset,
  TwinResult,
} from '../api/twinClient';
import {
  getImagers,
  listTwinPresets,
  applyTwinRecommendation,
  runTwinSimulation,
  twinRecommendations,
} from '../api/twinClient';
import { MetricTile, StatusBadge } from './StatusBadge';

const SIMULATED_BANNER =
  'SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. No measurements come from real hardware or any employer.';

type WizardStep = 'imager' | 'serdes' | 'isp' | 'timing' | 'scenario' | 'results';

const STEP_LABELS: Record<WizardStep, string> = {
  imager: '1. Imager Selection',
  serdes: '2. SerDes Link',
  isp: '3. ISP / IQ Parameters',
  timing: '4. Timing & Latency',
  scenario: '5. Scenario Injection',
  results: '6. Results & Recommendations',
};

const ILLUMINANT_WB_SHIFT: Record<string, number> = {
  D65: 0.0,
  A: 2.5,
  CWF: 1.2,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function roundNum(value: number, digits = 2): number {
  const factor = 10 ** digits;
  const r = Math.round(value * factor) / factor;
  return r === 0 ? 0 : r;
}

/** Compute ISP metrics reactively from current form parameters (no full simulation). */
function computeIspFromForm({
  illuminant,
  analogueGain,
  ispTuning,
  fault,
  width,
  height,
  bpp,
}: {
  illuminant: string;
  analogueGain: number;
  ispTuning: string;
  fault: string;
  width: number;
  height: number;
  bpp: number;
}) {
  const wbShift = ILLUMINANT_WB_SHIFT[illuminant] ?? 0;

  let highlightClippingPct = 0.8;
  let shadowNoiseFloorDb = -41.5;
  let awbDeltaE = 1.6;
  let edgeMt50 = 0.4;

  if (fault === 'awb_regression') {
    highlightClippingPct = 3.2;
    shadowNoiseFloorDb = -33.0;
    awbDeltaE = 5.2 + wbShift;
    edgeMt50 = 0.32;
  } else {
    highlightClippingPct =
      0.8 + (analogueGain - 1.0) * 0.05 + wbShift * 0.1;
    shadowNoiseFloorDb = -41.5 - (analogueGain - 1.0) * 0.5;
    awbDeltaE = 1.6 + wbShift + (analogueGain - 1.0) * 0.1;
    edgeMt50 = 0.4 - (analogueGain - 1.0) * 0.01;
  }

  highlightClippingPct = clamp(highlightClippingPct, 0, 100);
  shadowNoiseFloorDb = clamp(shadowNoiseFloorDb, -50, -20);
  awbDeltaE = clamp(awbDeltaE, 0, 20);
  edgeMt50 = clamp(edgeMt50, 0.1, 1.0);

  const rawPixels = width * height;
  const bytesPerPixel = bpp / 8;
  const compressionFactor = ispTuning === 'tuned' ? 0.75 : 0.85;
  const payloadReduction = 1.0 - highlightClippingPct / 200.0;
  const payloadBytesPerFrame =
    rawPixels * bytesPerPixel * compressionFactor * payloadReduction;

  const ispLatencyMs = 4.0 + (analogueGain - 1.0) * 0.5 + wbShift * 0.2;

  return {
    highlightClippingPct: roundNum(highlightClippingPct, 2),
    shadowNoiseFloorDb: roundNum(shadowNoiseFloorDb, 1),
    awbDeltaE: roundNum(awbDeltaE, 2),
    edgeMt50: roundNum(edgeMt50, 3),
    payloadBytesPerFrame: roundNum(payloadBytesPerFrame, 0),
    ispLatencyMs: roundNum(ispLatencyMs, 2),
  };
}

interface PipelineWizardProps {
  activeResult: TwinResult | null;
  onAnalyse: (result: TwinResult) => void;
}

export const PipelineWizard: React.FC<PipelineWizardProps> = ({ activeResult, onAnalyse }) => {
  const [step, setStep] = useState<WizardStep>('imager');
  const [imagers, setImagers] = useState<ImagerSpec[]>([]);
  const [presets, setPresets] = useState<TwinPreset[]>([]);

  // Form state — defaults from selected imager/SerDes/ISP
  const [imagerId, setImagerId] = useState<string>('sony_imx728');
  const [serdesProtocol, setSerdesProtocol] = useState<'GMSL2' | 'GMSL3' | 'FPD-Link III' | 'FPD-Link IV' | 'ASA-ML'>('GMSL2');
  const [serdesLinkRateMbps, setSerdesLinkRateMbps] = useState<number>(6000);
  const [csiLanes, setCsiLanes] = useState<number>(4);
  const [csiLaneRateMbps, setCsiLaneRateMbps] = useState<number>(1500);
  const [illuminant, setIlluminant] = useState<'D65' | 'A' | 'CWF'>('D65');
  const [brightness, setBrightness] = useState<number>(0.7);
  const [analogueGain, setAnalogueGain] = useState<number>(1.0);
  const [ispTuning, setIspTuning] = useState<'baseline' | 'tuned'>('baseline');
  const [temperatureC, setTemperatureC] = useState<number>(45.0);
  const [frameCount, setFrameCount] = useState<number>(120);

  // Scenario injection overrides
  const [scenarioTemp, setScenarioTemp] = useState<number | null>(null);
  const [scenarioFault, setScenarioFault] = useState<'none' | 'crc_drop' | 'dma_starvation' | 'awb_regression' | 'link_margin' | 'vc_collision'>('none');

  // Results
  const [result, setResult] = useState<TwinResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appliedRecs, setAppliedRecs] = useState<Set<string>>(new Set());

  const imager = imagers.find((i) => i.id === imagerId);

  // Reactive ISP metrics computed from current form parameters
  const ispMetrics = useMemo(() => {
    if (!imager) {
      return {
        highlightClippingPct: 0.8,
        shadowNoiseFloorDb: -41.5,
        awbDeltaE: 1.6,
        edgeMt50: 0.4,
        payloadBytesPerFrame: 0,
        ispLatencyMs: 4.0,
      };
    }
    return computeIspFromForm({
      illuminant,
      analogueGain,
      ispTuning,
      fault: scenarioFault,
      width: imager.width,
      height: imager.height,
      bpp: imager.bpp,
    });
  }, [imager, illuminant, analogueGain, ispTuning, scenarioFault]);

  React.useEffect(() => {
    setImagers(getImagers());
    setPresets(listTwinPresets());
  }, []);
  React.useEffect(() => {
    if (!activeResult) {
      setResult(null);
      return;
    }
    const config = activeResult.config;
    setImagerId(config.imagerId);
    setSerdesProtocol(config.serdesProtocol);
    setSerdesLinkRateMbps(config.serdesLinkRateMbps);
    setCsiLanes(config.csiLanes);
    setCsiLaneRateMbps(config.csiLaneRateMbps);
    setIlluminant(config.illuminant);
    setBrightness(config.brightness);
    setAnalogueGain(config.analogueGain);
    setIspTuning(config.ispTuning);
    setTemperatureC(config.temperatureC);
    setScenarioTemp(null);
    setScenarioFault(config.fault);
    setFrameCount(config.frameCount);
    setResult(activeResult);
  }, [activeResult]);

  // When imager changes, reset SerDes/CSI defaults to match imager
  const handleImagerChange = useCallback((id: string) => {
    setImagerId(id);
    const img = imagers.find((i) => i.id === id);
    if (!img) return;
    setSerdesLinkRateMbps(6000);
    setCsiLanes(4);
    setCsiLaneRateMbps(1500);
    setBrightness(0.7);
    setAnalogueGain(1.0);
    setIspTuning('baseline');
    setTemperatureC(45.0);
    setFrameCount(120);
    setScenarioTemp(null);
    setScenarioFault('none');
    setResult(null);
    setAppliedRecs(new Set());
  }, [imagers]);

  const handleRun = useCallback(() => {
    setRunning(true);
    setError(null);
    try {
      const next = runTwinSimulation('healthy_d65', {
        scenarioId: 'pipeline-wizard',
        imagerId,
        serdesProtocol,
        serdesLinkRateMbps,
        csiLanes,
        csiLaneRateMbps,
        illuminant,
        brightness,
        analogueGain,
        ispTuning,
        temperatureC: scenarioTemp ?? temperatureC,
        fault: scenarioFault,
        frameCount,
      });
      setResult(next);
      onAnalyse(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setRunning(false);
    }
  }, [
    imagerId, serdesProtocol, serdesLinkRateMbps, csiLanes, csiLaneRateMbps,
    illuminant, brightness, analogueGain, ispTuning, temperatureC,
    scenarioTemp, scenarioFault, frameCount, onAnalyse,
  ]);

  const handleApplyRecommendation = useCallback((recId: string) => {
    if (!result) return;
    try {
      const next = applyTwinRecommendation(result, recId);
      setSerdesProtocol(next.config.serdesProtocol);
      setSerdesLinkRateMbps(next.config.serdesLinkRateMbps);
      setCsiLanes(next.config.csiLanes);
      setCsiLaneRateMbps(next.config.csiLaneRateMbps);
      setIlluminant(next.config.illuminant);
      setBrightness(next.config.brightness);
      setAnalogueGain(next.config.analogueGain);
      setIspTuning(next.config.ispTuning);
      setTemperatureC(next.config.temperatureC);
      setScenarioTemp(null);
      setScenarioFault(next.config.fault);
      setFrameCount(next.config.frameCount);
      setResult(next);
      setError(null);
      setAppliedRecs((prev) => new Set([...prev, recId]));
      setStep('results');
      onAnalyse(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply recommendation');
    }
  }, [result, onAnalyse]);

  const handleInjectScenario = useCallback(() => {
    handleRun();
    setStep('results');
  }, [handleRun]);

  const handleReset = useCallback(() => {
    setScenarioTemp(null);
    setScenarioFault('none');
    setAppliedRecs(new Set());
    setResult(null);
    setStep('imager');
  }, []);

  const canProceed = (s: WizardStep) => {
    const order: WizardStep[] = ['imager', 'serdes', 'isp', 'timing', 'scenario', 'results'];
    return order.indexOf(s) <= order.indexOf(step);
  };

  const progress = (['imager', 'serdes', 'isp', 'timing', 'scenario', 'results'].indexOf(step) + 1) / 6;

  if (!imager) return null;

  const recommendations = result ? twinRecommendations(result) : [];
  const dropped = result?.frames.filter((f) => f.dropped).length ?? 0;

  return (
    <div className="space-y-6">
      {/* Simulated banner */}
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-700">
        {SIMULATED_BANNER}
      </div>
      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-50 p-3 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* Progress wizard */}
      <section className="surface-card rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-primary">Pipeline Configuration Wizard</h2>
          <div className="text-[10px] text-muted font-mono">
            {Math.round(progress * 100)}% complete
          </div>
        </div>

        {/* Step progress bar */}
        <div className="flex items-center gap-2 mb-6">
          {(['imager', 'serdes', 'isp', 'timing', 'scenario', 'results'] as WizardStep[]).map((s, i) => {
            const done = canProceed(s);
            const active = s === step;
            return (
              <div key={s} className="flex-1 relative">
                <div className="flex items-center gap-2">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-mono font-semibold transition-all ${
                    done
                      ? 'bg-green-600 text-white border border-green-600'
                      : active
                        ? 'bg-blue-600 text-white border border-blue-600'
                        : 'bg-surface border border-border-muted text-muted'
                  }`}>
                    {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : i + 1}
                  </div>
                  <span className={`text-[10px] font-medium ${
                    done ? 'text-green-600' : active ? 'text-blue-600' : 'text-muted'
                  }`}>
                    {STEP_LABELS[s]}
                  </span>
                </div>
                {i < 5 && (
                  <div className="absolute -top-1 left-1/2 w-[calc(100%-40px)] h-1 -translate-x-1/2">
                    <div className={`h-full ${
                      done ? 'bg-green-600' : active ? 'bg-blue-600' : 'bg-border-muted'
                    }`} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Step content */}
        {step === 'imager' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {imagers.map((img) => {
              const selected = imagerId === img.id;
              const presetForImager = presets.find((p) => p.imagerId === img.id);
              return (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => handleImagerChange(img.id)}
                  className={`flex flex-col items-center gap-3 rounded-xl border p-4 text-left transition-all ${
                    selected
                      ? 'border-blue-500 bg-blue-50/5 shadow-sm'
                      : 'border-border-muted bg-surface hover:border-border-strong hover:shadow-sm'
                  }`}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-gray-100 text-gray-600 mb-1">
                    <Camera className="h-5 w-5" />
                  </div>
                  <div className="text-center">
                    <span className="block text-sm font-semibold text-primary">{img.label}</span>
                    <span className="block text-[10px] text-muted">{img.vendor} · {img.part}</span>
                    <span className="block text-[10px] text-muted mt-0.5">
                      {img.width}×{img.height} · {img.format} · {img.fps} fps
                    </span>
                    {presetForImager && (
                      <span className={`block text-[10px] font-mono px-1.5 py-0.5 rounded ${
                        presetForImager.fault === 'none' ? 'bg-green-50 text-green-600 border border-green-500/30' : 'bg-rose-50 text-rose-600 border border-rose-500/30'
                      }`}>
                        {presetForImager.fault}
                      </span>
                    )}
                  </div>
                  {selected && (
                    <div className="absolute -top-2 -right-2 flex h-5 w-5 items-center justify-center rounded-full bg-green-600 text-white">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {step === 'serdes' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  SerDes Protocol
                </h4>
                <div className="space-y-2">
                  {['GMSL2', 'GMSL3', 'FPD-Link III', 'FPD-Link IV', 'ASA-ML'].map((proto) => (
                    <button
                      key={proto}
                      type="button"
                      onClick={() => setSerdesProtocol(proto as any)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-all ${
                        serdesProtocol === proto
                          ? 'border-blue-500 bg-blue-50 text-blue-600 font-medium'
                          : 'border-border-muted text-muted hover:border-border-strong hover:bg-surface'
                      }`}
                    >
                      <span>{proto}</span>
                      {serdesProtocol === proto && <CheckCircle2 className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  Link Rate
                </h4>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    step="500"
                    min="1000"
                    max="12000"
                    value={serdesLinkRateMbps}
                    onChange={(e) => setSerdesLinkRateMbps(Number(e.target.value))}
                    className="theme-input w-full px-3 py-2 text-sm"
                  />
                  <span className="text-xs text-muted">Mbps</span>
                </div>
                <p className="text-[10px] text-muted">
                  Required bandwidth depends on ISP payload × fps × bpp.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  CSI-2 Lanes
                </h4>
                <div className="flex items-center gap-3">
                  <select
                    value={csiLanes}
                    onChange={(e) => setCsiLanes(Number(e.target.value))}
                    className="theme-input w-full px-3 py-2 text-sm"
                  >
                    <option value={2}>2 lanes</option>
                    <option value={4}>4 lanes</option>
                  </select>
                </div>
              </div>

              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  CSI Lane Rate
                </h4>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    step="500"
                    min="500"
                    max="4000"
                    value={csiLaneRateMbps}
                    onChange={(e) => setCsiLaneRateMbps(Number(e.target.value))}
                    className="theme-input w-full px-3 py-2 text-sm"
                  />
                  <span className="text-xs text-muted">Mbps per lane</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 'isp' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  Illuminant
                </h4>
                <div className="space-y-2">
                  {['D65', 'A', 'CWF'].map((ill) => (
                    <button
                      key={ill}
                      type="button"
                      onClick={() => setIlluminant(ill as any)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-all ${
                        illuminant === ill
                          ? 'border-blue-500 bg-blue-50 text-blue-600 font-medium'
                          : 'border-border-muted text-muted hover:border-border-strong hover:bg-surface'
                      }`}
                    >
                      <span>
                        {ill === 'D65' ? 'D65 Daylight' : ill === 'A' ? 'Illuminant A (Tungsten)' : 'CWF Fluorescent'}
                      </span>
                      {illuminant === ill && <CheckCircle2 className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-muted uppercase tracking-wider">Brightness</label>
                  <span className="text-xs font-mono text-muted">{brightness}</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />

                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-muted uppercase tracking-wider">Analogue Gain</label>
                  <span className="text-xs font-mono text-muted">{analogueGain}x</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="16"
                  step="0.5"
                  value={analogueGain}
                  onChange={(e) => setAnalogueGain(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />

                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-muted uppercase tracking-wider">ISP Tuning</label>
                  <span className="text-xs font-mono text-muted">{ispTuning}</span>
                </div>
                <select
                  value={ispTuning}
                  onChange={(e) => setIspTuning(e.target.value as any)}
                  className="theme-input w-full px-3 py-2 text-sm"
                >
                  <option value="baseline">Baseline</option>
                  <option value="tuned">Tuned</option>
                </select>
              </div>
            </div>

            {/* Image preview with IQ chart */}
            <div className="space-y-4">
              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  Image Preview (Simulated)
                </h4>
                <div className="aspect-video rounded-lg bg-gray-100 border border-border-muted flex items-center justify-center mb-3 relative overflow-hidden">
                  {/* Simulated image sensor pattern */}
                  <div className="absolute inset-0 bg-gradient-to-br from-gray-200 to-gray-300" />
                  <div className="absolute inset-0 opacity-20 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAiIGhlaWdodD0iNDAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMjAiIGN5PSIyMCIgcj0iMTkiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2NjYyIgc3Ryb2tlLXdpZHRoPSIyIi8+PC9zdmc+')]"></div>
                  <div className="absolute bottom-2 right-2 text-[10px] text-muted font-mono">
                    {imager.width}×{imager.height}
                  </div>
                  {/* Overlay showing current IQ state */}
                  <div className="absolute top-2 left-2 flex flex-col gap-1">
                    <span className="text-[10px] px-2 py-0.5 rounded bg-white/90 text-gray-700 font-mono border border-gray-200">
                      {illuminant === 'A' ? 'Warm cast' : illuminant === 'CWF' ? 'Fluorescent cast' : 'Daylight balanced'}
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded ${
                      analogueGain >= 4 ? 'bg-rose-500/20 text-rose-600 border border-rose-500/40' : 'bg-green-500/20 text-green-600 border border-green-500/40'
                    } font-mono border`}>
                      Gain {analogueGain}x
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="p-2 rounded-lg border border-border-muted bg-surface">
                    <span className="text-[10px] text-muted block">Highlight Clipping</span>
                    <span className={`text-sm font-mono font-semibold ${ispMetrics.highlightClippingPct > 2.5 ? 'text-rose-600' : 'text-green-600'}`}>
                      {ispMetrics.highlightClippingPct}%
                    </span>
                  </div>
                  <div className="p-2 rounded-lg border border-border-muted bg-surface">
                    <span className="text-[10px] text-muted block">AWB Delta-E</span>
                    <span className={`text-sm font-mono font-semibold ${ispMetrics.awbDeltaE > 4.0 ? 'text-rose-600' : 'text-green-600'}`}>
                      {ispMetrics.awbDeltaE}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg border border-border-muted bg-surface">
                    <span className="text-[10px] text-muted block">Edge MTF50</span>
                    <span className="text-sm font-mono font-semibold text-primary">
                      {ispMetrics.edgeMt50}
                    </span>
                  </div>
                </div>
              </div>

              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  IQ Parameter Impact Chart
                </h4>
                <div className="h-40 w-full flex items-end gap-2 border-b border-border-muted pb-2">
                  <div className="flex-1 flex flex-col items-center justify-end gap-1">
                    <div
                      className="w-full bg-rose-500/40 rounded-t"
                      style={{ height: `${Math.min(ispMetrics.highlightClippingPct / 5, 1) * 100}%` }}
                    />
                    <span className="text-[10px] text-muted">{ispMetrics.highlightClippingPct}%</span>
                  </div>
                  <div className="flex-1 flex flex-col items-center justify-end gap-1">
                    <div
                      className="w-full bg-amber-500/40 rounded-t"
                      style={{ height: `${Math.min(ispMetrics.awbDeltaE / 8, 1) * 100}%` }}
                    />
                    <span className="text-[10px] text-muted">{ispMetrics.awbDeltaE}</span>
                  </div>
                  <div className="flex-1 flex flex-col items-center justify-end gap-1">
                    <div
                      className="w-full bg-blue-500/40 rounded-t"
                      style={{ height: `${Math.min(ispMetrics.edgeMt50, 1) * 100}%` }}
                    />
                    <span className="text-[10px] text-muted">{ispMetrics.edgeMt50}</span>
                  </div>
                </div>
                <div className="flex justify-between text-[10px] text-muted mt-1">
                  <span>Clipping</span>
                  <span>AWB ΔE</span>
                  <span>MTF50</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 'timing' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  Temperature
                </h4>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    step="0.5"
                    min="-20"
                    max="125"
                    value={temperatureC}
                    onChange={(e) => setTemperatureC(Number(e.target.value))}
                    className="theme-input w-full px-3 py-2 text-sm"
                  />
                  <span className="text-xs text-muted">°C</span>
                </div>
                <div className="flex items-center gap-3 mt-2">
                  <span className="text-xs text-muted">Thermal threshold:</span>
                  <span className="text-xs font-mono text-rose-600">95°C</span>
                </div>
              </div>

              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  Frame Count
                </h4>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    step="10"
                    min="10"
                    max="600"
                    value={frameCount}
                    onChange={(e) => setFrameCount(Number(e.target.value))}
                    className="theme-input w-full px-3 py-2 text-sm"
                  />
                  <span className="text-xs text-muted">frames</span>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  Latency Budget (Estimated)
                </h4>
                <div className="space-y-2">
                  {[
                    { stage: 'Sensor capture', budget: 8, measured: 10 },
                    { stage: 'SerDes link', budget: 4, measured: 2 },
                    { stage: 'V4L2 / DMA-BUF', budget: 6, measured: 4 },
                    { stage: 'ISP pipeline', budget: 6, measured: 4 },
                  ].map((b) => (
                    <div key={b.stage} className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
                      <span className="text-muted">{b.stage}</span>
                      <div className="flex items-center gap-3">
                        <span className="text-secondary">{b.measured} ms</span>
                        <span className="text-faint">/ {b.budget} ms</span>
                        <StatusBadge status="PASS" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 'scenario' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  Inject Fault Scenario
                </h4>
                <div className="space-y-2">
                  {[
                    { id: 'none', label: 'None (healthy)', desc: 'No faults injected' },
                    { id: 'crc_drop', label: 'SerDes CRC Drop', desc: 'Thermal-induced link errors' },
                    { id: 'dma_starvation', label: 'DMA-BUF Starvation', desc: 'V4L2 buffer exhaustion' },
                    { id: 'awb_regression', label: 'AWB Regression', desc: 'Illuminant color cast' },
                    { id: 'link_margin', label: 'Link Margin Warn', desc: 'Reduced link margin' },
                    { id: 'vc_collision', label: 'CSI-2 VC Collision', desc: 'Virtual channel conflict' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setScenarioFault(s.id as any)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-all ${
                        scenarioFault === s.id
                          ? 'border-blue-500 bg-blue-50 text-blue-600 font-medium'
                          : 'border-border-muted text-muted hover:border-border-strong hover:bg-surface'
                      }`}
                    >
                      <span>
                        <span className="font-medium">{s.label}</span>
                        <span className="text-[10px] text-faint ml-2">{s.desc}</span>
                      </span>
                      {scenarioFault === s.id && <AlertTriangle className="h-3.5 w-3.5" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="surface-card rounded-xl p-4 border border-border-muted">
                <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                  Thermal Injection
                </h4>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    step="5"
                    min="45"
                    max="125"
                    value={scenarioTemp ?? temperatureC}
                    onChange={(e) => setScenarioTemp(Number(e.target.value))}
                    className="theme-input w-full px-3 py-2 text-sm"
                  />
                  <span className="text-xs text-muted">°C</span>
                </div>
                <p className="text-[10px] text-muted mt-1">
                  Leave empty to use base temperature ({temperatureC}°C).
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="surface-card rounded-xl p-4 border border-border-muted bg-blue-50/20 border-blue-200/50">
                <h4 className="text-xs font-semibold text-blue-800 uppercase tracking-wider mb-3">
                  What Happens
                </h4>
                <div className="space-y-2 text-sm text-blue-900">
                  <div className="flex items-start gap-2">
                    <Thermometer className="h-4 w-4 text-blue-600 mt-0.5 shrink-0" />
                    <span>
                      Higher temperature reduces link margin, increases CRC/ECC errors, and may
                      trigger <span className="font-mono">C1A010</span> thermal soak.
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Film className="h-4 w-4 text-blue-600 mt-0.5 shrink-0" />
                    <span>
                      Frame drops increase latency and may trigger <span className="font-mono">C1A005</span>
                      DMA starvation or <span className="font-mono">C1A001</span> link margin faults.
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleInjectScenario}
                disabled={running}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition disabled:opacity-50 hover:bg-blue-700"
              >
                <Play className="h-4 w-4" /> Inject Scenario & View Results
              </button>
            </div>
          </div>
        )}

        {step === 'results' && result && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-primary">Results — {result.config.scenarioId}</h3>
                <p className="text-[10px] text-muted">All values are simulation output.</p>
              </div>
              <StatusBadge status={result.overallStatus as any} size="md" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              <MetricTile label="Status" value={result.overallStatus} status={result.overallStatus as any} />
              <MetricTile label="DTCs" value={result.dtc.length.toString()} />
              <MetricTile label="Dropped" value={dropped.toString()} subvalue={`${result.frames.length} frames`} />
              <MetricTile label="Link Margin" value={`${result.linkHealth.linkMarginDb} dB`} />
            </div>

            {/* DTC codes */}
            <div className="surface-card rounded-xl p-4 border border-border-muted">
              <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                Diagnostic Trouble Codes
              </h4>
              {result.dtc.length === 0 ? (
                <div className="pill-ok flex items-center gap-2 px-3 py-2 text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>No DTCs — all checks passed.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {result.dtc.map((code) => (
                    <div key={code} className="flex items-center justify-between px-3 py-2 rounded border border-rose-500/30 bg-rose-50 text-xs font-mono">
                      <span className="text-rose-600 font-semibold">{code}</span>
                      <span className="text-muted">Triggered</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recommendations with apply buttons */}
            <div className="space-y-4">
              <h4 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">
                Recommendations
              </h4>
              {recommendations.length === 0 ? (
                <div className="pill-ok flex items-center gap-2 px-3 py-2 text-xs">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>No recommendations — all checks passed.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {recommendations.map((rec) => {
                    const applied = appliedRecs.has(rec.id);
                    return (
                      <div
                        key={rec.id}
                        className={`flex items-center justify-between px-3 py-2 rounded border text-xs font-mono transition-all ${
                          applied
                            ? 'border-green-500 bg-green-50/50'
                            : rec.severity === 'CRITICAL'
                              ? 'border-rose-500/30 bg-rose-50'
                              : rec.severity === 'WARNING'
                                ? 'border-amber-500/30 bg-amber-50'
                                : 'border-blue-500/30 bg-blue-50'
                        }`}
                      >
                        <div className="flex-1">
                          <div className="flex items-center gap-1 mb-0.5">
                            <span className="font-semibold">{rec.title}</span>
                            <span className={`text-[10px] uppercase ${
                              applied ? 'text-green-600' : rec.severity === 'CRITICAL' ? 'text-rose-600' : 'text-amber-600'
                            }`}>
                              {applied ? 'APPLIED' : rec.severity}
                            </span>
                          </div>
                          <div className="text-[10px] text-secondary">{rec.message}</div>
                          <div className="text-[10px] text-muted">
                            Rule: {rec.rule} · Stage: {rec.stage}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyRecommendation(rec.id)}
                          disabled={applied || running}
                          className={`px-3 py-1 rounded text-[10px] font-medium transition-all ${
                            applied
                              ? 'bg-green-100 text-green-700 border border-green-200'
                              : 'bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100'
                          }`}
                        >
                          {applied ? 'Applied ✓' : 'Apply'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleReset}
                className="flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reset
              </button>
              <button
                type="button"
                onClick={() => setStep('imager')}
                className="flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Edit Parameters
              </button>
            </div>
          </div>
        )}

        {/* Navigation */}
        <div className="mt-8 flex items-center justify-between border-t border-border-muted pt-6">
          {step !== 'imager' && (
            <button
              type="button"
              onClick={() => {
                const order: WizardStep[] = ['imager', 'serdes', 'isp', 'timing', 'scenario', 'results'];
                const idx = order.indexOf(step);
                setStep(order[idx - 1]);
              }}
              className="flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
          )}
          {step !== 'results' && (
            <button
              type="button"
              onClick={() => {
                const order: WizardStep[] = ['imager', 'serdes', 'isp', 'timing', 'scenario', 'results'];
                const idx = order.indexOf(step);
                setStep(order[idx + 1]);
              }}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
            >
              Next <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {step === 'results' && (
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium text-rose-600 transition hover:bg-rose-50"
            >
                <RefreshCw className="h-3.5 w-3.5" /> Start Over
              </button>
          )}
        </div>
      </section>
    </div>
  );
};
