import React, { useEffect, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { generateAiSummary } from '../api/workerClient';
import type {
  AiSummaryResponsePayload,
  FullAnalysisReport,
  IspParamsBundle,
  LinuxTraceLog,
  SerdesConfig,
} from '../types/diagnostics';
import { StatusBadge } from './StatusBadge';

interface AiTriageCopilotTabProps {
  workerUrl: string;
  report: FullAnalysisReport;
  serdes: SerdesConfig;
  trace: LinuxTraceLog;
  isp: IspParamsBundle;
  deterministicMarkdown: string;
}

const ENDPOINT_PRESETS = [
  {
    label: 'NVIDIA NIM (Cloud)',
    url: 'https://integrate.api.nvidia.com/v1/chat/completions',
    model: 'meta/llama-3.3-70b-instruct',
  },
  {
    label: 'OpenAI API',
    url: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
  },
  {
    label: 'Local Ollama',
    url: 'http://localhost:11434/v1/chat/completions',
    model: 'llama3.1',
  },
];

export const AiTriageCopilotTab: React.FC<AiTriageCopilotTabProps> = ({
  workerUrl,
  report,
  serdes,
  trace,
  isp,
  deterministicMarkdown,
}) => {
  const [markdown, setMarkdown] = useState(deterministicMarkdown);
  const [executiveSummary, setExecutiveSummary] = useState(
    report.triage_synthesis.root_cause_summary
  );
  const [providerMode, setProviderMode] =
    useState<AiSummaryResponsePayload['provider']>('deterministic-fallback');
  const [notice, setNotice] = useState<string | null>(null);
  const [edgeColo, setEdgeColo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const [showByok, setShowByok] = useState(false);
  const [endpointUrl, setEndpointUrl] = useState(ENDPOINT_PRESETS[0].url);
  const [model, setModel] = useState(ENDPOINT_PRESETS[0].model);
  const [apiKey, setApiKey] = useState('');
  const [userPrompt, setUserPrompt] = useState(
    'Summarize root cause concisely and list top 3 vendor bring-up checks.'
  );

  useEffect(() => {
    setMarkdown(deterministicMarkdown);
    setExecutiveSummary(report.triage_synthesis.root_cause_summary);
    setProviderMode('deterministic-fallback');
    setNotice(null);
  }, [deterministicMarkdown, report]);

  const handleRunEdgeAi = async (useByok: boolean) => {
    setLoading(true);
    setNotice(null);
    try {
      const res = await generateAiSummary(workerUrl, {
        report,
        serdes,
        trace,
        isp,
        userPrompt,
        useWorkersAi: !useByok,
        byok:
          useByok && apiKey.trim()
            ? { endpointUrl, apiKey, model }
            : undefined,
      });
      setMarkdown(res.markdown);
      setExecutiveSummary(res.executiveSummary);
      setProviderMode(res.provider);
      setEdgeColo(res.edgeColo);
      setNotice(res.notice ?? null);
    } catch (err) {
      setMarkdown(deterministicMarkdown);
      setProviderMode('deterministic-fallback');
      setNotice(
        `Edge AI call failed (${err instanceof Error ? err.message : 'network error'}) — displaying deterministic brief.`
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.scenario_id}_supplier_escalation_brief.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const syn = report.triage_synthesis;

  return (
    <div className="space-y-4">
      <div className="surface-card rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={report.overall_status} size="md" />
              <span className="pill-accent rounded px-2 py-0.5 font-mono text-xs font-semibold">
                {syn.primary_domain.toUpperCase()}
              </span>
              {edgeColo && (
                <span className="rounded bg-slate-500/10 px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                  colo: {edgeColo}
                </span>
              )}
            </div>
            <h3 className="mt-2.5 text-base font-semibold text-[var(--text-primary)]">
              {syn.root_cause_title}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              {executiveSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRunEdgeAi(false)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              {loading ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {loading ? 'Synthesizing...' : 'Summarize with Cloudflare Workers AI'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="theme-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs"
            >
              {copied ? (
                <ClipboardCheck className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? 'Copied' : 'Copy Brief'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="theme-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Download .md
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
          <div className="flex items-center gap-2">
            {providerMode === 'workers-ai' ? (
              <span className="pill-accent inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium">
                <Bot className="h-3 w-3" /> Enhanced via Cloudflare Workers AI
              </span>
            ) : providerMode === 'byok' ? (
              <span className="pill-ok inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium">
                <Bot className="h-3 w-3" /> BYOK Endpoint Synthesis
              </span>
            ) : (
              <span className="pill-ok inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium">
                <ShieldCheck className="h-3 w-3" /> Deterministic Grounded Brief
              </span>
            )}
            {notice && <span className="text-[var(--text-muted)]">{notice}</span>}
          </div>

          <button
            type="button"
            onClick={() => setShowByok((v) => !v)}
            className="theme-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px]"
          >
            <KeyRound className="h-3 w-3" />
            Optional BYOK Endpoint
            {showByok ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>

        {showByok && (
          <div className="surface-inset mt-3 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Bring Your Own OpenAI-Compatible / NVIDIA NIM Endpoint
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ENDPOINT_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setEndpointUrl(p.url);
                      setModel(p.model);
                    }}
                    className="theme-btn rounded px-2 py-0.5 text-[11px]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="Chat completions URL"
                className="theme-input rounded-lg px-3 py-1.5 font-mono text-xs"
              />
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Model name"
                className="theme-input rounded-lg px-3 py-1.5 font-mono text-xs"
              />
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="API key (never stored)"
                className="theme-input rounded-lg px-3 py-1.5 font-mono text-xs"
              />
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={userPrompt}
                onChange={(e) => setUserPrompt(e.target.value)}
                className="theme-input flex-1 rounded-lg px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => void handleRunEdgeAi(true)}
                disabled={loading || !apiKey.trim()}
                className="theme-btn rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
              >
                Run with BYOK
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="surface-card overflow-hidden rounded-xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            Supplier Escalation Brief Preview
          </span>
          <span className="font-mono text-[var(--text-muted)]">
            {report.scenario_id}_supplier_escalation_brief.md
          </span>
        </div>
        <pre className="max-h-[460px] overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
          {markdown}
        </pre>
      </div>
    </div>
  );
};
