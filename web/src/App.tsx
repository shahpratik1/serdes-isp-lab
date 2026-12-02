import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Cable,
  Code2,
  Cpu,
  LayoutGrid,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { runAllScenarios, runFullAnalysis } from './analyzers';
import { SCENARIO_BUNDLES, SCENARIO_LIST } from './fixtures';
import { AiTriageCopilotTab } from './components/AiTriageCopilotTab';
import { AllScenariosMatrixTab } from './components/AllScenariosMatrixTab';
import { IspIqGateTab } from './components/IspIqGateTab';
import { JsonCustomizerDrawer } from './components/JsonCustomizerDrawer';
import { MediaTraceProfilerTab } from './components/MediaTraceProfilerTab';
import { SerdesAuditorTab } from './components/SerdesAuditorTab';
import { SeverityBadge, StatusBadge } from './components/StatusBadge';
import type {
  IspParamsBundle,
  LinuxTraceLog,
  ScenarioId,
  SerdesConfig,
} from './types/diagnostics';

type WorkstationTab = 'matrix' | 'serdes' | 'trace' | 'iq' | 'copilot';

export function App() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('scenario_1_gmsl_crc_drop');
  const [activeTab, setActiveTab] = useState<WorkstationTab>('serdes');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [customOverride, setCustomOverride] = useState<{
    serdes: SerdesConfig;
    trace: LinuxTraceLog;
    isp: IspParamsBundle;
  } | null>(null);

  const baseBundle = SCENARIO_BUNDLES[scenarioId];
  const activeSerdes = customOverride?.serdes ?? baseBundle.serdes;
  const activeTrace = customOverride?.trace ?? baseBundle.trace;
  const activeIsp = customOverride?.isp ?? baseBundle.isp;

  const report = useMemo(
    () => runFullAnalysis(activeSerdes, activeTrace, activeIsp),
    [activeSerdes, activeTrace, activeIsp]
  );

  const batchSummary = useMemo(() => runAllScenarios(SCENARIO_LIST), []);

  const handleSelectScenario = (
    id: ScenarioId,
    targetTab?: 'serdes' | 'trace' | 'iq' | 'copilot'
  ) => {
    setScenarioId(id);
    setCustomOverride(null);
    if (targetTab) {
      setActiveTab(targetTab);
    } else if (id === 'scenario_2_v4l2_dma_starvation') {
      setActiveTab('trace');
    } else if (id === 'scenario_3_hdr_awb_regression') {
      setActiveTab('iq');
    } else {
      setActiveTab('serdes');
    }
  };

  const tabs: {
    id: WorkstationTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: React.ReactNode;
  }[] = [
    {
      id: 'matrix',
      label: `0. All Scenarios Check (${batchSummary.total_scenarios})`,
      icon: LayoutGrid,
      badge: <StatusBadge status={batchSummary.overall_status} />,
    },
    {
      id: 'serdes',
      label: '1. SerDes & CSI-2 Link Auditor',
      icon: Cable,
      badge: <StatusBadge status={report.serdes_report.status} />,
    },
    {
      id: 'trace',
      label: '2. Linux Media Trace & Cadence Profiler',
      icon: Activity,
      badge: <StatusBadge status={report.trace_report.status} />,
    },
    {
      id: 'iq',
      label: '3. ISP IQ Regression Gate',
      icon: SlidersHorizontal,
      badge: <StatusBadge status={report.iq_report.status} />,
    },
    {
      id: 'copilot',
      label: '4. AI Triage & Supplier Escalation Copilot',
      icon: Bot,
      badge: <SeverityBadge severity={report.severity} />,
    },
  ];

  const sm = report.serdes_report.metrics;
  const tm = report.trace_report.metrics;

  return (
    <div className="min-h-screen bg-[#090d14] text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#090d14]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-100">
                  SerDesLens
                </h1>
                <span className="rounded border border-slate-700 bg-[#0f172a] px-1.5 py-0.5 text-[10px] font-mono-tabular text-slate-400">
                  SCHEMA v{report.schema_version}
                </span>
                {customOverride && (
                  <span className="rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold text-sky-300">
                    CUSTOM JSON
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Automotive Camera SerDes · V4L2 Trace · ISP IQ Diagnostics Workstation
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-0.5 rounded-md border border-slate-800 bg-[#0f172a] p-0.5">
              {SCENARIO_LIST.map((sc) => {
                const active = sc.id === scenarioId && !customOverride;
                const selectedBase = sc.id === scenarioId;
                return (
                  <button
                    key={sc.id}
                    onClick={() => handleSelectScenario(sc.id)}
                    className={`rounded px-2.5 py-1 text-xs font-mono-tabular transition ${
                      active
                        ? 'border border-sky-500/40 bg-sky-500/20 text-sky-200'
                        : selectedBase
                          ? 'bg-slate-800 text-slate-200'
                          : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sc.shortTitle}
                  </button>
                );
              })}
            </div>

            <button
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0f172a] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-200"
            >
              <Code2 className="h-3.5 w-3.5 text-sky-400" />
              Edit / Upload JSON
            </button>

            {customOverride && (
              <button
                onClick={() => setCustomOverride(null)}
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Verdict & Telemetry Summary Ribbon */}
        <div className="border-t border-slate-800/80 bg-[#0f172a]/90">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusBadge status={report.overall_status} size="md" />
              <SeverityBadge severity={report.severity} />
              <span className="font-mono-tabular text-slate-300">
                Primary Domain:{' '}
                <strong className="text-sky-300">{report.primary_domain}</strong>
              </span>
              <span className="hidden text-slate-600 sm:inline">|</span>
              <span className="text-slate-400">
                {sm.sensor} + {sm.serializer}/{sm.deserializer} ({sm.protocol}) → {sm.soc_receiver}
              </span>
            </div>
            <div className="flex items-center gap-4 font-mono-tabular text-[11px] text-slate-400">
              <span>
                Margin: <b className="text-slate-200">{sm.link_margin_db?.toFixed(1) ?? '--'}dB</b>
              </span>
              <span>
                Drops:{' '}
                <b className="text-slate-200">
                  {tm.dropped_frames}/{tm.total_frames}
                </b>
              </span>
              <span>
                CRC/ECC:{' '}
                <b className="text-slate-200">
                  {tm.csi_crc_errors}/{tm.csi_ecc_errors}
                </b>
              </span>
              <span>
                IQ: <b className="text-slate-200">{report.iq_report.status}</b>
              </span>
            </div>
          </div>
        </div>

        {/* 4 Workstation Tabs Navigation */}
        <div className="border-t border-slate-800 bg-[#090d14]">
          <div className="mx-auto flex max-w-7xl overflow-x-auto px-4 sm:px-6">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-medium transition ${
                    isActive
                      ? 'border-sky-400 bg-[#0f172a]/70 text-sky-200'
                      : 'border-transparent text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${isActive ? 'text-sky-400' : 'text-slate-500'}`} />
                  <span>{tab.label}</span>
                  {tab.badge}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {activeTab === 'matrix' && (
          <AllScenariosMatrixTab
            bundles={SCENARIO_LIST}
            activeScenarioId={scenarioId}
            onSelectScenario={handleSelectScenario}
          />
        )}
        {activeTab === 'serdes' && (
          <SerdesAuditorTab config={activeSerdes} report={report.serdes_report} />
        )}
        {activeTab === 'trace' && (
          <MediaTraceProfilerTab
            trace={activeTrace}
            report={report.trace_report}
            telemetrySvg={baseBundle.telemetrySvg}
          />
        )}
        {activeTab === 'iq' && (
          <IspIqGateTab isp={activeIsp} report={report.iq_report} />
        )}
        {activeTab === 'copilot' && (
          <AiTriageCopilotTab
            report={report}
            serdes={activeSerdes}
            trace={activeTrace}
            isp={activeIsp}
          />
        )}
      </main>

      <JsonCustomizerDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        scenarioLabel={baseBundle.label}
        isCustomized={Boolean(customOverride)}
        serdes={activeSerdes}
        trace={activeTrace}
        isp={activeIsp}
        onApply={(next) => setCustomOverride(next)}
        onReset={() => setCustomOverride(null)}
      />
    </div>
  );
}

export default App;
