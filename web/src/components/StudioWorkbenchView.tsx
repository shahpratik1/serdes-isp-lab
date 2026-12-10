import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Cpu,
  Eye,
  Pause,
  Play,
  Sliders,
} from 'lucide-react';
import { WORKBENCH_SCENARIOS } from '../../../shared/engine/scenarioRunner';
import {
  WORKBENCH_PROXY_HEIGHT,
  WORKBENCH_PROXY_WIDTH,
  computeRequiredLinkMbps,
  createDefaultWorkbenchConfig,
  type DualVisionTelemetrySnapshot,
  type SavedPresetRecord,
  type WorkbenchPipelineConfig,
} from '../../../shared/workbench';
import { savePresetWithFallback } from '../api/presetStorageClient';
import {
  WasmPipelineWorkerClient,
  sliceSlotBuffer,
  type FrameReadyEvent,
} from '../workers/pipelineClient';
import { StudioChainControls, type LeftChainTab } from './StudioChainControls';

interface StudioWorkbenchViewProps {
  config: WorkbenchPipelineConfig;
  onChangeConfig: (next: WorkbenchPipelineConfig) => void;
  onTelemetryUpdate: (snapshot: DualVisionTelemetrySnapshot) => void;
  workerUrl: string;
  onPresetSaved?: (saved: SavedPresetRecord, notice?: string) => void;
}

type VisionCompareMode = 'side-by-side' | 'split-wipe';
const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

