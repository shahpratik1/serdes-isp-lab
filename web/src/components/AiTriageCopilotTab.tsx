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
    <div className="space-y-6">
      {/* Deterministic Root-Cause Synthesis Card */}
      <div className="surface-card rounded-md p-4">
        <div className="border-theme flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="txt-ok h-4 w-4" />
            <h3 className="txt-primary text-sm font-semibold">
              Deterministic Cross-Domain Root-Cause Synthesis
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <SeverityBadge severity={report.severity} />
            <StatusBadge status={report.overall_status} size="md" />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="surface-inset rounded p-3.5 lg:col-span-2">
            <div className="txt-accent text-[11px] font-mono-tabular uppercase tracking-wider font-semibold">
              Primary Fault Domain: {report.primary_domain}
            </div>
            <p className="txt-primary mt-1 text-sm font-semibold">{syn.root_cause_title}</p>
            <p className="txt-secondary mt-1.5 text-xs leading-relaxed">{syn.root_cause_summary}</p>
            <div className="txt-muted mt-3 text-[11px] font-mono-tabular uppercase tracking-wider">
              Causal Chain
            </div>
            <ol className="txt-secondary mt-1.5 space-y-1 text-xs">
              {syn.causal_chain.map((step, idx) => (
                <li key={idx} className="flex gap-1.5">
                  <span className="txt-accent font-mono-tabular">{idx + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="surface-inset rounded p-3.5">
            <div className="txt-muted text-[11px] font-mono-tabular uppercase tracking-wider">
              Escalation Ownership
            </div>
            <div className="txt-warn mt-1 text-xs font-semibold">
              {syn.escalation_owner}
            </div>
            <div className="txt-muted mt-3 text-[11px] font-mono-tabular uppercase tracking-wider">
              Requested Supplier Actions
            </div>
            <ul className="txt-secondary mt-1.5 space-y-1.5 text-xs">
              {syn.requested_supplier_actions.map((act, idx) => (
                <li key={idx} className="flex gap-1.5">
                  <span className="txt-accent font-mono-tabular">{idx + 1}.</span>
                  <span>{act}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Optional BYOK OpenAI-Compatible / NVIDIA NIM Copilot Panel */}
      <div className="surface-card mt-6 rounded-md p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="txt-primary flex items-center gap-2 text-sm font-semibold">
              <Bot className="txt-accent h-4 w-4" />
              BYOK OpenAI-Compatible / NVIDIA NIM Escalation Copilot (Optional)
            </h3>
            <p className="txt-muted text-xs">
              Supply an optional API key (held strictly in browser memory) to tailor the brief via LLM, or leave blank for 100% deterministic offline synthesis.
            </p>
          </div>
          <span
            className={`rounded px-2 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase ${
              mode === 'BYOK_AI' ? 'pill-accent' : 'pill-ok'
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
              className="theme-btn rounded px-2.5 py-1 text-[11px] font-mono-tabular"
            >
              Preset: {preset.label}
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="txt-muted block text-[11px] font-mono-tabular uppercase">
              Chat Completions Endpoint URL
            </label>
            <input
              type="url"
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs font-mono-tabular"
            />
          </div>
          <div>
            <label className="txt-muted block text-[11px] font-mono-tabular uppercase">
              Model ID
            </label>
            <input
              type="text"
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
              className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs font-mono-tabular"
            />
          </div>
          <div>
            <label className="txt-muted flex items-center gap-1 text-[11px] font-mono-tabular uppercase">
              <KeyRound className="txt-warn h-3 w-3" />
              API Key (Optional, Memory-Only)
            </label>
            <input
              type="password"
              placeholder="Leave blank for deterministic brief"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="theme-input mt-1 w-full rounded px-2.5 py-1.5 text-xs font-mono-tabular"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={userPrompt}
            onChange={(e) => setUserPrompt(e.target.value)}
            className="theme-input flex-1 rounded px-3 py-1.5 text-xs"
          />
          <button
            onClick={handleRunCopilot}
            disabled={loading}
            className="theme-btn-primary inline-flex items-center justify-center gap-1.5 rounded px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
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
          <div className="pill-warn mt-2.5 rounded px-3 py-2 text-xs">
            {notice}
          </div>
        )}
      </div>

      {/* Supplier Bug Brief Output + 1-Click Copy / Download */}
      <div className="surface-card mt-6 rounded-md p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="txt-accent h-4 w-4" />
            <h3 className="txt-primary text-sm font-semibold">
              Supplier Escalation Brief (`.md`)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="theme-btn inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium"
            >
              {copied ? (
                <>
                  <Check className="txt-ok h-3.5 w-3.5" />
                  <span className="txt-ok">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="txt-accent h-3.5 w-3.5" />
                  <span>Copy Markdown</span>
                </>
              )}
            </button>
            <button
              onClick={handleDownload}
              className="pill-ok inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              Download .md
            </button>
          </div>
        </div>

        <pre className="surface-code max-h-[480px] overflow-auto whitespace-pre-wrap rounded p-4 font-mono-tabular text-xs leading-relaxed">
          {briefMarkdown}
        </pre>
      </div>
    </div>
  );
};
