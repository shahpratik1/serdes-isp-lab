import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Cable,
  Check,
  Copy,
  Download,
  LayoutGrid,
} from 'lucide-react';
import { runAllScenarios } from '../analyzers';
import type { DiagnosticDomain, ScenarioBundle, ScenarioId } from '../types/diagnostics';
import { MetricTile, SeverityBadge, StatusBadge } from './StatusBadge';

interface AllScenariosMatrixTabProps {
  bundles: ScenarioBundle[];
  activeScenarioId: ScenarioId;
  onSelectScenario: (
    id: ScenarioId,
    targetTab?: 'serdes' | 'trace' | 'iq' | 'copilot'
  ) => void;
}

function domainToTab(domain: DiagnosticDomain): 'serdes' | 'trace' | 'iq' | 'copilot' {
  if (domain === 'media_trace') return 'trace';
  if (domain === 'isp_iq') return 'iq';
  return 'serdes';
}

export const AllScenariosMatrixTab: React.FC<AllScenariosMatrixTabProps> = ({
  bundles,
  activeScenarioId,
  onSelectScenario,
}) => {
  const [copied, setCopied] = useState(false);

  const matrix = useMemo(() => runAllScenarios(bundles), [bundles]);

  const markdownMatrix = useMemo(() => {
    const lines = [
      '# Multi-Scenario Diagnostic Matrix Report',
      '',
      `**Total Scenarios:** \`${matrix.total_scenarios}\` | **PASS:** \`${matrix.passed_count}\` | **WARN:** \`${matrix.warn_count}\` | **FAIL:** \`${matrix.failed_count}\` | **Overall:** \`${matrix.overall_status}\``,
      '',
      '| Scenario | Verdict | Severity | Primary Domain | SerDes / Chains | Min Margin | Drops | CRC/ECC | ISP IQ |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ];
    for (const { bundle, report } of matrix.entries) {
      const sm = report.serdes_report.metrics;
      const tm = report.trace_report.metrics;
      const linkCount = sm.link_count ?? 1;
      const chainDesc = `${sm.protocol} (${linkCount} link${linkCount !== 1 ? 's' : ''})`;
      lines.push(
        `| \`${bundle.id}\` | **${report.overall_status}** | \`${report.severity}\` | \`${report.primary_domain}\` | ${chainDesc} | ${sm.link_margin_db?.toFixed(1) ?? 'N/A'} dB | ${tm.dropped_frames}/${tm.total_frames} | ${tm.csi_crc_errors}/${tm.csi_ecc_errors} | \`${report.iq_report.status}\` |`
      );
    }
    return lines.join('\n');
  }, [matrix]);

  const multiCamEntries = matrix.entries.filter(
    (e) => (e.report.serdes_report.links?.length ?? 0) > 1
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(markdownMatrix);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([markdownMatrix + '\n'], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'serdes_isp_batch_matrix_report.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Top Batch Summary KPI Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          label="Scenarios Evaluated"
          value={`${matrix.total_scenarios}`}
          subvalue="Deterministic Python↔TS parity suite"
          status={matrix.overall_status}
        />
        <MetricTile
          label="Passed Baselines"
          value={`${matrix.passed_count} / ${matrix.total_scenarios}`}
          subvalue="Zero SerDes, V4L2, or ISP regressions"
          status={matrix.passed_count > 0 ? 'PASS' : 'WARN'}
        />
        <MetricTile
          label="Margin / Warn Alerts"
          value={`${matrix.warn_count}`}
          subvalue="Degraded eye margin or ECC alerts"
          status={matrix.warn_count > 0 ? 'WARN' : 'PASS'}
        />
        <MetricTile
          label="Critical / IQ Failures"
          value={`${matrix.failed_count}`}
          subvalue="P0 hardware/trace or P1 IQ gate failures"
          status={matrix.failed_count > 0 ? 'FAIL' : 'PASS'}
        />
      </div>

      {/* Main Matrix Table */}
      <div className="rounded-md border border-slate-800 bg-[#0f172a] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <LayoutGrid className="h-4 w-4 text-sky-400" />
              All Scenarios Diagnostic Matrix ({matrix.total_scenarios} Bundles)
            </h3>
            <p className="text-xs text-slate-400">
              Simultaneous deterministic evaluation across single-link bring-up, V4L2 DMA-BUF contention, ISP IQ gates, and 5-camera Jetson Orin suites.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#090d14] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-200"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-sky-400" />}
              {copied ? 'Copied Matrix' : 'Copy Markdown'}
            </button>
            <button
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              Export .md
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-3">Scenario &amp; Hardware Pipeline</th>
                <th className="py-2 pr-3">Verdict</th>
                <th className="py-2 pr-3">Domain Gates</th>
                <th className="py-2 pr-3">Min Margin</th>
                <th className="py-2 pr-3">Drops / CRC</th>
                <th className="py-2 pr-3">Primary Root Cause</th>
                <th className="py-2 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {matrix.entries.map(({ bundle, report }) => {
                const sm = report.serdes_report.metrics;
                const tm = report.trace_report.metrics;
                const isSelected = bundle.id === activeScenarioId;
                return (
                  <tr
                    key={bundle.id}
                    className={`transition hover:bg-slate-900/60 ${isSelected ? 'bg-sky-950/20' : ''}`}
                  >
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-100">{bundle.shortTitle}</span>
                        <span className="rounded border border-slate-700 bg-[#090d14] px-1.5 py-0.5 text-[10px] font-mono-tabular text-slate-300">
                          {sm.protocol} · {sm.link_count ?? 1}L
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">{bundle.subtitle}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={report.overall_status} />
                        <SeverityBadge severity={report.severity} />
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono-tabular text-[11px]">
                      <div className="flex flex-wrap gap-1">
                        <span className={report.serdes_report.status === 'FAIL' ? 'text-rose-300' : report.serdes_report.status === 'WARN' ? 'text-amber-300' : 'text-emerald-300'}>
                          PHY:{report.serdes_report.status}
                        </span>
                        <span className="text-slate-600">/</span>
                        <span className={report.trace_report.status === 'FAIL' ? 'text-rose-300' : report.trace_report.status === 'WARN' ? 'text-amber-300' : 'text-emerald-300'}>
                          V4L2:{report.trace_report.status}
                        </span>
                        <span className="text-slate-600">/</span>
                        <span className={report.iq_report.status === 'FAIL' ? 'text-rose-300' : report.iq_report.status === 'WARN' ? 'text-amber-300' : 'text-emerald-300'}>
                          IQ:{report.iq_report.status}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono-tabular text-slate-200">
                      {sm.link_margin_db !== null ? `${sm.link_margin_db.toFixed(1)} dB` : '--'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono-tabular text-slate-300">
                      <div>
                        {tm.dropped_frames}/{tm.total_frames} drops
                      </div>
                      <div className="text-[10px] text-slate-400">
                        CRC {tm.csi_crc_errors} / ECC {tm.csi_ecc_errors}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-300 max-w-xs">
                      {report.triage_synthesis.root_cause_title}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        onClick={() =>
                          onSelectScenario(bundle.id, domainToTab(report.primary_domain))
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#090d14] px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:border-sky-500/50 hover:bg-sky-500/10"
                      >
                        Open
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multi-Camera Orin Combined Chains Breakdown */}
      {multiCamEntries.length > 0 && (
        <div className="rounded-md border border-slate-800 bg-[#0f172a] p-4">
          <div className="mb-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Cable className="h-4 w-4 text-emerald-400" />
              Combined 5-Camera NVIDIA Jetson Orin CSI-2 Suites (Healthy vs. Stress)
            </h3>
            <p className="text-xs text-slate-400">
              All 5 sensor + SerDes chains (IMX728 GMSL2, AR0823AT FPD-Link III, OX08B40 GMSL3, IMX623 FPD-Link IV, AR0233AT GMSL2) aggregated on Orin NVCSI.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {multiCamEntries.map(({ bundle, report }) => (
              <div
                key={bundle.id}
                className="rounded border border-slate-800 bg-[#090d14] p-3"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-100">{bundle.label}</div>
                    <div className="text-[11px] font-mono-tabular text-slate-400">
                      CSI-2 Util: {report.serdes_report.metrics.bandwidth_utilization_pct.toFixed(1)}% · Drops: {report.trace_report.metrics.dropped_frames}/{report.trace_report.metrics.total_frames}
                    </div>
                  </div>
                  <StatusBadge status={report.overall_status} />
                </div>
                <div className="space-y-1.5">
                  {(report.serdes_report.links ?? []).map((lk) => (
                    <div
                      key={lk.link_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#0f172a] px-2.5 py-1.5 text-[11px] font-mono-tabular"
                    >
                      <div className="text-slate-200">
                        <span className="font-semibold">{lk.sensor}</span>{' '}
                        <span className="text-slate-400">
                          ({lk.serializer}/{lk.deserializer} · {lk.protocol})
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="text-slate-400">
                          {lk.csi_port} VC{lk.tx_vc_id}→{lk.rx_vc_id}
                        </span>
                        <span
                          className={
                            (lk.link_margin_db ?? 9) < 3
                              ? 'text-rose-300 font-semibold'
                              : (lk.link_margin_db ?? 9) < 5
                                ? 'text-amber-300 font-semibold'
                                : 'text-emerald-300'
                          }
                        >
                          {lk.link_margin_db?.toFixed(1) ?? '--'} dB
                        </span>
                        <StatusBadge status={lk.status} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
