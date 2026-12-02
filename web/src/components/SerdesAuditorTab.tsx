import React, { useState } from 'react';
import { Cpu, Layers, ShieldAlert, Zap } from 'lucide-react';
import type { SerdesConfig, SerdesReport } from '../types/diagnostics';
import {
  EmptyNominalBanner,
  FindingCard,
  MetricTile,
  StatusBadge,
} from './StatusBadge';

interface SerdesAuditorTabProps {
  config: SerdesConfig;
  report: SerdesReport;
}

type NodeSelection = 'sensor' | 'ser' | 'link' | 'deser' | 'csi2';

export const SerdesAuditorTab: React.FC<SerdesAuditorTabProps> = ({ config, report }) => {
  const [selectedNode, setSelectedNode] = useState<NodeSelection>('link');
  const m = report.metrics;

  const marginVal = m.link_margin_db ?? 0;
  const marginStatus = marginVal < 3.0 ? 'FAIL' : marginVal < 5.0 ? 'WARN' : 'PASS';
  const aeqStatus =
    !m.link_locked
      ? 'FAIL'
      : m.aeq_oscillation || !m.aeq_locked || m.aeq_retrain_count > 2
        ? 'WARN'
        : 'PASS';
  const metaStatus =
    m.metadata_offset_bytes_configured === m.metadata_offset_bytes_expected &&
    m.embedded_lines_top_configured === m.embedded_lines_top_expected &&
    m.embedded_lines_bottom_configured === m.embedded_lines_bottom_expected
      ? 'PASS'
      : 'FAIL';
  const laneStatus =
    m.tx_lanes !== m.rx_lanes ||
    Math.abs(m.tx_lane_rate_mbps - m.rx_lane_rate_mbps) > Math.max(1, m.tx_lane_rate_mbps * 0.01) ||
    m.bandwidth_utilization_pct > 100 ||
    m.vc_collisions > 0 ||
    m.vc_mismatches > 0
      ? 'FAIL'
      : m.bandwidth_utilization_pct > 90
        ? 'WARN'
        : 'PASS';

  const linkStroke =
    marginStatus === 'FAIL' ? '#f43f5e' : marginStatus === 'WARN' ? '#f59e0b' : '#10b981';
  const csiStroke = laneStatus === 'FAIL' || metaStatus === 'FAIL' ? '#f43f5e' : '#38bdf8';

  const sensorObj = typeof config.sensor === 'object' ? config.sensor : undefined;
  const firstStream = config.csi2?.virtual_channels?.[0];

  const activeNodeDetail: Record<NodeSelection, { title: string; specs: string[] }> = {
    sensor: {
      title: `${m.sensor} (${sensorObj?.format ?? firstStream?.data_type ?? 'RAW12'})`,
      specs: [
        `Mode: ${sensorObj?.width ?? firstStream?.width ?? 3840}x${sensorObj?.height ?? firstStream?.height ?? 2160}@${sensorObj?.fps ?? firstStream?.fps ?? 30}fps`,
        `Embedded Lines: Top ${m.embedded_lines_top_configured ?? 0}/${m.embedded_lines_top_expected ?? 0} · Bottom ${m.embedded_lines_bottom_configured ?? 0}/${m.embedded_lines_bottom_expected ?? 0}`,
        `Raw Pixel Rate: ${m.raw_pixel_rate_mbps} Mbps`,
      ],
    },
    ser: {
      title: `Serializer: ${m.serializer}`,
      specs: [
        `PHY Protocol: ${m.protocol}`,
        `CSI-2 TX: ${m.tx_lanes}L @ ${m.tx_lane_rate_mbps} Mbps (${m.phy_type})`,
        `Reset-to-I2C Delay: ${m.reset_to_i2c_ms?.toFixed(1) ?? 'N/A'} ms (min ${m.min_boot_delay_ms?.toFixed(1) ?? 'N/A'} ms)`,
      ],
    },
    link: {
      title: `${m.protocol} Forward/Control Link`,
      specs: [
        `Link Margin: ${marginVal.toFixed(1)} dB (Crit <3.0 / Warn <5.0 dB)`,
        `Operating Temp: ${m.temperature_c ?? 'N/A'}°C`,
        `AEQ Lock: ${m.aeq_locked ? 'LOCKED' : 'UNLOCKED'} | Oscillation: ${m.aeq_oscillation ? 'YES' : 'NO'} (${m.aeq_retrain_count} retrains)`,
      ],
    },
    deser: {
      title: `Deserializer: ${m.deserializer}`,
      specs: [
        `CSI-2 RX Lanes: ${m.rx_lanes} @ ${m.rx_lane_rate_mbps} Mbps (${m.aggregate_bandwidth_mbps} Mbps cap)`,
        `Metadata Byte Offset: Configured ${m.metadata_offset_bytes_configured ?? 'N/A'} B vs Expected ${m.metadata_offset_bytes_expected ?? 'N/A'} B`,
        `I2C Clock: ${m.i2c_freq_khz ?? 'N/A'} kHz (max ${m.max_i2c_freq_khz ?? 'N/A'} kHz)`,
      ],
    },
    csi2: {
      title: `SoC Receiver: ${m.soc_receiver}`,
      specs: [
        `Required Payload (+overhead): ${m.required_bandwidth_mbps} Mbps`,
        `CSI-2 Bandwidth Utilization: ${m.bandwidth_utilization_pct}%`,
        `Virtual Channels (${m.vc_count}): ${(config.csi2?.virtual_channels ?? []).map((v) => `VC${v.tx_vc_id ?? v.vc_id ?? 0}→VC${v.rx_vc_id ?? v.tx_vc_id ?? 0}`).join(', ')}`,
      ],
    },
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          label="SerDes Link Margin"
          value={`${marginVal.toFixed(1)} dB`}
          subvalue={`${m.protocol} @ ${m.temperature_c ?? '--'}°C (Crit <3.0 / Warn <5.0)`}
          status={marginStatus}
        />
        <MetricTile
          label="AEQ Equalizer Lock"
          value={m.aeq_locked && !m.aeq_oscillation ? 'LOCKED' : 'OSCILLATING'}
          subvalue={`Retrains: ${m.aeq_retrain_count} | Link lock: ${m.link_locked ? 'YES' : 'NO'}`}
          status={aeqStatus}
        />
        <MetricTile
          label="CSI-2 Link Bandwidth"
          value={`${m.bandwidth_utilization_pct.toFixed(1)}%`}
          subvalue={`${m.required_bandwidth_mbps} / ${m.aggregate_bandwidth_mbps} Mbps (${m.rx_lanes}L ${m.phy_type})`}
          status={laneStatus}
        />
        <MetricTile
          label="Embedded Metadata Offset"
          value={`${m.metadata_offset_bytes_configured ?? '--'} B`}
          subvalue={`Expected: ${m.metadata_offset_bytes_expected ?? '--'} B (${m.embedded_lines_top_configured ?? 0}T/${m.embedded_lines_bottom_configured ?? 0}B lines)`}
          status={metaStatus}
        />
      </div>

      {/* Interactive Lane/VC Topology SVG */}
      <div className="surface-card mt-6 rounded-md p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
              <Layers className="txt-accent h-4 w-4" />
              Interactive SerDes PHY &amp; MIPI CSI-2 Lane/VC Topology
            </h3>
            <p className="txt-muted text-xs">
              Click any hardware block or link segment to inspect lane rates, virtual channel routing, and eye margin.
            </p>
          </div>
          <StatusBadge status={report.status} size="md" />
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox="0 0 960 220"
            className="surface-scope w-full min-w-[700px] rounded"
          >
            <defs>
              <pattern id="serdesGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#111b2d" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="960" height="220" fill="url(#serdesGrid)" />

            <line x1="168" y1="100" x2="232" y2="100" stroke="#38bdf8" strokeWidth="3" />
            <text x="200" y="88" fill="#94a3b8" fontSize="10" fontFamily="monospace" textAnchor="middle">
              MIPI TX
            </text>

            {/* SerDes Link */}
            <g className="cursor-pointer" onClick={() => setSelectedNode('link')}>
              <rect
                x="396"
                y="62"
                width="168"
                height="76"
                rx="6"
                fill={selectedNode === 'link' ? '#172540' : '#0f172a'}
                stroke={selectedNode === 'link' ? '#38bdf8' : linkStroke}
                strokeWidth={selectedNode === 'link' ? 2 : 1.5}
              />
              <line x1="376" y1="100" x2="396" y2="100" stroke={linkStroke} strokeWidth="3.5" />
              <line x1="564" y1="100" x2="584" y2="100" stroke={linkStroke} strokeWidth="3.5" />
              <text x="480" y="83" fill="#e2e8f0" fontSize="11" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
                {m.protocol} ({config.serdes_link_rate_mbps ?? '--'}M)
              </text>
              <text x="480" y="102" fill={linkStroke} fontSize="13" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
                {marginVal.toFixed(1)} dB MARGIN
              </text>
              <text x="480" y="120" fill="#94a3b8" fontSize="10" fontFamily="monospace" textAnchor="middle">
                {m.temperature_c ?? '--'}°C | {m.aeq_locked ? 'AEQ LOCK' : 'AEQ OSCILLATING'}
              </text>
            </g>

            {Array.from({ length: m.rx_lanes > 4 ? 8 : 4 }, (_, laneIdx) => {
              const count = m.rx_lanes > 4 ? 8 : 4;
              const y = count === 8 ? 72 + laneIdx * 8 : 78 + laneIdx * 14;
              const active = laneIdx < m.rx_lanes;
              return (
                <line
                  key={laneIdx}
                  x1="728"
                  y1={y}
                  x2="792"
                  y2={y}
                  stroke={active ? csiStroke : '#334155'}
                  strokeWidth={active ? (count === 8 ? 1.5 : 2) : 1}
                  strokeDasharray={active ? undefined : '3,3'}
                />
              );
            })}
            <text x="760" y="50" fill="#94a3b8" fontSize="9.5" fontFamily="monospace" textAnchor="middle">
              {m.rx_lanes}L @ {m.rx_lane_rate_mbps}M
            </text>

            {/* Sensor */}
            <g className="cursor-pointer" onClick={() => setSelectedNode('sensor')}>
              <rect
                x="24"
                y="56"
                width="144"
                height="88"
                rx="6"
                fill={selectedNode === 'sensor' ? '#172540' : '#0f172a'}
                stroke={selectedNode === 'sensor' ? '#38bdf8' : '#334155'}
                strokeWidth={selectedNode === 'sensor' ? 2 : 1}
              />
              <text x="96" y="80" fill="#64748b" fontSize="10" fontFamily="monospace" textAnchor="middle">
                IMAGE SENSOR
              </text>
              <text x="96" y="100" fill="#f1f5f9" fontSize="11.5" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
                {m.sensor.slice(0, 17)}
              </text>
              <text x="96" y="120" fill="#94a3b8" fontSize="10" fontFamily="monospace" textAnchor="middle">
                {sensorObj?.width ?? firstStream?.width ?? 3840}×{sensorObj?.height ?? firstStream?.height ?? 2160}@{sensorObj?.fps ?? firstStream?.fps ?? 30}
              </text>
            </g>

            {/* Serializer */}
            <g className="cursor-pointer" onClick={() => setSelectedNode('ser')}>
              <rect
                x="232"
                y="56"
                width="144"
                height="88"
                rx="6"
                fill={selectedNode === 'ser' ? '#172540' : '#0f172a'}
                stroke={
                  selectedNode === 'ser'
                    ? '#38bdf8'
                    : (m.reset_to_i2c_ms ?? 10) < (m.min_boot_delay_ms ?? 5)
                      ? '#f43f5e'
                      : '#334155'
                }
                strokeWidth={selectedNode === 'ser' ? 2 : 1.5}
              />
              <text x="304" y="80" fill="#64748b" fontSize="10" fontFamily="monospace" textAnchor="middle">
                SERIALIZER
              </text>
              <text x="304" y="100" fill="#f1f5f9" fontSize="11.5" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
                {m.serializer.slice(0, 17)}
              </text>
              <text x="304" y="120" fill="#94a3b8" fontSize="10" fontFamily="monospace" textAnchor="middle">
                {m.tx_lanes}L TX | I2C {m.reset_to_i2c_ms?.toFixed(1) ?? '--'}ms
              </text>
            </g>

            {/* Deserializer */}
            <g className="cursor-pointer" onClick={() => setSelectedNode('deser')}>
              <rect
                x="584"
                y="56"
                width="144"
                height="88"
                rx="6"
                fill={selectedNode === 'deser' ? '#172540' : '#0f172a'}
                stroke={
                  selectedNode === 'deser'
                    ? '#38bdf8'
                    : metaStatus === 'FAIL'
                      ? '#f43f5e'
                      : '#334155'
                }
                strokeWidth={selectedNode === 'deser' ? 2 : 1.5}
              />
              <text x="656" y="80" fill="#64748b" fontSize="10" fontFamily="monospace" textAnchor="middle">
                DESERIALIZER
              </text>
              <text x="656" y="100" fill="#f1f5f9" fontSize="11.5" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
                {m.deserializer.slice(0, 17)}
              </text>
              <text x="656" y="120" fill={metaStatus === 'FAIL' ? '#fda4af' : '#94a3b8'} fontSize="10" fontFamily="monospace" textAnchor="middle">
                META {m.metadata_offset_bytes_configured ?? '--'}B/{m.metadata_offset_bytes_expected ?? '--'}B
              </text>
            </g>

            {/* SoC CSI-2 RX */}
            <g className="cursor-pointer" onClick={() => setSelectedNode('csi2')}>
              <rect
                x="792"
                y="56"
                width="144"
                height="88"
                rx="6"
                fill={selectedNode === 'csi2' ? '#172540' : '#0f172a'}
                stroke={selectedNode === 'csi2' ? '#38bdf8' : '#334155'}
                strokeWidth={selectedNode === 'csi2' ? 2 : 1}
              />
              <text x="864" y="80" fill="#64748b" fontSize="10" fontFamily="monospace" textAnchor="middle">
                SOC CSI-2 RX
              </text>
              <text x="864" y="100" fill="#f1f5f9" fontSize="10" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
                {m.soc_receiver.replace('NVIDIA ', '').slice(0, 21)}
              </text>
              <text x="864" y="120" fill="#38bdf8" fontSize="10" fontFamily="monospace" textAnchor="middle">
                VC0..{Math.max(0, m.vc_count - 1)} | {m.bandwidth_utilization_pct.toFixed(1)}%
              </text>
            </g>

            {/* Virtual Channel Strip */}
            <rect x="24" y="166" width="912" height="34" rx="4" fill="#0f172a" stroke="#1e293b" />
            <text x="40" y="187" fill="#64748b" fontSize="10" fontFamily="monospace">
              VC PIPELINE MAP:
            </text>
            {(config.csi2?.virtual_channels ?? []).slice(0, 5).map((vc, idx, arr) => {
              const count = Math.max(1, arr.length);
              const totalWidth = 768;
              const gap = 8;
              const cardWidth = Math.floor((totalWidth - gap * (count - 1)) / count);
              const xPos = 156 + idx * (cardWidth + gap);
              const label =
                count > 3
                  ? `${vc.csi_port ?? 'CSI0'} VC${vc.tx_vc_id ?? vc.vc_id ?? 0}→${vc.rx_vc_id ?? vc.tx_vc_id ?? 0}`
                  : `${vc.stream_id ?? `stream_${idx}`} · VC${vc.tx_vc_id ?? vc.vc_id ?? 0}→${vc.rx_vc_id ?? vc.tx_vc_id ?? 0} (${vc.data_type ?? 'RAW12'})`;
              return (
                <g key={`${vc.stream_id ?? idx}-${idx}`}>
                  <rect
                    x={xPos}
                    y="173"
                    width={cardWidth}
                    height="20"
                    rx="3"
                    fill="#0b1220"
                    stroke="#334155"
                  />
                  <text x={xPos + 8} y="187" fill="#38bdf8" fontSize="9.5" fontFamily="monospace">
                    {label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="surface-inset mt-3 rounded px-4 py-2.5">
          <div className="txt-accent text-xs font-semibold font-mono-tabular">
            {activeNodeDetail[selectedNode].title}
          </div>
          <div className="txt-secondary mt-1 flex flex-wrap gap-x-6 gap-y-1 text-xs font-mono-tabular">
            {activeNodeDetail[selectedNode].specs.map((sp) => (
              <span key={sp}>• {sp}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Multi-Camera Per-Link Chain Audit Table (when links[] present) */}
      {report.links && report.links.length > 0 && (
        <div className="surface-card mt-6 rounded-md p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
                <Layers className="txt-ok h-4 w-4" />
                Multi-Camera SerDes Aggregation Matrix ({report.links.length} Physical Links → {m.soc_receiver})
              </h3>
              <p className="txt-muted text-xs">
                Per-chain protocol validation, coax forward-channel throughput, link margin, thermal soak, and CSI-2 VC routing.
              </p>
            </div>
            <span className="surface-inset txt-secondary rounded px-2 py-0.5 text-[11px] font-mono-tabular">
              Total Payload: {m.raw_pixel_rate_mbps} Mbps
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-theme txt-muted border-b text-[11px] uppercase tracking-wider">
                  <th className="py-2 pr-3">Camera / Link</th>
                  <th className="py-2 pr-3">SerDes Pair &amp; Protocol</th>
                  <th className="py-2 pr-3">CSI Port / VC</th>
                  <th className="py-2 pr-3">Payload / Link Rate</th>
                  <th className="py-2 pr-3">Margin / Temp</th>
                  <th className="py-2 pr-3">AEQ</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70 font-mono-tabular">
                {report.links.map((lk) => {
                  const vcMismatch = lk.tx_vc_id !== lk.rx_vc_id;
                  return (
                    <tr key={lk.link_id} className="surface-hover">
                      <td className="py-2 pr-3 font-sans">
                        <div className="txt-primary font-semibold">{lk.sensor}</div>
                        <div className="txt-muted text-[11px]">{lk.label}</div>
                      </td>
                      <td className="txt-secondary py-2 pr-3">
                        <div>
                          {lk.serializer} → {lk.deserializer}
                        </div>
                        <div className="txt-accent text-[10px]">{lk.protocol}</div>
                      </td>
                      <td className={`py-2 pr-3 ${vcMismatch ? 'txt-crit font-semibold' : 'txt-secondary'}`}>
                        {lk.csi_port} · VC{lk.tx_vc_id}→VC{lk.rx_vc_id}
                      </td>
                      <td className="txt-secondary py-2 pr-3">
                        {lk.raw_pixel_rate_mbps} / {lk.serdes_link_rate_mbps ?? '--'} Mbps
                      </td>
                      <td className="py-2 pr-3">
                        <span
                          className={
                            (lk.link_margin_db ?? 9) < 3
                              ? 'txt-crit font-semibold'
                              : (lk.link_margin_db ?? 9) < 5
                                ? 'txt-warn font-semibold'
                                : 'txt-ok'
                          }
                        >
                          {lk.link_margin_db?.toFixed(1) ?? '--'} dB
                        </span>{' '}
                        <span className="txt-muted">@ {lk.temperature_c ?? '--'}°C</span>
                      </td>
                      <td className="txt-secondary py-2 pr-3">
                        {lk.aeq_locked && !lk.aeq_oscillation ? 'LOCK' : 'OSC'} ({lk.aeq_retrain_count})
                      </td>
                      <td className="py-2 text-right">
                        <StatusBadge status={lk.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* I2C & Power Rails + Register & Metadata Diff */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="surface-card rounded-md p-4">
          <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
            <Zap className="txt-warn h-4 w-4" />
            I2C Bring-Up Timing &amp; Power-Rail Sequence Audit
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-theme txt-muted border-b text-[11px] uppercase tracking-wider">
                  <th className="py-2 pr-3">Check</th>
                  <th className="py-2 pr-3">Observed</th>
                  <th className="py-2 pr-3">Spec / Threshold</th>
                  <th className="py-2 text-right">Gate</th>
                </tr>
              </thead>
              <tbody className="font-mono-tabular">
                {report.i2c_checks.map((chk) => (
                  <tr key={chk.name} className="surface-hover border-theme-muted border-b last:border-b-0">
                    <td className="txt-primary py-2 pr-3 font-sans">{chk.name}</td>
                    <td
                      className={`py-2 pr-3 ${
                        chk.status === 'FAIL' ? 'txt-crit font-semibold' : 'txt-secondary'
                      }`}
                    >
                      {chk.observed}
                    </td>
                    <td className="txt-muted py-2 pr-3">{chk.expected}</td>
                    <td className="py-2 text-right">
                      <StatusBadge status={chk.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 className="txt-muted mt-4 text-xs font-semibold uppercase tracking-wider">
            Power-Rail Sequence ({(config.power_rails ?? []).length} Rails)
          </h4>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(config.power_rails ?? []).map((rail, idx, arr) => {
              const prev = idx > 0 ? arr[idx - 1] : null;
              const gap = prev ? rail.turn_on_ms - prev.turn_on_ms : rail.turn_on_ms;
              const railOk =
                rail.order_actual === rail.order_expected &&
                (idx === 0 || gap >= rail.min_gap_after_prev_ms);
              return (
                <div
                  key={rail.rail}
                  className={`rounded p-2.5 text-xs font-mono-tabular ${
                    railOk ? 'surface-inset' : 'pill-crit'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="txt-primary font-semibold">{rail.rail}</span>
                    <span className="txt-muted text-[10px]">slot #{rail.order_actual}</span>
                  </div>
                  <div className="txt-secondary mt-1">t_on = {rail.turn_on_ms.toFixed(1)} ms</div>
                  <div className="txt-muted text-[11px]">
                    min gap {rail.min_gap_after_prev_ms.toFixed(1)} ms
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Register & Metadata Diff Viewer */}
        <div className="surface-card rounded-md p-4">
          <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
            <Cpu className="txt-accent h-4 w-4" />
            Register Readback &amp; Embedded Metadata Diff Viewer
          </h3>

          <div
            className={`mt-3 rounded p-3 ${
              metaStatus === 'FAIL' ? 'pill-crit' : 'surface-inset'
            }`}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="txt-primary font-medium">
                CSI-2 Embedded Metadata Byte Offset &amp; Framing
              </span>
              <StatusBadge status={metaStatus} />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-3 text-xs font-mono-tabular">
              <div className="surface-card rounded p-2">
                <div className="txt-muted text-[10px]">EXPECTED OFFSET</div>
                <div className="txt-ok mt-0.5 text-sm font-semibold">
                  {m.metadata_offset_bytes_expected ?? '--'} bytes
                </div>
                <div className="txt-muted text-[10px]">
                  Lines: {m.embedded_lines_top_expected ?? 0}T / {m.embedded_lines_bottom_expected ?? 0}B
                </div>
              </div>
              <div className="surface-card rounded p-2">
                <div className="txt-muted text-[10px]">CONFIGURED OFFSET</div>
                <div
                  className={`mt-0.5 text-sm font-semibold ${
                    metaStatus === 'FAIL' ? 'txt-crit' : 'txt-ok'
                  }`}
                >
                  {m.metadata_offset_bytes_configured ?? '--'} bytes
                </div>
                <div className="txt-muted text-[10px]">
                  Lines: {m.embedded_lines_top_configured ?? 0}T / {m.embedded_lines_bottom_configured ?? 0}B
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-theme txt-muted border-b text-[11px] uppercase tracking-wider">
                  <th className="py-2 pr-2">Device / Reg</th>
                  <th className="py-2 pr-2">Name</th>
                  <th className="py-2 pr-2">Expected</th>
                  <th className="py-2 pr-2">Actual</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="font-mono-tabular">
                {(config.i2c?.register_readbacks ?? []).map((reg) => {
                  const ok = String(reg.actual).toLowerCase() === String(reg.expected).toLowerCase();
                  return (
                    <tr key={`${reg.device}-${reg.reg}`} className="surface-hover border-theme-muted border-b last:border-b-0">
                      <td className="txt-primary py-2 pr-2">
                        <div>{reg.device}</div>
                        <div className="txt-faint text-[10px]">{reg.reg}</div>
                      </td>
                      <td className="txt-secondary py-2 pr-2">{reg.name ?? reg.reg}</td>
                      <td className="txt-ok py-2 pr-2">{String(reg.expected)}</td>
                      <td className={`py-2 pr-2 ${ok ? 'txt-secondary' : 'txt-crit font-semibold'}`}>
                        {String(reg.actual)}
                      </td>
                      <td className="py-2 text-right">
                        <StatusBadge status={ok ? 'PASS' : 'FAIL'} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Findings */}
      <div className="mt-6 space-y-2.5">
        <h3 className="txt-muted flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
          <ShieldAlert className="txt-muted h-4 w-4" />
          SerDes &amp; CSI-2 Diagnostic Findings ({report.findings.length})
        </h3>
        {report.findings.length === 0 ? (
          <EmptyNominalBanner message="SerDes link margin, AEQ lock state, CSI-2 lane/VC topology, embedded metadata offset, and I2C boot/power-rail checks all passed." />
        ) : (
          report.findings.map((f) => <FindingCard key={f.id} finding={f} />)
        )}
      </div>
    </div>
  );
};
