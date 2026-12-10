import React, { useState } from 'react';
import { Activity, Cpu, Database, Eye, ShieldAlert } from 'lucide-react';
import type { LinuxTraceLog, TraceFrameTelemetry, TraceReport } from '../types/diagnostics';
import {
  EmptyNominalBanner,
  FindingCard,
  MetricTile,
  SeverityBadge,
  StatusBadge,
} from './StatusBadge';

interface MediaTraceProfilerTabProps {
  trace: LinuxTraceLog;
  report: TraceReport;
  telemetrySvg: string;
}

function sanitizeSvgDataUri(rawSvg: string): string | null {
  const trimmed = rawSvg.trim();
  if (!trimmed.toLowerCase().includes('<svg')) return null;
  const cleaned = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleaned)}`;
}

export const MediaTraceProfilerTab: React.FC<MediaTraceProfilerTabProps> = ({
  trace,
  report,
  telemetrySvg,
}) => {
  const [hoveredFrame, setHoveredFrame] = useState<TraceFrameTelemetry | null>(null);
  const [showRawSvg, setShowRawSvg] = useState(false);

  const frames = trace.frames ?? [];
  const m = report.metrics;

  const dropStatus = m.dropped_frames > 0 ? 'FAIL' : 'PASS';
  const dmaStatus =
    m.min_dmabuf_free_count === 0 || m.dmabuf_starvation_events > 0
      ? 'FAIL'
      : m.min_dmabuf_free_count <= 1
        ? 'WARN'
        : 'PASS';
  const latStatus =
    m.latency_ms_max > 25.0 || m.max_spike_over_baseline_ms >= 15.0
      ? 'FAIL'
      : m.max_spike_over_baseline_ms >= 8.0 || m.latency_ms_p95 > 18.0
        ? 'WARN'
        : 'PASS';
  const jitStatus =
    m.vsync_jitter_ms_p95 > 3.0 || m.vsync_jitter_ms_max > 6.0
      ? 'FAIL'
      : m.vsync_jitter_ms_p95 > 1.5 || m.vsync_jitter_ms_max > 3.5
        ? 'WARN'
        : 'PASS';
  const crcStatus =
    m.csi_crc_errors > 0 || m.csi_ecc_errors > 10
      ? 'FAIL'
      : m.csi_ecc_errors > 0
        ? 'WARN'
        : 'PASS';

  const w = 900;
  const h = 250;
  const padL = 54;
  const padR = 24;
  const padT = 24;
  const padB = 34;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const maxLat = Math.max(32, Math.ceil(m.latency_ms_max + 4));

  const sx = (idx: number) => padL + (idx / Math.max(1, frames.length - 1)) * pw;
  const syLat = (val: number) => padT + ph - (Math.min(maxLat, Math.max(0, val)) / maxLat) * ph;
  const syJit = (val: number) => padT + ph - (Math.min(8, Math.max(0, val)) / 8) * ph;

  const latPoints = frames.map((f, i) => `${sx(i).toFixed(1)},${syLat(f.latency_ms).toFixed(1)}`).join(' ');
  const jitPoints = frames.map((f, i) => `${sx(i).toFixed(1)},${syJit(f.vsync_jitter_ms).toFixed(1)}`).join(' ');

  const dmaH = 160;
  const dmaPh = dmaH - 44;
  const maxRing = Math.max(4, m.dmabuf_ring_size || 4);
  const syDma = (freeCount: number) => 16 + dmaPh - (Math.min(maxRing, Math.max(0, freeCount)) / maxRing) * dmaPh;
  const dmaPoints = frames.map((f, i) => `${sx(i).toFixed(1)},${syDma(f.dmabuf_free_count).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-6">
      {/* KPI Telemetry Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <MetricTile
          label="Frame Drops"
          value={`${m.dropped_frames} / ${m.total_frames}`}
          subvalue={`Drop rate: ${m.drop_rate_pct.toFixed(2)}% @ ${m.target_fps}fps (${m.cadence_ms}ms)`}
          status={dropStatus}
        />
        <MetricTile
          label="Pipeline Latency"
          value={`${m.latency_ms_max.toFixed(1)} ms max`}
          subvalue={`avg ${m.latency_ms_avg.toFixed(1)}ms · p95 ${m.latency_ms_p95.toFixed(1)}ms (+${m.max_spike_over_baseline_ms.toFixed(1)}ms)`}
          status={latStatus}
        />
        <MetricTile
          label="VSync Jitter"
          value={`${m.vsync_jitter_ms_p95.toFixed(2)} ms p95`}
          subvalue={`max ${m.vsync_jitter_ms_max.toFixed(2)} ms · nominal ${m.cadence_ms}ms`}
          status={jitStatus}
        />
        <MetricTile
          label="DMA-BUF Free Min"
          value={`${m.min_dmabuf_free_count} / ${m.dmabuf_ring_size}`}
          subvalue={`Starvations: ${m.dmabuf_starvation_events} (${m.v4l2_allocator})`}
          status={dmaStatus}
        />
        <MetricTile
          label="CSI-2 CRC / ECC"
          value={`${m.csi_crc_errors} / ${m.csi_ecc_errors}`}
          subvalue={`IRQ max ${m.max_irq_delay_ms.toFixed(1)}ms · Sched ${m.max_sched_latency_ms.toFixed(1)}ms`}
          status={crcStatus}
        />
      </div>

      {/* Chart 1: Frame-to-Frame Latency & VSync Jitter */}
      <div className="surface-card mt-6 rounded-md p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
              <Activity className="txt-accent h-4 w-4" />
              Frame-to-Frame Pipeline Latency &amp; VSync Jitter Profiler
            </h3>
            <p className="txt-muted text-xs">
              Hover over frames to inspect per-frame latency, VSync jitter, DMA-BUF free count, and dropped frame markers.
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono-tabular">
            <span className="txt-accent flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-sky-500" /> Latency (ms)
            </span>
            <span className="txt-warn flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-amber-500" /> VSync Jitter (scaled 0–8ms)
            </span>
            <span className="txt-crit flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Dropped Frame
            </span>
          </div>
        </div>

        <div className="relative overflow-x-auto">
          <svg
            viewBox={`0 0 ${w} ${h}`}
            className="surface-scope w-full min-w-[680px] rounded"
            onMouseLeave={() => setHoveredFrame(null)}
          >
            {[0, 10, 20, 25, 30].map((v) => {
              if (v > maxLat) return null;
              const y = syLat(v);
              return (
                <g key={v}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={w - padR}
                    y2={y}
                    stroke={v === 25 ? '#f43f5e' : '#1e293b'}
                    strokeWidth={v === 25 ? 1.2 : 1}
                    strokeDasharray={v === 25 ? '4,4' : undefined}
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    fill={v === 25 ? '#fb7185' : '#64748b'}
                    fontSize="10"
                    fontFamily="monospace"
                    textAnchor="end"
                  >
                    {v}ms
                  </text>
                </g>
              );
            })}

            {m.baseline_latency_ms + 15 <= maxLat && (
              <line
                x1={padL}
                y1={syLat(m.baseline_latency_ms + 15)}
                x2={w - padR}
                y2={syLat(m.baseline_latency_ms + 15)}
                stroke="#f59e0b"
                strokeWidth="1"
                strokeDasharray="4,4"
              />
            )}

            <polyline fill="none" stroke="#f59e0b" strokeWidth="1.4" strokeOpacity="0.75" points={jitPoints} />
            <polyline fill="none" stroke="#38bdf8" strokeWidth="2" points={latPoints} />

            {frames.map((f, idx) => {
              const x = sx(idx);
              const y = syLat(f.latency_ms);
              const sliceW = pw / Math.max(1, frames.length);
              return (
                <g key={f.frame_id}>
                  {f.dropped && (
                    <>
                      <line x1={x} y1={padT} x2={x} y2={padT + ph} stroke="#f43f5e" strokeOpacity="0.4" strokeWidth="1.5" />
                      <circle cx={x} cy={y} r="4.5" fill="#f43f5e" stroke="#090d14" strokeWidth="1.5" />
                    </>
                  )}
                  <rect
                    x={x - sliceW / 2}
                    y={padT}
                    width={Math.max(4, sliceW)}
                    height={ph}
                    fill="transparent"
                    onMouseEnter={() => setHoveredFrame(f)}
                  />
                </g>
              );
            })}

            {hoveredFrame && (
              <line
                x1={sx(Math.max(0, frames.findIndex((x) => x.frame_id === hoveredFrame.frame_id)))}
                y1={padT}
                x2={sx(Math.max(0, frames.findIndex((x) => x.frame_id === hoveredFrame.frame_id)))}
                y2={padT + ph}
                stroke="#94a3b8"
                strokeWidth="1"
                strokeDasharray="2,2"
              />
            )}

            <text x={padL} y={h - 10} fill="#64748b" fontSize="10" fontFamily="monospace">
              Frame {frames[0]?.frame_id ?? 0} ({frames[0]?.ts_ms ?? 0} ms)
            </text>
            <text x={w - padR} y={h - 10} fill="#64748b" fontSize="10" fontFamily="monospace" textAnchor="end">
              Frame {frames[frames.length - 1]?.frame_id ?? 119} ({frames[frames.length - 1]?.ts_ms ?? 4000} ms)
            </text>
          </svg>

          <div className="surface-inset mt-2 flex flex-wrap items-center justify-between gap-2 rounded px-3 py-2 text-xs font-mono-tabular">
            {hoveredFrame ? (
              <>
                <span className="txt-accent font-semibold">
                  FRAME #{hoveredFrame.frame_id} @ {hoveredFrame.ts_ms.toFixed(2)} ms
                </span>
                <span className="txt-primary">
                  Latency: <b>{hoveredFrame.latency_ms.toFixed(2)}ms</b> · Jitter:{' '}
                  <b>{hoveredFrame.vsync_jitter_ms.toFixed(2)}ms</b> · DMA Free:{' '}
                  <b className={hoveredFrame.dmabuf_free_count <= 1 ? 'txt-crit' : 'txt-ok'}>
                    {hoveredFrame.dmabuf_free_count}
                  </b>
                </span>
                <span className="txt-secondary">
                  {hoveredFrame.dropped ? (
                    <span className="txt-crit font-semibold">
                      [DROPPED: {hoveredFrame.drop_reason ?? 'Dropped'}]
                    </span>
                  ) : (
                    <span className="txt-ok">[DELIVERED]</span>
                  )}
                </span>
              </>
            ) : (
              <span className="txt-faint">
                Hover chart to inspect frame telemetry · Allocator {m.v4l2_allocator} ({m.dmabuf_ring_size}-buffer ring) · Nominal {m.baseline_latency_ms.toFixed(1)} ms
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Chart 2: V4L2 DMA-BUF Queue Depth */}
      <div className="surface-card mt-6 rounded-md p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
              <Database className="txt-ok h-4 w-4" />
              V4L2 DMA-BUF Ring Queue Depth ({m.v4l2_allocator}, {m.dmabuf_ring_size}-Buffer Ring)
            </h3>
            <p className="txt-muted text-xs">
              Tracks available kernel capture buffers per frame. Drops to ≤1 trigger starvation alarms; 0 causes immediate V4L2 frame discard.
            </p>
          </div>
          <StatusBadge status={dmaStatus} size="md" />
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${w} ${dmaH}`}
            className="surface-scope w-full min-w-[680px] rounded"
          >
            {Array.from({ length: maxRing + 1 }, (_, n) => (
              <g key={n}>
                <line
                  x1={padL}
                  y1={syDma(n)}
                  x2={w - padR}
                  y2={syDma(n)}
                  stroke={n === 1 ? '#f59e0b' : n === 0 ? '#f43f5e' : '#1e293b'}
                  strokeWidth={n <= 1 ? 1.1 : 1}
                  strokeDasharray={n === 1 ? '4,4' : undefined}
                />
                <text
                  x={padL - 8}
                  y={syDma(n) + 4}
                  fill={n === 0 ? '#fb7185' : '#64748b'}
                  fontSize="10"
                  fontFamily="monospace"
                  textAnchor="end"
                >
                  {n} buf
                </text>
              </g>
            ))}

            <polyline fill="none" stroke="#10b981" strokeWidth="2" points={dmaPoints} />

            {frames.map((f, idx) =>
              f.dmabuf_free_count <= 1 ? (
                <circle
                  key={f.frame_id}
                  cx={sx(idx)}
                  cy={syDma(f.dmabuf_free_count)}
                  r="4"
                  fill={f.dmabuf_free_count === 0 ? '#f43f5e' : '#f59e0b'}
                />
              ) : null
            )}
          </svg>
        </div>
      </div>

      {/* Bottleneck Events + Raw SVG */}
      <div className="surface-card mt-6 rounded-md p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
            <Cpu className="txt-warn h-4 w-4" />
            Bottleneck, IRQ &amp; CSI-2 Event Log ({(trace.events ?? []).length})
          </h3>
          <button
            onClick={() => setShowRawSvg((v) => !v)}
            className="theme-btn inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs"
          >
            <Eye className="txt-accent h-3.5 w-3.5" />
            {showRawSvg ? 'Hide Bundled SVG Snapshot' : 'View Bundled telemetry_chart.svg'}
          </button>
        </div>

        {showRawSvg && (() => {
          const safeSrc = sanitizeSvgDataUri(telemetrySvg);
          return (
            <div className="surface-scope mt-3 overflow-x-auto rounded p-3">
              {safeSrc ? (
                <img
                  src={safeSrc}
                  alt="Bundled telemetry waveform chart"
                  className="h-auto max-w-full rounded"
                />
              ) : (
                <p className="text-xs text-amber-500">Invalid or unsafe SVG telemetry asset.</p>
              )}
            </div>
          );
        })()}

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-theme txt-muted border-b text-[11px] uppercase tracking-wider">
                <th className="py-2 pr-3">Time (ms)</th>
                <th className="py-2 pr-3">Event Type / CPU</th>
                <th className="py-2 pr-3">IRQ / Sched (ms)</th>
                <th className="py-2 pr-3">Detail</th>
                <th className="py-2 text-right">Severity</th>
              </tr>
            </thead>
            <tbody className="font-mono-tabular">
              {(trace.events ?? []).map((ev, i) => {
                const isCrit =
                  ev.type.includes('starvation') ||
                  ev.type.includes('csi_error') ||
                  (ev.irq_delay_ms ?? 0) > 3.0 ||
                  (ev.sched_latency_ms ?? 0) > 5.0;
                return (
                  <tr key={`${ev.ts_ms}-${i}`} className="surface-hover border-theme-muted border-b last:border-b-0">
                    <td className="txt-secondary py-2 pr-3">{ev.ts_ms.toFixed(1)}</td>
                    <td className="txt-accent py-2 pr-3">
                      {ev.type} {ev.cpu !== undefined ? `· CPU${ev.cpu}` : ''}
                    </td>
                    <td className="txt-secondary py-2 pr-3">
                      IRQ {ev.irq_delay_ms?.toFixed(2) ?? '--'} / Sched{' '}
                      {ev.sched_latency_ms?.toFixed(2) ?? '--'}
                    </td>
                    <td className="txt-primary py-2 pr-3 font-sans">{ev.detail}</td>
                    <td className="py-2 text-right">
                      <SeverityBadge severity={isCrit ? 'CRITICAL' : 'INFO'} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Findings */}
      <div className="mt-6 space-y-2.5">
        <h3 className="txt-muted flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
          <ShieldAlert className="txt-muted h-4 w-4" />
          Linux Media Trace Diagnostic Findings ({report.findings.length})
        </h3>
        {report.findings.length === 0 ? (
          <EmptyNominalBanner message="Frame cadence, VSync jitter, DMA-BUF queue depth, kernel IRQ/scheduler latency, and CSI-2 PCAP CRC/ECC checks are all nominal." />
        ) : (
          report.findings.map((f) => <FindingCard key={f.id} finding={f} />)
        )}
      </div>
    </div>
  );
};
