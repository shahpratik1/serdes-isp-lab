import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Cloud,
  Copy,
  Cpu,
  Eye,
  FileCode2,
  Play,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import { fetchScenarioBundle, generateAiSummary } from '../api/workerClient';
import type {
  AnalyzeResponsePayload,
  IqReport,
  IspParamsBundle,
  LinuxTraceLog,
  PipelineStage,
  ScenarioCatalogSummary,
  ScenarioId,
  SerdesConfig,
  SerdesReport,
  TraceReport,
  VerdictStatus,
} from '../types/diagnostics';
import { AiTriageCopilotTab } from './AiTriageCopilotTab';
import { IspIqGateTab } from './IspIqGateTab';
import { MediaTraceProfilerTab } from './MediaTraceProfilerTab';
import { SerdesAuditorTab } from './SerdesAuditorTab';
import { StatusBadge } from './StatusBadge';

type DeepDiveTab = 'serdes' | 'trace' | 'iq' | 'copilot';

interface LiveCheckViewProps {
  workerUrl: string;
  scenarios: ScenarioCatalogSummary[];
  activeScenarioId: ScenarioId;
  onSelectScenario: (id: ScenarioId) => void;
  onRunCheck: (override?: {
    serdes: SerdesConfig;
    trace: LinuxTraceLog;
    isp: IspParamsBundle;
  }) => void;
  onOpenJsonDrawer: () => void;
  onOpenSwapper: (id: ScenarioId) => void;
  isCustomized: boolean;
  streaming: boolean;
  progress: number;
  progressLabel: string;
  edgeColo: string | null;
  serdesReport: SerdesReport | null;
  traceReport: TraceReport | null;
  iqReport: IqReport | null;
  analysisResult: AnalyzeResponsePayload | null;
  streamError: string | null;
}

const STAGE_ORDER: PipelineStage[] = [
  'imager',
  'serializer',
  'link',
  'deserializer',
  'soc_capture',
  'isp',
];

function cardTone(status: VerdictStatus): string {
  if (status === 'PASS') return 'border-emerald-500/35 bg-emerald-500/8';
  if (status === 'WARN') return 'border-amber-500/40 bg-amber-500/10';
  return 'border-rose-500/45 bg-rose-500/10';
}

