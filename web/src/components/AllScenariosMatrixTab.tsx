import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Cable,
  Check,
  Copy,
  Download,
  FlaskConical,
  Layers,
  LayoutGrid,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DESERIALIZERS,
  IMAGERS,
  ISP_PROFILES,
  SERIALIZERS,
  SOC_RECEIVERS,
  STAGE_LABELS,
  STAGE_ORDER,
  buildComponentCoverageMatrix,
  evaluateVariantMatrix,
  runAllScenarios,
  simulateComponentSwap,
} from '../analyzers';
import type { PipelineStage, VariantMatrixCell } from '../analyzers';
import type {
  DiagnosticDomain,
  IspParamsBundle,
  LinuxTraceLog,
  ScenarioBundle,
  ScenarioId,
  SerdesConfig,
} from '../types/diagnostics';
import { FindingCard, MetricTile, SeverityBadge, StatusBadge } from './StatusBadge';

interface AllScenariosMatrixTabProps {
  bundles: ScenarioBundle[];
  activeScenarioId: ScenarioId;
  onSelectScenario: (
    id: ScenarioId,
    targetTab?: 'serdes' | 'trace' | 'iq' | 'copilot'
  ) => void;
  onApplyVariant?: (
    baseScenarioId: ScenarioId,
    next: { serdes: SerdesConfig; trace: LinuxTraceLog; isp: IspParamsBundle },
    targetTab?: 'serdes' | 'trace' | 'iq' | 'copilot'
  ) => void;
}

type MatrixSubView = 'coverage' | 'whatif';

function domainToTab(domain: DiagnosticDomain): 'serdes' | 'trace' | 'iq' | 'copilot' {
  if (domain === 'media_trace') return 'trace';
  if (domain === 'isp_iq') return 'iq';
  return 'serdes';
}

