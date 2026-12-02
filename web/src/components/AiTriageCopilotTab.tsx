import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Download,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  generateSupplierEscalationMarkdown,
  runEscalationCopilot,
} from '../analyzers/escalationBrief';
import type {
  FullAnalysisReport,
  IspParamsBundle,
  LinuxTraceLog,
  SerdesConfig,
} from '../types/diagnostics';
import { SeverityBadge, StatusBadge } from './StatusBadge';

interface AiTriageCopilotTabProps {
  report: FullAnalysisReport;
  serdes: SerdesConfig;
  trace: LinuxTraceLog;
  isp: IspParamsBundle;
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
    label: 'Local Ollama / vLLM',
    url: 'http://localhost:11434/v1/chat/completions',
    model: 'llama3.1:8b',
  },
];

export const AiTriageCopilotTab: React.FC<AiTriageCopilotTabProps> = ({
  report,
  serdes,
  trace,
  isp,
}) => {
  const [endpointUrl, setEndpointUrl] = useState(ENDPOINT_PRESETS[0].url);
  const [modelName, setModelName] = useState(ENDPOINT_PRESETS[0].model);
  const [apiKey, setApiKey] = useState('');
  const [userPrompt, setUserPrompt] = useState(
    'Synthesize a concise Tier-1 supplier escalation brief isolating physical vs OS vs ISP root cause.'
  );
  const [briefMarkdown, setBriefMarkdown] = useState(() =>
    generateSupplierEscalationMarkdown(report, serdes, trace, isp)
  );
  const [mode, setMode] = useState<'DETERMINISTIC_FALLBACK' | 'BYOK_AI'>('DETERMINISTIC_FALLBACK');
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setBriefMarkdown(generateSupplierEscalationMarkdown(report, serdes, trace, isp));
    setMode('DETERMINISTIC_FALLBACK');
    setNotice(undefined);
  }, [report, serdes, trace, isp]);

  const handleRunCopilot = async () => {
    setLoading(true);
    setNotice(undefined);
    const res = await runEscalationCopilot({
      endpointUrl,
      apiKey,
      model: modelName,
      userPrompt,
      report,
      serdes,
      trace,
      isp,
    });
    setBriefMarkdown(res.markdown);
    setMode(res.mode);
    setNotice(res.notice);
    setLoading(false);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(briefMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = briefMarkdown;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([briefMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `serdeslens-escalation-${report.scenario_id}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const syn = report.triage_synthesis;

  return (
    <div className="space-y-5">
      {/* Deterministic Root-Cause Synthesis Card */}
      <div className="rounded-md border border-slate-800 bg-[#0f172a] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Deterministic Cross-Domain Root-Cause Synthesis
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <SeverityBadge severity={report.severity} />
            <StatusBadge status={report.overall_status} size="md" />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded border border-slate-800 bg-[#090d14] p-3.5 lg:col-span-2">
            <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-sky-400">
              Primary Fault Domain: {report.primary_domain}
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-100">{syn.root_cause_title}</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{syn.root_cause_summary}</p>
            <div className="mt-3 text-[11px] font-mono-tabular uppercase tracking-wider text-slate-400">
              Causal Chain
            </div>
            <ol className="mt-1.5 space-y-1 text-xs text-slate-300">
              {syn.causal_chain.map((step, idx) => (
                <li key={idx} className="flex gap-1.5">
                  <span className="font-mono-tabular text-sky-400">{idx + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="rounded border border-slate-800 bg-[#090d14] p-3.5">
            <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-slate-400">
              Escalation Ownership
            </div>
            <div className="mt-1 text-xs font-semibold text-amber-300">
              {syn.escalation_owner}
            </div>
            <div className="mt-3 text-[11px] font-mono-tabular uppercase tracking-wider text-slate-400">
              Requested Supplier Actions
            </div>
            <ul className="mt-1.5 space-y-1.5 text-xs text-slate-300">
              {syn.requested_supplier_actions.map((act, idx) => (
                <li key={idx} className="flex gap-1.5">
                  <span className="font-mono-tabular text-sky-400">{idx + 1}.</span>
                  <span>{act}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Optional BYOK OpenAI-Compatible / NVIDIA NIM Copilot Panel */}
      <div className="rounded-md border border-slate-800 bg-[#0f172a] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Bot className="h-4 w-4 text-sky-400" />
              BYOK OpenAI-Compatible / NVIDIA NIM Escalation Copilot (Optional)
            </h3>
            <p className="text-xs text-slate-400">
              Supply an optional API key (held strictly in browser memory) to tailor the brief via LLM, or leave blank for 100% deterministic offline synthesis.
            </p>
          </div>
          <span
            className={`rounded border px-2 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase ${
              mode === 'BYOK_AI'
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {mode === 'BYOK_AI' ? 'BYOK AI AUGMENTED' : 'DETERMINISTIC OFFLINE MODE'}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {ENDPOINT_PRESETS.map((preset) => (
            <button
              key={preset.label}
              onClick={() => {
                setEndpointUrl(preset.url);
                setModelName(preset.model);
              }}
              className="rounded border border-slate-700 bg-[#090d14] px-2.5 py-1 text-[11px] font-mono-tabular text-slate-300 hover:border-sky-500/50 hover:text-sky-300"
            >
              Preset: {preset.label}
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="block text-[11px] font-mono-tabular uppercase text-slate-400">
              Chat Completions Endpoint URL
            </label>
            <input
              type="url"
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              className="mt-1 w-full rounded border border-slate-700 bg-[#090d14] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-mono-tabular uppercase text-slate-400">
              Model ID
            </label>
            <input
              type="text"
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
              className="mt-1 w-full rounded border border-slate-700 bg-[#090d14] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="flex items-center gap-1 text-[11px] font-mono-tabular uppercase text-slate-400">
              <KeyRound className="h-3 w-3 text-amber-400" />
              API Key (Optional, Memory-Only)
            </label>
            <input
              type="password"
              placeholder="Leave blank for deterministic brief"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="mt-1 w-full rounded border border-slate-700 bg-[#090d14] px-2.5 py-1.5 text-xs font-mono-tabular text-slate-200 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={userPrompt}
            onChange={(e) => setUserPrompt(e.target.value)}
            className="flex-1 rounded border border-slate-700 bg-[#090d14] px-3 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
          />
          <button
            onClick={handleRunCopilot}
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 rounded border border-sky-500/50 bg-sky-500/20 px-4 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/30 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {loading
              ? 'Synthesizing...'
              : apiKey.trim()
                ? 'Synthesize with BYOK Endpoint'
                : 'Generate Deterministic Brief'}
          </button>
        </div>

        {notice && (
          <div className="mt-2.5 rounded border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-300">
            {notice}
          </div>
        )}
      </div>

      {/* Supplier Bug Brief Output + 1-Click Copy / Download */}
      <div className="rounded-md border border-slate-800 bg-[#0f172a] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Supplier Escalation Brief (`.md`)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#090d14] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-sky-400" />
                  <span>Copy Markdown</span>
                </>
              )}
            </button>
            <button
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              <Download className="h-3.5 w-3.5" />
              Download .md
            </button>
          </div>
        </div>

        <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-[#05080d] p-4 font-mono-tabular text-xs leading-relaxed text-slate-200">
          {briefMarkdown}
        </pre>
      </div>
    </div>
  );
};
