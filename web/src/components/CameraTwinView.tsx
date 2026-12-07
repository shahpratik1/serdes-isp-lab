import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FlaskConical, Loader2, Play, Send } from 'lucide-react';
import {
  GOLDEN_ISP,
  HARDWARE,
  PRESET_UNTUNED,
  SCENARIOS,
  TWIN_SCENARIOS,
  exportBundle,
} from '../../../twin/src/index.js';
import type { TwinBundle, TwinConfig, TwinFaultKey, TwinHardware, TwinIspSettings } from '../../../twin/src/index.js';
import type { IspParamsBundle, LinuxTraceLog, SerdesConfig } from '../types/diagnostics';

interface CameraTwinViewProps {
  onAnalyze: (bundle: { serdes: SerdesConfig; trace: LinuxTraceLog; isp: IspParamsBundle }) => void;
  workerReady: boolean;
}

const FAULTS = Object.keys(SCENARIOS) as TwinFaultKey[];
const WEAK_ISP: TwinIspSettings = { ...PRESET_UNTUNED, ccmMode: 'identity' };
const W = 320;
const H = 240;

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export const CameraTwinView: React.FC<CameraTwinViewProps> = ({ onAnalyze, workerReady }) => {
  const [hardware, setHardware] = useState<TwinHardware>('gmsl2');
  const [enabled, setEnabled] = useState<Partial<Record<TwinFaultKey, boolean>>>({});
  const [dma, setDma] = useState(false);
  const [illum, setIllum] = useState<'D65' | 'A' | 'CWF'>('D65');
  const [brightness, setBrightness] = useState(1);
  const [gain, setGain] = useState(1);
  const [tuned, setTuned] = useState(true);
  const [frames, setFrames] = useState(120);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<TwinBundle | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const config: TwinConfig = useMemo(
    () => ({
      id: 'twin_interactive',
      hardware,
      frames,
      enabled,
      sensor: { illum, brightness, gain },
      isp: tuned ? GOLDEN_ISP : WEAK_ISP,
      system: dma ? { dmaStarve: { from: 20, to: 45 }, irqStorm: { from: 20, to: 45 } } : {},
    }),
    [hardware, frames, enabled, illum, brightness, gain, tuned, dma]
  );

  const applyPreset = (id: string) => {
    const sc = TWIN_SCENARIOS.find((s) => s.id === id);
    if (!sc) return;
    setHardware(sc.hardware);
    setFrames(120); // fault windows span frames 20 to 119
    setEnabled(sc.enabled ?? {});
    setDma(Boolean(sc.system?.dmaStarve));
    setIllum(sc.sensor?.illum ?? 'D65');
    setBrightness(sc.sensor?.brightness ?? 1);
    setGain(sc.sensor?.gain ?? 1);
    setTuned(sc.isp ? sc.isp.ccmMode === 'cal' : true);
  };

  const run = () => {
    setRunning(true);
    // Let the spinner paint before the synchronous simulation blocks the main thread.
    setTimeout(() => {
      try {
        setResult(exportBundle(config));
      } finally {
        setRunning(false);
      }
    }, 30);
  };

  useEffect(() => {
    if (!result || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(W, H);
    img.data.set(result.preview);
    ctx.putImageData(img, 0, 0);
  }, [result]);

  const base = result?.isp.baseline.metrics;
  const cand = result?.isp.candidate.metrics;
  const rows: [string, string, number | undefined, number | undefined][] = [
    ['Highlight clipping', '%', base?.highlight_clipping_pct, cand?.highlight_clipping_pct],
    ['Shadow noise floor', 'dB', base?.shadow_noise_floor_db, cand?.shadow_noise_floor_db],
    ['AWB Delta-E (neutrals)', '', base?.awb_delta_e, cand?.awb_delta_e],
    ['Edge MTF50', 'cy/px', base?.edge_mtf50, cand?.edge_mtf50],
  ];
  const dropped = result?.trace.frames.filter((f) => f.dropped).length ?? 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <section className="surface-card space-y-4 rounded-2xl p-4 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[var(--txt-primary)]">
          <FlaskConical className="h-4 w-4 text-sky-500" /> Camera Twin (simulation)
        </div>
        <p className="text-[var(--txt-muted)]">
          A software model of sensor, SerDes link, V4L2 queue and ISP. It emits the same three JSON documents as the fixtures,
          so the Worker analyses simulated runs exactly like captured ones. No values here come from real hardware.
        </p>
        <label className="block">
          <span className="text-[var(--txt-faint)]">Preset</span>
          <select className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2" defaultValue="" onChange={(e) => applyPreset(e.target.value)}>
            <option value="" disabled>Choose a scenario</option>
            {TWIN_SCENARIOS.map((s) => (<option key={s.id} value={s.id}>{s.title}</option>))}
          </select>
        </label>
        <label className="block">
          <span className="text-[var(--txt-faint)]">Hardware</span>
          <select className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2" value={hardware} onChange={(e) => setHardware(e.target.value as TwinHardware)}>
            {(Object.keys(HARDWARE) as TwinHardware[]).map((k) => (<option key={k} value={k}>{HARDWARE[k].label}</option>))}
          </select>
        </label>
        <fieldset className="space-y-1">
          <legend className="text-[var(--txt-faint)]">Injected faults</legend>
          {FAULTS.map((k) => (
            <label key={k} className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(enabled[k])} onChange={(e) => setEnabled({ ...enabled, [k]: e.target.checked })} />
              {SCENARIOS[k].label}
            </label>
          ))}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={dma} onChange={(e) => setDma(e.target.checked)} />
            V4L2 consumer stall and IRQ storm
          </label>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[var(--txt-faint)]">Illuminant</span>
            <select className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2" value={illum} onChange={(e) => setIllum(e.target.value as 'D65' | 'A' | 'CWF')}>
              <option value="D65">D65 daylight</option><option value="A">A tungsten</option><option value="CWF">CWF fluorescent</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[var(--txt-faint)]">Frames</span>
            <select className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2" value={frames} onChange={(e) => setFrames(Number(e.target.value))}>
              <option value={60}>60 (faults after frame 60 not reached)</option><option value={120}>120</option>
            </select>
          </label>
        </div>
        <label className="block">
          <span className="text-[var(--txt-faint)]">Scene brightness {brightness.toFixed(2)}</span>
          <input className="w-full" type="range" min={0.02} max={1.5} step={0.02} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} />
        </label>
        <label className="block">
          <span className="text-[var(--txt-faint)]">Analogue gain {gain.toFixed(1)}x</span>
          <input className="w-full" type="range" min={1} max={16} step={0.5} value={gain} onChange={(e) => setGain(Number(e.target.value))} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={tuned} onChange={(e) => setTuned(e.target.checked)} />
          Tuned ISP (BLC, DPC, LSC, AWB, calibrated CCM, NR)
        </label>
        <button type="button" onClick={run} disabled={running} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 py-2 font-medium text-white transition hover:bg-sky-500 disabled:opacity-60">
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {running ? 'Simulating' : 'Run simulation'}
        </button>
      </section>

      <section className="space-y-4">
        {!result && (
          <div className="surface-card rounded-2xl p-6 text-xs text-[var(--txt-muted)]">
            Pick a preset or set faults, then run the simulation. The result can be sent to the Live Check analyser or downloaded as a bundle for the Python CLI.
          </div>
        )}
        {result && (
          <>
            <div className="grid gap-4 md:grid-cols-[336px_1fr]">
              <div className="surface-card rounded-2xl p-3">
                <canvas ref={canvasRef} width={W} height={H} className="w-full rounded-lg bg-black" aria-label="Simulated ISP output" />
                <p className="mt-2 text-[10px] text-[var(--txt-faint)]">Simulated ISP output (candidate). 320x240 synthetic chart.</p>
              </div>
              <div className="surface-card rounded-2xl p-4 text-xs">
                <div className="mb-2 font-semibold text-[var(--txt-primary)]">Image quality, golden vs candidate</div>
                <table className="w-full">
                  <thead><tr className="text-left text-[var(--txt-faint)]"><th className="py-1">Metric</th><th>Golden</th><th>Candidate</th></tr></thead>
                  <tbody>
                    {rows.map(([label, unit, b, c]) => (
                      <tr key={label} className="border-t border-[var(--border-muted)]">
                        <td className="py-1">{label}</td>
                        <td className="font-mono">{b} {unit}</td>
                        <td className="font-mono">{c} {unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-[var(--bg-inset)] p-2"><div className="font-mono text-sm">{result.serdes.link_health?.link_margin_db}</div><div className="text-[10px] text-[var(--txt-faint)]">link margin dB</div></div>
                  <div className="rounded-lg bg-[var(--bg-inset)] p-2"><div className="font-mono text-sm">{dropped}</div><div className="text-[10px] text-[var(--txt-faint)]">dropped frames</div></div>
                  <div className="rounded-lg bg-[var(--bg-inset)] p-2"><div className="font-mono text-sm">{result.trace.pcap_csi_summary?.csi_crc_errors}</div><div className="text-[10px] text-[var(--txt-faint)]">CSI CRC errors</div></div>
                </div>
              </div>
            </div>

            <div className="surface-card rounded-2xl p-4 text-xs">
              <div className="mb-2 font-semibold text-[var(--txt-primary)]">Frame timeline</div>
              <div className="flex flex-wrap gap-[2px]" aria-label="Per-frame diagnostic status">
                {result.frameStatus.map((s) => (
                  <span key={s.frame} title={`frame ${s.frame}${s.bad.length ? ': ' + s.bad.join(', ') : ': ok'}`}
                    className={`h-3 w-2 rounded-sm ${s.bad.length ? 'bg-rose-500' : 'bg-emerald-500/70'}`} />
                ))}
              </div>
              <div className="mt-3 font-semibold text-[var(--txt-primary)]">Diagnostic trouble codes (simulated ECU)</div>
              {result.twin.dtcs.length === 0 ? (
                <p className="mt-1 text-[var(--txt-muted)]">No confirmed DTC.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {result.twin.dtcs.map((d) => (
                    <li key={d.code} className="font-mono">{d.code} {d.name}, confirmed at frame {d.confirmed_frame}{d.healed_frame != null ? `, healed at ${d.healed_frame}` : ''}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onAnalyze({ serdes: result.serdes, trace: result.trace, isp: result.isp })} disabled={!workerReady}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50">
                <Send className="h-4 w-4" /> Analyze this run in Live Check
              </button>
              <button type="button" onClick={() => download('twin_bundle.json', { serdes: result.serdes, trace: result.trace, isp: result.isp })}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium text-[var(--txt-secondary)] transition hover:bg-[var(--bg-hover)]">
                <Download className="h-4 w-4" /> Download bundle
              </button>
              {!workerReady && <span className="self-center text-[11px] text-[var(--txt-faint)]">Connect the Worker to enable analysis.</span>}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