export const AllScenariosMatrixTab: React.FC<AllScenariosMatrixTabProps> = ({
  bundles,
  activeScenarioId,
  onSelectScenario,
  onApplyVariant,
}) => {
  const [subView, setSubView] = useState<MatrixSubView>('coverage');
  const [copied, setCopied] = useState(false);

  // Component coverage filter state
  const [selectedStageFilter, setSelectedStageFilter] = useState<PipelineStage | 'all'>('all');
  const [selectedComponentKey, setSelectedComponentKey] = useState<string | null>(null);

  // What-If Hardware Swapper state
  const [whatIfScenarioId, setWhatIfScenarioId] = useState<ScenarioId>(activeScenarioId);
  const [swapImager, setSwapImager] = useState<string>('');
  const [swapSerializer, setSwapSerializer] = useState<string>('');
  const [swapDeserializer, setSwapDeserializer] = useState<string>('');
  const [swapSoc, setSwapSoc] = useState<string>('');
  const [swapIsp, setSwapIsp] = useState<string>('');
  const [selectedCell, setSelectedCell] = useState<{ imagerId: string; pairId: string } | null>(null);

  const matrix = useMemo(() => runAllScenarios(bundles), [bundles]);
  const coverage = useMemo(() => buildComponentCoverageMatrix(matrix.entries), [matrix]);

  const activeComponentDetail = useMemo(() => {
    if (!selectedComponentKey) return coverage.by_component[0] ?? null;
    return (
      coverage.by_component.find(
        (c) => `${c.stage}:${c.component}` === selectedComponentKey
      ) ?? coverage.by_component[0] ?? null
    );
  }, [coverage, selectedComponentKey]);

  const filteredComponents = useMemo(() => {
    if (selectedStageFilter === 'all') return coverage.by_component;
    return coverage.by_component.filter((c) => c.stage === selectedStageFilter);
  }, [coverage, selectedStageFilter]);

  // What-If baseline & swapped evaluations
  const whatIfBundle = useMemo(
    () => bundles.find((b) => b.id === whatIfScenarioId) ?? bundles[0],
    [bundles, whatIfScenarioId]
  );

  const whatIfBaseline = useMemo(
    () =>
      matrix.entries.find((e) => e.bundle.id === whatIfBundle.id)?.report ??
      simulateComponentSwap(whatIfBundle.serdes, whatIfBundle.trace, whatIfBundle.isp, {
        scenarioId: whatIfBundle.id,
      }).report,
    [matrix, whatIfBundle]
  );

  const hasCustomSwap = Boolean(
    swapImager || swapSerializer || swapDeserializer || swapSoc || swapIsp
  );

  const whatIfSwapped = useMemo(
    () =>
      simulateComponentSwap(whatIfBundle.serdes, whatIfBundle.trace, whatIfBundle.isp, {
        scenarioId: whatIfBundle.id,
        imagerId: swapImager || undefined,
        serializerId: swapSerializer || undefined,
        deserializerId: swapDeserializer || undefined,
        socId: swapSoc || undefined,
        ispProfileId: swapIsp || undefined,
      }),
    [whatIfBundle, swapImager, swapSerializer, swapDeserializer, swapSoc, swapIsp]
  );

  const variantGrid = useMemo(
    () =>
      evaluateVariantMatrix(
        whatIfBundle.serdes,
        whatIfBundle.trace,
        whatIfBundle.isp,
        whatIfBundle.id,
        undefined,
        undefined,
        swapIsp || undefined,
        swapSoc || undefined
      ),
    [whatIfBundle, swapIsp, swapSoc]
  );

  const inspectedCell: VariantMatrixCell | null = useMemo(() => {
    if (!selectedCell) return variantGrid.cells[0] ?? null;
    return (
      variantGrid.cells.find(
        (c) => c.imager_id === selectedCell.imagerId && c.serdes_pair_id === selectedCell.pairId
      ) ?? variantGrid.cells[0] ?? null
    );
  }, [variantGrid, selectedCell]);

  const markdownMatrix = useMemo(() => {
    const lines = [
      '# Multi-Scenario & Component Diagnostic Matrix Report',
      '',
      `**Total Scenarios:** \`${matrix.total_scenarios}\` | **PASS:** \`${matrix.passed_count}\` | **WARN:** \`${matrix.warn_count}\` | **FAIL:** \`${matrix.failed_count}\` | **Overall:** \`${matrix.overall_status}\``,
      '',
      '| Scenario | Imager | Serializer | Physical Link | Deserializer | SoC / V4L2 | ISP | Verdict |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ];
    for (const row of coverage.rows) {
      const s = row.stages;
      lines.push(
        `| \`${row.bundle.id}\` | ${s.imager.parts.join('/')} (**${s.imager.status}**) | ${s.serializer.parts.join('/')} (**${s.serializer.status}**) | ${s.link.parts.join('/')} (**${s.link.status}**) | ${s.deserializer.parts.join('/')} (**${s.deserializer.status}**) | **${s.soc_capture.status}** | **${s.isp.status}** | **${row.report.overall_status}** (\`${row.report.severity}\`) |`
      );
    }
    return lines.join('\n');
  }, [matrix, coverage]);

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
    a.download = 'serdes_isp_component_matrix_report.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Batch Summary KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          label="Scenarios Evaluated"
          value={`${matrix.total_scenarios}`}
          subvalue={`${coverage.by_component.length} components · 6 stages`}
          status={matrix.overall_status}
        />
        <MetricTile
          label="Passed Baselines"
          value={`${matrix.passed_count} / ${matrix.total_scenarios}`}
          subvalue="Zero SerDes, V4L2, or IQ issues"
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
          subvalue="P0 hardware/trace or P1 IQ gates"
          status={matrix.failed_count > 0 ? 'FAIL' : 'PASS'}
        />
      </div>

      {/* Sub-View Switcher: Coverage Matrix vs What-If Swapper */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-md px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSubView('coverage')}
            className={`inline-flex items-center gap-2 rounded px-3.5 py-2 text-xs font-semibold transition ${
              subView === 'coverage'
                ? 'pill-accent'
                : 'theme-btn'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            1. Scenario × Component Coverage Matrix
          </button>
          <button
            onClick={() => setSubView('whatif')}
            className={`inline-flex items-center gap-2 rounded px-3.5 py-2 text-xs font-semibold transition ${
              subView === 'whatif'
                ? 'pill-accent'
                : 'theme-btn'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            2. Same-Scenario Hardware Swapper (Imager × SerDes Lab)
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleCopy}
            className="theme-btn inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium"
          >
            {copied ? <Check className="txt-ok h-3.5 w-3.5" /> : <Copy className="txt-accent h-3.5 w-3.5" />}
            {copied ? 'Copied Matrix' : 'Copy Markdown'}
          </button>
          <button
            onClick={handleDownload}
            className="theme-btn-primary inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Export .md
          </button>
        </div>
      </div>

      {subView === 'coverage' && (
        <>
          {/* Scenario × 6-Stage Component Matrix */}
          <div className="surface-card rounded-md p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
                  <Layers className="txt-accent h-4 w-4" />
                  Scenario × Pipeline Component Attribution Matrix ({matrix.total_scenarios} Scenarios)
                </h3>
                <p className="txt-muted text-xs">
                  Click any component cell to inspect the exact deterministic tests and track record for that Imager, Serializer, Link, Deserializer, SoC, or ISP.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-theme txt-muted border-b text-[10.5px] uppercase tracking-wider">
                    <th className="py-2 pr-2">Scenario</th>
                    {STAGE_ORDER.map((stage) => (
                      <th key={stage} className="py-2 pr-1.5">
                        {stage === 'imager'
                          ? 'Imager'
                          : stage === 'serializer'
                            ? 'Serializer'
                            : stage === 'link'
                              ? 'Link / PHY'
                              : stage === 'deserializer'
                                ? 'Deserializer'
                                : stage === 'soc_capture'
                                  ? 'SoC / V4L2'
                                  : 'ISP'}
                      </th>
                    ))}
                    <th className="py-2 pr-2">Verdict</th>
                    <th className="py-2 text-right">Open</th>
                  </tr>
                </thead>
                <tbody>
                  {coverage.rows.map(({ bundle, report, stages }) => {
                    const isSelected = bundle.id === activeScenarioId;
                    return (
                      <tr
                        key={bundle.id}
                        className="surface-hover border-theme-muted border-b last:border-b-0"
                        style={isSelected ? { backgroundColor: 'var(--bg-accent-soft)' } : undefined}
                      >
                        <td className="py-2 pr-2">
                          <div className="txt-primary font-semibold whitespace-nowrap">{bundle.shortTitle}</div>
                          <div className="txt-faint text-[10px] font-mono-tabular whitespace-nowrap">
                            {report.serdes_report.metrics.link_margin_db?.toFixed(1) ?? '--'} dB ·{' '}
                            {report.trace_report.metrics.dropped_frames}/{report.trace_report.metrics.total_frames} drops
                          </div>
                        </td>
                        {STAGE_ORDER.map((stage) => {
                          const st = stages[stage];
                          const firstPart = st.parts[0] ?? 'N/A';
                          const compKey = `${stage}:${firstPart}`;
                          const activeComp = activeComponentDetail && `${activeComponentDetail.stage}:${activeComponentDetail.component}` === compKey;
                          const pillCls =
                            st.status === 'FAIL'
                              ? 'pill-crit'
                              : st.status === 'WARN'
                                ? 'pill-warn'
                                : 'pill-ok';
                          const multiLabel =
                            stage === 'link'
                              ? `${st.parts.length} PHYs`
                              : stage === 'imager'
                                ? `${st.parts.length} sensors`
                                : stage === 'serializer'
                                  ? `${st.parts.length} TX chips`
                                  : `${st.parts.length} RX chips`;
                          const shortSingle = firstPart
                            .replace('NVIDIA Jetson Orin CSI-2', 'Jetson Orin')
                            .replace('Linux V4L2 CSI-2 RX', 'Linux V4L2')
                            .replace('Automotive ISP CSI-2 RX', 'Auto ISP RX')
                            .replace(' (vb2-dma-contig)', '');
                          return (
                            <td key={stage} className="py-2 pr-1.5">
                              <button
                                onClick={() => setSelectedComponentKey(compKey)}
                                className={`w-full max-w-[138px] rounded px-1.5 py-1 text-left transition ${pillCls} ${
                                  activeComp ? 'ring-2 ring-sky-500' : 'hover:opacity-90'
                                }`}
                                title={`Click to view tests evaluated for ${st.parts.join(', ')}`}
                              >
                                <div className="truncate text-[10.5px] font-semibold">
                                  {st.parts.length > 1 ? multiLabel : shortSingle}
                                </div>
                                <div className="mt-0.5 flex items-center justify-between text-[9.5px] font-mono-tabular">
                                  <span>{st.status}</span>
                                  <span>{st.finding_count > 0 ? `${st.finding_count} err` : 'OK'}</span>
                                </div>
                              </button>
                            </td>
                          );
                        })}
                        <td className="py-2 pr-2">
                          <div className="flex items-center gap-1">
                            <StatusBadge status={report.overall_status} />
                            <SeverityBadge severity={report.severity} />
                          </div>
                        </td>
                        <td className="py-2 text-right">
                          <button
                            onClick={() =>
                              onSelectScenario(bundle.id, domainToTab(report.primary_domain))
                            }
                            className="theme-btn-primary inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold"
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

          {/* Interactive Component Inspector: "Tests Seen Accordingly" */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="surface-card rounded-md p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="txt-primary text-sm font-semibold">
                  Tracked Components ({filteredComponents.length})
                </h3>
              </div>
              <div className="mb-3 flex flex-wrap gap-1.5">
                <button
                  onClick={() => setSelectedStageFilter('all')}
                  className={`rounded px-2 py-1 text-[11px] font-medium ${
                    selectedStageFilter === 'all' ? 'pill-accent font-semibold' : 'theme-btn'
                  }`}
                >
                  All Stages
                </button>
                {STAGE_ORDER.map((st) => (
                  <button
                    key={st}
                    onClick={() => setSelectedStageFilter(st)}
                    className={`rounded px-2 py-1 text-[11px] font-medium ${
                      selectedStageFilter === st ? 'pill-accent font-semibold' : 'theme-btn'
                    }`}
                  >
                    {STAGE_LABELS[st].split(' ')[0]}
                  </button>
                ))}
              </div>

              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {filteredComponents.map((comp) => {
                  const key = `${comp.stage}:${comp.component}`;
                  const active =
                    activeComponentDetail &&
                    `${activeComponentDetail.stage}:${activeComponentDetail.component}` === key;
                  const failCount = comp.scenarios.filter((s) => s.stage_status === 'FAIL').length;
                  const warnCount = comp.scenarios.filter((s) => s.stage_status === 'WARN').length;
                  return (
                    <button
                      key={key}
                      onClick={() => setSelectedComponentKey(key)}
                      className={`flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-xs transition ${
                        active ? 'pill-accent font-semibold' : 'surface-inset surface-hover'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="txt-primary truncate font-medium">{comp.component}</div>
                        <div className="txt-faint text-[10px]">{comp.stage_label}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1 font-mono-tabular text-[10px]">
                        <span className="txt-muted">{comp.scenarios.length} sc</span>
                        {failCount > 0 && <span className="pill-crit rounded px-1">{failCount}F</span>}
                        {warnCount > 0 && <span className="pill-warn rounded px-1">{warnCount}W</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="surface-card rounded-md p-4 lg:col-span-2">
              {activeComponentDetail ? (
                <div className="space-y-4">
                  <div className="border-theme flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                    <div>
                      <span className="pill-accent rounded px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase">
                        {activeComponentDetail.stage_label}
                      </span>
                      <h3 className="txt-primary mt-1 text-base font-bold">
                        {activeComponentDetail.component}
                      </h3>
                    </div>
                    <button
                      onClick={() => {
                        setSubView('whatif');
                      }}
                      className="theme-btn-primary inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold"
                    >
                      <FlaskConical className="h-3.5 w-3.5" />
                      Test Variants in What-If Lab
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="surface-inset rounded p-3">
                      <div className="txt-muted mb-2 text-[11px] font-semibold uppercase tracking-wider">
                        Deterministic Tests Run for This Component
                      </div>
                      <ul className="txt-secondary space-y-1.5 text-xs">
                        {activeComponentDetail.tests_evaluated.map((testName) => (
                          <li key={testName} className="flex items-start gap-2">
                            <Check className="txt-accent mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{testName}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="surface-inset rounded p-3">
                      <div className="txt-muted mb-2 text-[11px] font-semibold uppercase tracking-wider">
                        Scenario Track Record ({activeComponentDetail.scenarios.length} Scenarios)
                      </div>
                      <div className="space-y-1.5">
                        {activeComponentDetail.scenarios.map((sc) => (
                          <div
                            key={sc.scenario_id}
                            className="surface-card flex items-center justify-between rounded px-2.5 py-1.5 text-xs"
                          >
                            <div>
                              <div className="txt-primary font-medium">{sc.shortTitle}</div>
                              <div className="txt-faint text-[10px] font-mono-tabular">
                                {sc.rules_triggered.length > 0
                                  ? sc.rules_triggered.join(', ')
                                  : 'All stage rules passed'}
                              </div>
                            </div>
                            <StatusBadge status={sc.stage_status} />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Multi-Camera Orin Combined Chains Breakdown */}
          {multiCamEntries.length > 0 && (
            <div className="surface-card rounded-md p-4">
              <div className="mb-3">
                <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
                  <Cable className="txt-ok h-4 w-4" />
                  Combined 5-Camera NVIDIA Jetson Orin CSI-2 Suites (Healthy vs. Stress)
                </h3>
                <p className="txt-muted text-xs">
                  All 5 sensor + SerDes chains (IMX728 GMSL2, AR0823AT FPD-Link III, OX08B40 GMSL3, IMX623 FPD-Link IV, AR0233AT GMSL2) aggregated on Orin NVCSI.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {multiCamEntries.map(({ bundle, report }) => (
                  <div
                    key={bundle.id}
                    className="surface-inset rounded p-3"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="txt-primary text-xs font-semibold">{bundle.label}</div>
                        <div className="txt-muted text-[11px] font-mono-tabular">
                          CSI-2 Util: {report.serdes_report.metrics.bandwidth_utilization_pct.toFixed(1)}% · Drops: {report.trace_report.metrics.dropped_frames}/{report.trace_report.metrics.total_frames}
                        </div>
                      </div>
                      <StatusBadge status={report.overall_status} />
                    </div>
                    <div className="space-y-1.5">
                      {(report.serdes_report.links ?? []).map((lk) => (
                        <div
                          key={lk.link_id}
                          className="surface-card flex flex-wrap items-center justify-between gap-2 rounded px-2.5 py-1.5 text-[11px] font-mono-tabular"
                        >
                          <div className="txt-primary">
                            <span className="font-semibold">{lk.sensor}</span>{' '}
                            <span className="txt-muted">
                              ({lk.serializer}/{lk.deserializer} · {lk.protocol})
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <span className="txt-muted">
                              {lk.csi_port} VC{lk.tx_vc_id}→{lk.rx_vc_id}
                            </span>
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
        </>
      )}

      {subView === 'whatif' && (
        <div className="space-y-6">
          {/* Same-Scenario Component Swapper Controls */}
          <div className="surface-card rounded-md p-4">
            <div className="border-theme mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
                  <SlidersHorizontal className="txt-accent h-4 w-4" />
                  Same-Scenario Hardware Swapper — Test Different Imager, SerDes, SoC &amp; ISP
                </h3>
                <p className="txt-muted text-xs">
                  Hold scenario conditions constant (thermal soak, I2C timings, Linux capture trace, IQ baselines) and swap components in between to verify compatibility and triggered tests.
                </p>
              </div>
              {onApplyVariant && (
                <button
                  onClick={() =>
                    onApplyVariant(
                      whatIfBundle.id,
                      {
                        serdes: whatIfSwapped.swappedSerdes,
                        trace: whatIfSwapped.swappedTrace,
                        isp: whatIfSwapped.swappedIsp,
                      },
                      domainToTab(whatIfSwapped.report.primary_domain)
                    )
                  }
                  className="theme-btn-primary inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold"
                >
                  <Play className="h-3.5 w-3.5" />
                  Load Variant into Tabs 1–4
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="txt-muted block text-[11px] font-semibold uppercase">Base Scenario</label>
                <select
                  value={whatIfScenarioId}
                  onChange={(e) => {
                    setWhatIfScenarioId(e.target.value as ScenarioId);
                    setSelectedCell(null);
                  }}
                  className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs"
                >
                  {bundles.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.shortTitle}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="txt-muted block text-[11px] font-semibold uppercase">Imager</label>
                <select
                  value={swapImager}
                  onChange={(e) => setSwapImager(e.target.value)}
                  className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs"
                >
                  <option value="">Scenario Default</option>
                  {Object.values(IMAGERS).map((img) => (
                    <option key={img.id} value={img.id}>
                      {img.part} ({img.width}x{img.height})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="txt-muted block text-[11px] font-semibold uppercase">Serializer (TX)</label>
                <select
                  value={swapSerializer}
                  onChange={(e) => setSwapSerializer(e.target.value)}
                  className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs"
                >
                  <option value="">Scenario Default</option>
                  {Object.values(SERIALIZERS).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.part} ({s.protocol})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="txt-muted block text-[11px] font-semibold uppercase">Deserializer (RX)</label>
                <select
                  value={swapDeserializer}
                  onChange={(e) => setSwapDeserializer(e.target.value)}
                  className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs"
                >
                  <option value="">Scenario Default</option>
                  {Object.values(DESERIALIZERS).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.part} ({d.protocol})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="txt-muted block text-[11px] font-semibold uppercase">SoC CSI-2 RX</label>
                <select
                  value={swapSoc}
                  onChange={(e) => setSwapSoc(e.target.value)}
                  className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs"
                >
                  <option value="">Scenario Default</option>
                  {Object.values(SOC_RECEIVERS).map((soc) => (
                    <option key={soc.id} value={soc.id}>
                      {soc.part}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="txt-muted block text-[11px] font-semibold uppercase">ISP Candidate</label>
                <select
                  value={swapIsp}
                  onChange={(e) => setSwapIsp(e.target.value)}
                  className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs"
                >
                  <option value="">Scenario Default</option>
                  {Object.values(ISP_PROFILES).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Baseline vs Swapped Side-by-Side Diff */}
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="surface-inset rounded p-3">
                <div className="flex items-center justify-between">
                  <span className="txt-muted text-xs font-semibold uppercase">
                    Original Scenario Hardware
                  </span>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={whatIfBaseline.overall_status} />
                    <SeverityBadge severity={whatIfBaseline.severity} />
                  </div>
                </div>
                <div className="txt-primary mt-2 text-xs font-mono-tabular">
                  {whatIfBaseline.serdes_report.metrics.sensor} →{' '}
                  {whatIfBaseline.serdes_report.metrics.serializer}/
                  {whatIfBaseline.serdes_report.metrics.deserializer} (
                  {whatIfBaseline.serdes_report.metrics.protocol})
                </div>
                <div className="txt-muted mt-1 text-xs">
                  CSI Util: {whatIfBaseline.serdes_report.metrics.bandwidth_utilization_pct}% · Findings:{' '}
                  {whatIfBaseline.serdes_report.findings.length +
                    whatIfBaseline.trace_report.findings.length +
                    whatIfBaseline.iq_report.findings.length}
                </div>
              </div>

              <div
                className="surface-inset rounded p-3"
                style={hasCustomSwap ? { borderColor: 'var(--border-accent-soft)' } : undefined}
              >
                <div className="flex items-center justify-between">
                  <span className="txt-accent text-xs font-semibold uppercase">
                    {hasCustomSwap ? 'Swapped Variant Result' : 'Variant Preview (Default)'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={whatIfSwapped.report.overall_status} />
                    <SeverityBadge severity={whatIfSwapped.report.severity} />
                  </div>
                </div>
                <div className="txt-primary mt-2 text-xs font-mono-tabular">
                  {whatIfSwapped.report.serdes_report.metrics.sensor} →{' '}
                  {whatIfSwapped.report.serdes_report.metrics.serializer}/
                  {whatIfSwapped.report.serdes_report.metrics.deserializer} (
                  {whatIfSwapped.report.serdes_report.metrics.protocol})
                </div>
                <div className="txt-muted mt-1 text-xs">
                  CSI Util: {whatIfSwapped.report.serdes_report.metrics.bandwidth_utilization_pct}% · Findings:{' '}
                  {whatIfSwapped.report.serdes_report.findings.length +
                    whatIfSwapped.report.trace_report.findings.length +
                    whatIfSwapped.report.iq_report.findings.length}{' '}
                  · {whatIfSwapped.report.triage_synthesis.root_cause_title}
                </div>
              </div>
            </div>
          </div>

          {/* 5 Imagers x 6 SerDes Pairs Combinatorial Matrix */}
          <div className="surface-card rounded-md p-4">
            <div className="mb-3">
              <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
                <FlaskConical className="txt-accent h-4 w-4" />
                Combinatorial Imager × SerDes Matrix for {whatIfBundle.shortTitle} (30 Combinations)
              </h3>
              <p className="txt-muted text-xs">
                Every cell runs deterministic CSI-2 bandwidth, forward-link capacity, metadata framing, I2C speed/boot delay, and trace/IQ checks. Click any cell to inspect exact tests below.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-theme txt-muted border-b text-[11px] uppercase tracking-wider">
                    <th className="py-2 pr-3">Imager</th>
                    {variantGrid.serdes_pairs.map((pair) => (
                      <th key={pair.id} className="py-2 pr-2">
                        {pair.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {variantGrid.imagers.map((img) => (
                    <tr key={img.id} className="border-theme-muted border-b last:border-b-0">
                      <td className="py-2.5 pr-3">
                        <div className="txt-primary font-semibold">{img.part}</div>
                        <div className="txt-faint text-[10px] font-mono-tabular">
                          {img.width}×{img.height}@{img.fps} · {img.metadata_offset_bytes}B meta
                        </div>
                      </td>
                      {variantGrid.serdes_pairs.map((pair) => {
                        const cell = variantGrid.cells.find(
                          (c) => c.imager_id === img.id && c.serdes_pair_id === pair.id
                        )!;
                        const active =
                          inspectedCell &&
                          inspectedCell.imager_id === cell.imager_id &&
                          inspectedCell.serdes_pair_id === cell.serdes_pair_id;
                        const cellCls =
                          cell.serdes_status === 'FAIL'
                            ? 'pill-crit'
                            : cell.serdes_status === 'WARN'
                              ? 'pill-warn'
                              : 'pill-ok';
                        return (
                          <td key={pair.id} className="py-2 pr-2">
                            <button
                              onClick={() =>
                                setSelectedCell({ imagerId: img.id, pairId: pair.id })
                              }
                              className={`w-full rounded px-2 py-1.5 text-left font-mono-tabular transition ${cellCls} ${
                                active ? 'ring-2 ring-sky-500' : 'hover:opacity-90'
                              }`}
                            >
                              <div className="flex items-center justify-between text-[11px] font-semibold">
                                <span>PHY: {cell.serdes_status}</span>
                                <span>{cell.bandwidth_utilization_pct.toFixed(0)}%</span>
                              </div>
                              <div className="mt-0.5 truncate text-[10px]">
                                All: {cell.overall_status} ({cell.findings.length})
                              </div>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Selected Variant Cell Detailed Findings */}
          {inspectedCell && (
            <div className="surface-card rounded-md p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="txt-primary text-sm font-semibold">
                    Tests &amp; Findings for {inspectedCell.imager_part} + {inspectedCell.serdes_label}
                  </h4>
                  <p className="txt-muted text-xs font-mono-tabular">
                    Payload: {inspectedCell.raw_pixel_rate_mbps} Mbps · CSI Util:{' '}
                    {inspectedCell.bandwidth_utilization_pct}% · PHY: {inspectedCell.serdes_status} · Trace:{' '}
                    {inspectedCell.trace_status} · IQ: {inspectedCell.iq_status}
                  </p>
                </div>
                {onApplyVariant && (
                  <button
                    onClick={() =>
                      onApplyVariant(
                        whatIfBundle.id,
                        {
                          serdes: inspectedCell.swappedSerdes,
                          trace: inspectedCell.swappedTrace,
                          isp: inspectedCell.swappedIsp,
                        },
                        'serdes'
                      )
                    }
                    className="theme-btn-primary inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Inspect This Combination in Tabs 1–4
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {inspectedCell.findings.length === 0 ? (
                  <div className="pill-ok rounded px-4 py-3 text-xs">
                    All deterministic SerDes, CSI-2, Linux trace, and ISP IQ checks passed for this hardware combination.
                  </div>
                ) : (
                  inspectedCell.findings.map((f) => <FindingCard key={f.id} finding={f} />)
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