export const LiveCheckView: React.FC<LiveCheckViewProps> = ({
  workerUrl,
  scenarios,
  activeScenarioId,
  onSelectScenario,
  onRunCheck,
  onOpenJsonDrawer,
  onOpenSwapper,
  isCustomized,
  streaming,
  progress,
  progressLabel,
  edgeColo,
  serdesReport,
  traceReport,
  iqReport,
  analysisResult,
  streamError,
}) => {
  const [selectedStage, setSelectedStage] = useState<PipelineStage | null>(null);
  const [deepDiveOpen, setDeepDiveOpen] = useState(false);
  const [deepDiveTab, setDeepDiveTab] = useState<DeepDiveTab>('serdes');
  const [bundleSvg, setBundleSvg] = useState<string>('');
  const [copiedBrief, setCopiedBrief] = useState(false);

  const [aiSummaryText, setAiSummaryText] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiProvider, setAiProvider] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    setAiSummaryText(null);
    setAiNotice(null);
    setAiProvider(null);
    if (analysisResult?.plainEnglish.failingStage) {
      setSelectedStage(analysisResult.plainEnglish.failingStage);
    } else {
      setSelectedStage(null);
    }
  }, [analysisResult]);

  useEffect(() => {
    if (!deepDiveOpen || !workerUrl) return;
    let active = true;
    fetchScenarioBundle(workerUrl, activeScenarioId)
      .then((b) => {
        if (active) setBundleSvg(b.telemetrySvg);
      })
      .catch(() => {
        if (active) setBundleSvg('');
      });
    return () => {
      active = false;
    };
  }, [deepDiveOpen, workerUrl, activeScenarioId]);

  const handleCopyBrief = async () => {
    if (!analysisResult) return;
    try {
      await navigator.clipboard.writeText(analysisResult.escalationMarkdown);
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 1800);
    } catch {
      setCopiedBrief(false);
    }
  };

  const handleAskEdgeAi = async () => {
    if (!analysisResult) return;
    setAiLoading(true);
    try {
      const res = await generateAiSummary(workerUrl, {
        report: analysisResult.report,
        serdes: analysisResult.configs?.serdes,
        trace: analysisResult.configs?.trace,
        isp: analysisResult.configs?.isp,
        useWorkersAi: true,
        userPrompt:
          'Give a short, plain-English 3-bullet summary explaining what broke, customer impact, and the single best next verification step.',
      });
      setAiSummaryText(res.markdown || res.executiveSummary);
      setAiProvider(res.provider);
      setAiNotice(res.notice ?? null);
    } catch (err) {
      setAiNotice(
        `Could not reach Workers AI (${err instanceof Error ? err.message : 'network error'}).`
      );
    } finally {
      setAiLoading(false);
    }
  };

  const configs = analysisResult?.configs;
  const plain = analysisResult?.plainEnglish;
  const attribution = analysisResult?.attribution;

  return (
    <div className="space-y-6">
      {/* 1. Guided Symptom & Camera Bench Picker */}
      <section className="surface-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-500">
              Step 1 · Select Camera Bench or Symptom
            </span>
            <h2 className="mt-0.5 text-base font-semibold text-[var(--text-primary)]">
              What are you testing today?
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenJsonDrawer}
              className="theme-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              {isCustomized ? 'Custom Capture Loaded' : 'Upload / Edit Capture'}
            </button>
            <button
              type="button"
              onClick={() => onRunCheck()}
              disabled={streaming}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" />
              {streaming ? 'Streaming Edge Check...' : 'Run Live Edge Check'}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {scenarios.map((sc) => {
            const active = sc.id === activeScenarioId;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => onSelectScenario(sc.id)}
                className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/40'
                    : 'surface-inset hover:border-[var(--border-strong)]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-mono text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                      {sc.serdesStandard}
                    </span>
                    <StatusBadge status={sc.expectedStatus} size="sm" />
                  </div>
                  <div className="mt-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    {sc.symptomTag}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[var(--text-secondary)]">
                    {sc.symptomPlain}
                  </p>
                </div>
                <div className="mt-2.5 truncate font-mono text-[10px] text-[var(--text-muted)]">
                  {sc.sensor}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Live Cloudflare Worker SSE Progress & Popping Stage Scorecards */}
      <section className="surface-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className={`h-4 w-4 ${streaming ? 'animate-pulse text-sky-500' : 'text-emerald-500'}`} />
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {progressLabel || 'Ready to stream diagnostics from Cloudflare Worker'}
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
            {edgeColo && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-sky-600 dark:text-sky-400">
                <Cloud className="h-3 w-3" /> Edge: {edgeColo}
              </span>
            )}
            {analysisResult && (
              <span>{analysisResult.serverTimingMs} ms edge compute</span>
            )}
            <span>{progress}%</span>
          </div>
        </div>

        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-500/20">
          <div
            className="h-full rounded-full bg-sky-500 transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        {streamError && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500">
            {streamError}
          </div>
        )}

        {/* Pop-in Live Stage Tiles */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* Card 1: SerDes & CSI-2 Link */}
          <div
            className={`rounded-xl border p-4 transition-all ${
              serdesReport
                ? `${cardTone(serdesReport.status)} animate-edge-pop`
                : 'surface-inset opacity-60'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Cpu className="h-4 w-4 text-sky-500" />
                1. Physical Link & CSI-2
              </div>
              {serdesReport ? (
                <StatusBadge status={serdesReport.status} size="sm" />
              ) : (
                <span className="font-mono text-[10px] text-[var(--text-muted)]">WAITING</span>
              )}
            </div>
            {serdesReport && (
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">Link Margin</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {serdesReport.metrics.link_margin_db !== null
                      ? `${serdesReport.metrics.link_margin_db.toFixed(1)} dB`
                      : 'N/A'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">Bandwidth Used</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {serdesReport.metrics.bandwidth_utilization_pct.toFixed(1)}%
                  </div>
                </div>
                <div className="col-span-2 truncate text-[11px] text-[var(--text-secondary)]">
                  {serdesReport.metrics.protocol} · {serdesReport.findings.length} finding(s)
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Linux Media Cadence */}
          <div
            className={`rounded-xl border p-4 transition-all ${
              traceReport
                ? `${cardTone(traceReport.status)} animate-edge-pop`
                : 'surface-inset opacity-60'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Activity className="h-4 w-4 text-indigo-500" />
                2. Video Timing & DMA
              </div>
              {traceReport ? (
                <StatusBadge status={traceReport.status} size="sm" />
              ) : (
                <span className="font-mono text-[10px] text-[var(--text-muted)]">WAITING</span>
              )}
            </div>
            {traceReport && (
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">Dropped Frames</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {traceReport.metrics.dropped_frames}/{traceReport.metrics.total_frames}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">P95 Latency</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {traceReport.metrics.latency_ms_p95.toFixed(1)} ms
                  </div>
                </div>
                <div className="col-span-2 truncate text-[11px] text-[var(--text-secondary)]">
                  CRC Errors: {traceReport.metrics.csi_crc_errors} · Jitter P95:{' '}
                  {traceReport.metrics.vsync_jitter_ms_p95.toFixed(2)} ms
                </div>
              </div>
            )}
          </div>

          {/* Card 3: ISP Image Quality */}
          <div
            className={`rounded-xl border p-4 transition-all ${
              iqReport
                ? `${cardTone(iqReport.status)} animate-edge-pop`
                : 'surface-inset opacity-60'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Eye className="h-4 w-4 text-amber-500" />
                3. Image Quality Gate
              </div>
              {iqReport ? (
                <StatusBadge status={iqReport.status} size="sm" />
              ) : (
                <span className="font-mono text-[10px] text-[var(--text-muted)]">WAITING</span>
              )}
            </div>
            {iqReport && (
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">Highlight Clipping</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {iqReport.metrics.highlight_clipping_candidate_pct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">Color Delta-E</div>
                  <div className="font-mono font-semibold text-[var(--text-primary)]">
                    {iqReport.metrics.awb_delta_e_candidate.toFixed(2)}
                  </div>
                </div>
                <div className="col-span-2 truncate text-[11px] text-[var(--text-secondary)]">
                  Shadow Noise: {iqReport.metrics.shadow_noise_candidate_db.toFixed(1)} dB ·{' '}
                  {iqReport.findings.length} finding(s)
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Plain-English Hero Diagnosis + 6-Stage Visual Pipeline */}
      {plain && analysisResult && attribution && (
        <section className="surface-card animate-edge-pop rounded-2xl p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={analysisResult.report.overall_status} size="md" />
                <span className="pill-accent rounded-full px-2.5 py-0.5 text-xs font-semibold">
                  {plain.statusLabel}
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  Where: <strong className="text-[var(--text-primary)]">{plain.whereItFailed}</strong>
                </span>
              </div>

              <h3 className="mt-3 text-xl font-bold tracking-tight text-[var(--text-primary)]">
                {plain.headline}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                {plain.whatHappened}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                Why it matters: {plain.whyItMatters}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onOpenSwapper(activeScenarioId)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Try Hardware Fix in Swapper
              </button>
              <button
                type="button"
                onClick={() => void handleAskEdgeAi()}
                disabled={aiLoading}
                className="theme-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                {aiLoading ? 'Summarizing...' : 'Ask Workers AI'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyBrief()}
                className="theme-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
              >
                {copiedBrief ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedBrief ? 'Copied Brief' : 'Copy Supplier Brief'}
              </button>
            </div>
          </div>

          {aiSummaryText && (
            <div className="surface-inset mt-4 rounded-xl border border-sky-500/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-sky-500">
                  <Sparkles className="h-3.5 w-3.5" />
                  Cloudflare Edge Summary ({aiProvider})
                </span>
                {aiNotice && <span className="text-[11px] text-[var(--text-muted)]">{aiNotice}</span>}
              </div>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--text-primary)]">
                {aiSummaryText}
              </pre>
            </div>
          )}

          {/* 6-Stage Interactive Hardware Pipeline Strip */}
          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--text-primary)]">
                Where in the camera chain the issue sits (click any stage)
              </span>
              <span className="text-[var(--text-muted)]">
                Owner: {analysisResult.report.triage_synthesis.escalation_owner}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
              {STAGE_ORDER.map((stageKey, idx) => {
                const st = attribution[stageKey];
                const isSelected = selectedStage === stageKey;
                return (
                  <button
                    key={stageKey}
                    type="button"
                    onClick={() => setSelectedStage(isSelected ? null : stageKey)}
                    className={`relative flex flex-col justify-between rounded-xl border p-3 text-left transition ${cardTone(
                      st.status
                    )} ${isSelected ? 'ring-2 ring-sky-500' : 'hover:opacity-95'}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        0{idx + 1}
                      </span>
                      <StatusBadge status={st.status} size="sm" />
                    </div>
                    <div className="mt-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      {st.label}
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-[var(--text-secondary)]">
                      {st.parts.join(', ') || 'Pipeline stage'}
                    </div>
                    <div className="mt-2 text-[10px] text-[var(--text-muted)]">
                      {st.finding_count > 0
                        ? `${st.finding_count} issue(s) flagged`
                        : `${st.tests_evaluated.length} checks clean`}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedStage && attribution[selectedStage] && (
              <div className="surface-inset mt-3 rounded-xl p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {attribution[selectedStage].label} — {attribution[selectedStage].parts.join(', ')}
                  </span>
                  <StatusBadge status={attribution[selectedStage].status} size="sm" />
                </div>
                {attribution[selectedStage].findings.length > 0 ? (
                  <ul className="mt-2 space-y-1.5">
                    {attribution[selectedStage].findings.map((f) => (
                      <li key={f.id} className="text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--text-primary)]">{f.title}:</span>{' '}
                        {f.message}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[var(--text-muted)]">
                    All checks on this stage passed ({attribution[selectedStage].tests_evaluated.join('; ')}).
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Action Checklist */}
          <div className="surface-inset mt-5 rounded-xl p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <ClipboardCheck className="h-4 w-4 text-emerald-500" />
              Recommended Next Actions
            </div>
            <ol className="mt-2 space-y-1.5 text-xs text-[var(--text-secondary)]">
              {plain.nextSteps.map((step, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-500/15 font-mono text-[10px] font-bold text-sky-500">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {/* 4. Optional Progressive Disclosure: Engineering Deep Dive */}
      {analysisResult && configs && (
        <section className="surface-card rounded-2xl p-4">
          <button
            type="button"
            onClick={() => setDeepDiveOpen((o) => !o)}
            className="flex w-full items-center justify-between text-left"
          >
            <div className="flex items-center gap-2.5">
              <div className="pill-accent flex h-8 w-8 items-center justify-center rounded-lg">
                <Wrench className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  Engineering Deep Dive (Registers, V4L2 Trace, ISP Charts & Escalation Brief)
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  Hidden by default for clarity — expand for low-level SerDes/CSI-2, kernel queue, and ISP telemetry.
                </div>
              </div>
            </div>
            <span className="theme-btn inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium">
              {deepDiveOpen ? 'Hide Details' : 'Inspect Telemetry'}
              {deepDiveOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </button>

          {deepDiveOpen && (
            <div className="mt-5 space-y-4 border-t border-[var(--border-subtle)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'serdes', label: 'SerDes & CSI-2 Link' },
                      { id: 'trace', label: 'Linux Media Trace' },
                      { id: 'iq', label: 'ISP IQ Gate' },
                      { id: 'copilot', label: 'Supplier Escalation & AI' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDeepDiveTab(t.id)}
                      className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                        deepDiveTab === t.id
                          ? 'bg-sky-600 text-white'
                          : 'theme-btn'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={onOpenJsonDrawer}
                  className="theme-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs"
                >
                  Edit JSON Payloads
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {deepDiveTab === 'serdes' && (
                <SerdesAuditorTab
                  config={configs.serdes}
                  report={analysisResult.report.serdes_report}
                />
              )}
              {deepDiveTab === 'trace' && (
                <MediaTraceProfilerTab
                  trace={configs.trace}
                  report={analysisResult.report.trace_report}
                  telemetrySvg={bundleSvg}
                />
              )}
              {deepDiveTab === 'iq' && (
                <IspIqGateTab
                  isp={configs.isp}
                  report={analysisResult.report.iq_report}
                />
              )}
              {deepDiveTab === 'copilot' && (
                <AiTriageCopilotTab
                  workerUrl={workerUrl}
                  report={analysisResult.report}
                  serdes={configs.serdes}
                  trace={configs.trace}
                  isp={configs.isp}
                  deterministicMarkdown={analysisResult.escalationMarkdown}
                />
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