export function StudioWorkbenchView({
  config,
  onChangeConfig,
  onTelemetryUpdate,
  workerUrl,
  onPresetSaved,
}: StudioWorkbenchViewProps) {
  const [chainTab, setChainTab] = useState<LeftChainTab>('imager');
  const [playing, setPlaying] = useState(true);
  const [compareMode, setCompareMode] = useState<VisionCompareMode>('side-by-side');
  const [wipePct, setWipePct] = useState(50);
  const [showRoiOverlay, setShowRoiOverlay] = useState(true);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [wasmReady, setWasmReady] = useState(false);
  const [telemetry, setTelemetry] = useState<DualVisionTelemetrySnapshot | null>(null);
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [uploadedInfo, setUploadedInfo] = useState<string | null>(null);

  const humanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const machineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const splitCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const splitScratchRef = useRef<Uint8ClampedArray<ArrayBuffer> | null>(null);
  const workerClientRef = useRef<WasmPipelineWorkerClient | null>(null);

  const playingRef = useRef(playing);
  const configRef = useRef(config);
  const seqRef = useRef(0);
  const lastHudEmitRef = useRef(0);
  const wipePctRef = useRef(wipePct);
  const showRoiRef = useRef(showRoiOverlay);
  const compareModeRef = useRef(compareMode);

  playingRef.current = playing;
  configRef.current = config;
  wipePctRef.current = Math.max(0, Math.min(100, wipePct));
  showRoiRef.current = showRoiOverlay;
  compareModeRef.current = compareMode;

  const paintFrame = useCallback(
    (evt: FrameReadyEvent) => {
      try {
        const { humanRgba, machineRgba } = sliceSlotBuffer(evt.buffer, evt.width, evt.height);

        if (compareModeRef.current === 'side-by-side') {
          const hCtx = humanCanvasRef.current?.getContext('2d');
          if (hCtx) {
            hCtx.putImageData(new ImageData(humanRgba, evt.width, evt.height), 0, 0);
          }
          const mCtx = machineCanvasRef.current?.getContext('2d');
          if (mCtx) {
            mCtx.putImageData(new ImageData(machineRgba, evt.width, evt.height), 0, 0);
            if (showRoiRef.current) {
              drawPerceptionOverlay(mCtx, evt.telemetry, evt.width, evt.height);
            }
          }
        } else {
          const sCtx = splitCanvasRef.current?.getContext('2d');
          if (sCtx) {
            const splitX = Math.max(
              0,
              Math.min(evt.width, Math.floor((wipePctRef.current / 100) * evt.width))
            );
            if (!splitScratchRef.current || splitScratchRef.current.length !== humanRgba.length) {
              splitScratchRef.current = new Uint8ClampedArray(new ArrayBuffer(humanRgba.length));
            }
            const merged = splitScratchRef.current;
            for (let y = 0; y < evt.height; y += 1) {
              const rowStart = y * evt.width * 4;
              const splitByte = splitX * 4;
              merged.set(humanRgba.subarray(rowStart, rowStart + splitByte), rowStart);
              merged.set(
                machineRgba.subarray(rowStart + splitByte, rowStart + evt.width * 4),
                rowStart + splitByte
              );
            }
            sCtx.putImageData(new ImageData(merged, evt.width, evt.height), 0, 0);
            if (showRoiRef.current) {
              drawPerceptionOverlay(sCtx, evt.telemetry, evt.width, evt.height);
            }
          }
        }

        const now = performance.now();
        if (now - lastHudEmitRef.current > 75 || evt.seq <= 1) {
          lastHudEmitRef.current = now;
          setTelemetry(evt.telemetry);
          onTelemetryUpdate(evt.telemetry);
        }
      } finally {
        workerClientRef.current?.releaseSlot(evt.buffer);
      }
    },
    [onTelemetryUpdate]
  );

  useEffect(() => {
    let cancelled = false;
    const client = new WasmPipelineWorkerClient(WORKBENCH_PROXY_WIDTH, WORKBENCH_PROXY_HEIGHT, 3);
    workerClientRef.current = client;

    let rafId = 0;
    let lastStepMs = 0;

    void client
      .init(
        (evt) => {
          if (!cancelled) paintFrame(evt);
        },
        (err) => {
          if (!cancelled) setWorkerError(err);
        }
      )
      .then(() => {
        if (cancelled) return;
        setWasmReady(true);
        setWorkerError(null);
        client.setConfig(configRef.current);
        client.requestStep(++seqRef.current, true);
      })
      .catch((err) => {
        if (!cancelled) {
          setWorkerError(err instanceof Error ? err.message : 'WASM Worker initialization failed');
        }
      });

    const loop = (now: number) => {
      if (!cancelled && playingRef.current && client.isReady() && now - lastStepMs >= 55) {
        lastStepMs = now;
        client.requestStep(++seqRef.current);
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      client.dispose();
      workerClientRef.current = null;
    };
  }, [paintFrame]);

  useEffect(() => {
    const client = workerClientRef.current;
    if (!client || !wasmReady) return;
    client.setConfig(config);
    if (!playing) {
      client.requestStep(++seqRef.current);
    }
  }, [config, wasmReady, playing]);

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      setWorkerError('Uploaded frame must be 5 MB or smaller.');
      return;
    }
    if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
      setWorkerError('SVG files are disallowed for raw Bayer upload; use PNG, JPEG, or WebP.');
      return;
    }

    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      const offscreen = document.createElement('canvas');
      offscreen.width = WORKBENCH_PROXY_WIDTH;
      offscreen.height = WORKBENCH_PROXY_HEIGHT;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.drawImage(bitmap, 0, 0, WORKBENCH_PROXY_WIDTH, WORKBENCH_PROXY_HEIGHT);
      const rgba = ctx.getImageData(0, 0, WORKBENCH_PROXY_WIDTH, WORKBENCH_PROXY_HEIGHT).data;

      const bitDepth = Math.max(10, Math.min(16, config.imager.rawBitDepth));
      const maxVal = (1 << bitDepth) - 1;
      const bayer = new Uint16Array(WORKBENCH_PROXY_WIDTH * WORKBENCH_PROXY_HEIGHT);
      for (let y = 0; y < WORKBENCH_PROXY_HEIGHT; y += 1) {
        for (let x = 0; x < WORKBENCH_PROXY_WIDTH; x += 1) {
          const i = y * WORKBENCH_PROXY_WIDTH + x;
          const p = i * 4;
          const phase = ((y & 1) << 1) | (x & 1);
          const ch = phase === 0 ? rgba[p]! : phase === 3 ? rgba[p + 2]! : rgba[p + 1]!;
          bayer[i] = Math.round((ch / 255) * maxVal);
        }
      }
      workerClientRef.current?.setUploadedBayer(bayer);
      workerClientRef.current?.requestStep(++seqRef.current, true);
      setWorkerError(null);
      setUploadedInfo(`${file.name} (${WORKBENCH_PROXY_WIDTH}x${WORKBENCH_PROXY_HEIGHT} RGGB)`);
    } catch (err) {
      setWorkerError(err instanceof Error ? err.message : 'Failed to decode uploaded image');
    } finally {
      bitmap?.close();
    }
  };

  const handleSavePreset = async () => {
    const name =
      presetNameDraft.trim() ||
      `${config.imager.imagerId} · ${config.imager.sceneId} · ${config.serdes.protocol}`;
    try {
      const res = await savePresetWithFallback(workerUrl, {
        name,
        author: 'Principal Engineer',
        config,
        osTarget: 'autosar_adaptive',
      });
      setSaveMessage(res.syncNotice ?? `Saved "${res.preset.name}" (${res.storageMode})`);
      setPresetNameDraft('');
      onPresetSaved?.(res.preset, res.syncNotice);
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Failed to save preset');
    }
  };

  const requiredMbps = telemetry?.requiredLinkMbps ?? computeRequiredLinkMbps(config.imager);
  const frameBudgetMs = Math.round((1000 / Math.max(1, config.imager.targetFps)) * 100) / 100;
  const totalLatencyMs = telemetry?.stageLatenciesMs.total ?? 0;

  return (
    <div className="space-y-4">
      <section className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
            <Cpu className="h-4 w-4 text-sky-500" />
            WASM Web Worker Pipeline
          </span>
          <span className="pill-accent rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold">
            Transferable Ping-Pong · No SharedArrayBuffer
          </span>
          {wasmReady ? (
            <span className="pill-ok rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold">
              WASM Active ({WORKBENCH_PROXY_WIDTH}×{WORKBENCH_PROXY_HEIGHT})
            </span>
          ) : (
            <span className="pill-warn rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold">
              Initializing WASM...
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {WORKBENCH_SCENARIOS.map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => {
                onChangeConfig(sc.config);
                setUploadedInfo(null);
                workerClientRef.current?.clearUploadedBayer();
                workerClientRef.current?.setConfig(sc.config);
                workerClientRef.current?.requestStep(++seqRef.current, true);
              }}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition hover:border-sky-500"
            >
              {sc.title.split('(')[0]?.trim()}
            </button>
          ))}
        </div>
      </section>

      {workerError && (
        <div className="pill-crit flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Web Worker / WASM Error: {workerError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <StudioChainControls
          chainTab={chainTab}
          onChangeChainTab={setChainTab}
          config={config}
          onChangeConfig={onChangeConfig}
          uploadedInfo={uploadedInfo}
          onUploadImage={(e) => void handleUploadImage(e)}
          onClearUploadedImage={() => {
            setUploadedInfo(null);
            workerClientRef.current?.clearUploadedBayer();
            workerClientRef.current?.requestStep(++seqRef.current, true);
          }}
          onResetDefaults={() => {
            const def = createDefaultWorkbenchConfig();
            setUploadedInfo(null);
            onChangeConfig(def);
            workerClientRef.current?.clearUploadedBayer();
            workerClientRef.current?.setConfig(def);
            workerClientRef.current?.requestStep(++seqRef.current, true);
          }}
        />

        <section className="space-y-4 lg:col-span-8">
          <div className="surface-card rounded-2xl p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-700"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {playing ? 'Pause Stream' : 'Resume Stream'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    workerClientRef.current?.requestStep(++seqRef.current);
                  }}
                  className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                >
                  Step Frame
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCompareMode((m) => (m === 'side-by-side' ? 'split-wipe' : 'side-by-side'))
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                >
                  <Sliders className="h-3.5 w-3.5" />
                  {compareMode === 'side-by-side' ? 'Switch to Split Wipe' : 'Switch to Side-by-Side'}
                </button>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={showRoiOverlay}
                    onChange={(e) => setShowRoiOverlay(e.target.checked)}
                  />
                  ADAS ROI Overlay
                </label>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={presetNameDraft}
                  onChange={(e) => setPresetNameDraft(e.target.value)}
                  placeholder="Preset name..."
                  className="theme-input w-40 rounded-lg px-2.5 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleSavePreset()}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Save Preset
                </button>
              </div>
            </div>

            {saveMessage && (
              <div className="mb-3 flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                <span>{saveMessage}</span>
              </div>
            )}

            {compareMode === 'side-by-side' ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                      <Eye className="h-3.5 w-3.5 text-sky-500" />
                      Human Vision (HMI Display · Gamma {config.isp.humanGamma.toFixed(1)})
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      Clip: {telemetry?.humanHighlightClippingPct ?? 0}%
                    </span>
                  </div>
                  <canvas
                    ref={humanCanvasRef}
                    width={WORKBENCH_PROXY_WIDTH}
                    height={WORKBENCH_PROXY_HEIGHT}
                    className="h-auto w-full rounded-xl border border-[var(--border-subtle)] bg-slate-950"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                      <Activity className="h-3.5 w-3.5 text-emerald-500" />
                      Machine Vision (ADAS Linear HDR · Conf{' '}
                      {Math.round((telemetry?.machineConfidenceAvg ?? 0) * 100)}%)
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      HDR Clip: {telemetry?.machineHighlightClippingPct ?? 0}% · Stab{' '}
                      {telemetry?.machineBoxStabilityPct ?? 0}%
                    </span>
                  </div>
                  <canvas
                    ref={machineCanvasRef}
                    width={WORKBENCH_PROXY_WIDTH}
                    height={WORKBENCH_PROXY_HEIGHT}
                    className="h-auto w-full rounded-xl border border-[var(--border-subtle)] bg-slate-950"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span>Left: Human HMI Display | Right: Machine Vision Linear HDR</span>
                  <span className="font-mono">Wipe: {wipePct}%</span>
                </div>
                <canvas
                  ref={splitCanvasRef}
                  width={WORKBENCH_PROXY_WIDTH}
                  height={WORKBENCH_PROXY_HEIGHT}
                  className="mx-auto h-auto w-full max-w-2xl rounded-xl border border-[var(--border-subtle)] bg-slate-950"
                />
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={wipePct}
                  onChange={(e) => setWipePct(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="surface-card space-y-3 rounded-2xl p-4 shadow-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Real-Time Link & Latency Budget ({totalLatencyMs.toFixed(1)} ms / {frameBudgetMs} ms)
              </h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <StatPill
                  label="SerDes BW Util"
                  value={`${telemetry?.bandwidthUtilizationPct ?? 0}%`}
                  sub={`${requiredMbps} / ${config.serdes.capacityMbps} Mbps`}
                  status={telemetry?.bandwidthOverrun ? 'crit' : 'ok'}
                />
                <StatPill
                  label="CRC / ECC / Drops"
                  value={`${telemetry?.crcErrors ?? 0} / ${telemetry?.eccCorrected ?? 0} / ${telemetry?.packetDrops ?? 0}`}
                  sub={telemetry?.lockLost ? 'LOCK LOST' : 'Link Locked'}
                  status={
                    telemetry?.lockLost || (telemetry?.crcErrors ?? 0) > 2
                      ? 'crit'
                      : (telemetry?.eccCorrected ?? 0) > 0
                        ? 'warn'
                        : 'ok'
                  }
                />
                <StatPill
                  label="Shadow Noise & AWB ΔE"
                  value={`${telemetry?.shadowNoiseFloorDb ?? -42} dB`}
                  sub={`AWB ΔE ${telemetry?.awbDeltaE ?? 0}`}
                  status={(telemetry?.shadowNoiseFloorDb ?? -42) > -34 ? 'crit' : 'ok'}
                />
                <StatPill
                  label="Edge MTF50 & DMA Free"
                  value={`${telemetry?.edgeMtf50 ?? 0}`}
                  sub={`DMA Free ${telemetry?.dmaFreeDepth ?? 0} · Jitter ${telemetry?.vsyncJitterMs ?? 0}ms`}
                  status={(telemetry?.dmaFreeDepth ?? 4) <= 1 ? 'crit' : 'ok'}
                />
              </div>

              {telemetry && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>Stage Latency Breakdown (Imager · SerDes · DMA · ISP · Dual)</span>
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      {telemetry.stageLatenciesMs.total.toFixed(1)} ms
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    {[
                      { v: telemetry.stageLatenciesMs.imager, c: 'bg-sky-500', n: 'Imager' },
                      { v: telemetry.stageLatenciesMs.serdes, c: 'bg-indigo-500', n: 'SerDes' },
                      { v: telemetry.stageLatenciesMs.dma, c: 'bg-amber-500', n: 'DMA' },
                      { v: telemetry.stageLatenciesMs.isp, c: 'bg-emerald-500', n: 'ISP' },
                      { v: telemetry.stageLatenciesMs.dualVision, c: 'bg-cyan-400', n: 'Dual' },
                    ].map((seg) => (
                      <div
                        key={seg.n}
                        title={`${seg.n}: ${seg.v.toFixed(2)} ms`}
                        className={seg.c}
                        style={{
                          width: `${Math.min(100, (seg.v / Math.max(frameBudgetMs, telemetry.stageLatenciesMs.total)) * 100)}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="surface-card space-y-2 rounded-2xl p-4 shadow-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Dual-Vision Luminance Histograms (Sky = Human HMI, Emerald = Machine HDR)
              </h3>
              <svg viewBox="0 0 320 110" className="h-32 w-full rounded-xl bg-slate-950/90 p-2">
                {(telemetry?.humanHist ?? []).map((pct, idx) => {
                  const h = Math.max(0, Math.min(90, pct * 4.5));
                  return (
                    <rect
                      key={`h-${idx}`}
                      x={idx * 10 + 1}
                      y={100 - h}
                      width={4}
                      height={h}
                      fill="#38bdf8"
                      opacity={0.85}
                    />
                  );
                })}
                {(telemetry?.machineHist ?? []).map((pct, idx) => {
                  const h = Math.max(0, Math.min(90, pct * 4.5));
                  return (
                    <rect
                      key={`m-${idx}`}
                      x={idx * 10 + 5}
                      y={100 - h}
                      width={4}
                      height={h}
                      fill="#10b981"
                      opacity={0.85}
                    />
                  );
                })}
              </svg>
              <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                <span>0 (Deep Shadows)</span>
                <span>128 (Midtones)</span>
                <span>255 (Highlight Clip)</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function drawPerceptionOverlay(
  ctx: CanvasRenderingContext2D,
  telemetry: DualVisionTelemetrySnapshot,
  w: number,
  h: number
): void {
  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.font = '10px monospace';
  for (const roi of telemetry.rois) {
    const x = roi.xNorm * w;
    const y = roi.yNorm * h;
    const bw = roi.wNorm * w;
    const bh = roi.hNorm * h;
    ctx.strokeStyle = roi.confidence >= 0.75 ? '#34d399' : '#f59e0b';
    ctx.strokeRect(x, y, bw, bh);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(x, Math.max(0, y - 13), Math.min(w - x, 118), 13);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`${roi.label} ${(roi.confidence * 100).toFixed(0)}%`, x + 3, Math.max(10, y - 3));
  }
  ctx.restore();
}

function StatPill({
  label,
  value,
  sub,
  status,
}: {
  label: string;
  value: string;
  sub: string;
  status: 'ok' | 'warn' | 'crit';
}) {
  const pillClass = status === 'crit' ? 'pill-crit' : status === 'warn' ? 'pill-warn' : 'pill-ok';
  return (
    <div className={`rounded-xl px-2.5 py-2 ${pillClass}`}>
      <div className="text-[10px] font-medium opacity-80">{label}</div>
      <div className="mt-0.5 font-mono text-xs font-bold">{value}</div>
      <div className="mt-0.5 font-mono text-[10px] opacity-85">{sub}</div>
    </div>
  );
}
