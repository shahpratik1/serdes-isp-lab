import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, RotateCcw, Upload, X } from 'lucide-react';
import type { IspParamsBundle, LinuxTraceLog, SerdesConfig } from '../types/diagnostics';

interface JsonCustomizerDrawerProps {
  open: boolean;
  onClose: () => void;
  scenarioLabel: string;
  isCustomized: boolean;
  serdes: SerdesConfig;
  trace: LinuxTraceLog;
  isp: IspParamsBundle;
  onApply: (next: {
    serdes: SerdesConfig;
    trace: LinuxTraceLog;
    isp: IspParamsBundle;
  }) => void;
  onReset: () => void;
}

type JsonTab = 'serdes' | 'trace' | 'isp';

function parseJsonObject<T>(raw: string, label: string): { ok: true; data: T } | { ok: false; error: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, error: `${label} JSON root must be an object.` };
    }
    return { ok: true, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      error: `${label} JSON syntax error: ${err instanceof Error ? err.message : 'parse error'}`,
    };
  }
}

export const JsonCustomizerDrawer: React.FC<JsonCustomizerDrawerProps> = ({
  open,
  onClose,
  scenarioLabel,
  isCustomized,
  serdes,
  trace,
  isp,
  onApply,
  onReset,
}) => {
  const [activeTab, setActiveTab] = useState<JsonTab>('serdes');
  const [serdesText, setSerdesText] = useState('');
  const [traceText, setTraceText] = useState('');
  const [ispText, setIspText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSerdesText(JSON.stringify(serdes, null, 2));
      setTraceText(JSON.stringify(trace, null, 2));
      setIspText(JSON.stringify(isp, null, 2));
      setErrorMsg(null);
    }
  }, [open, serdes, trace, isp]);

  if (!open) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      if (activeTab === 'serdes') setSerdesText(content);
      if (activeTab === 'trace') setTraceText(content);
      if (activeTab === 'isp') setIspText(content);
      setErrorMsg(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleApply = () => {
    const sRes = parseJsonObject<SerdesConfig>(serdesText, 'SerDes');
    if (!sRes.ok) {
      setActiveTab('serdes');
      setErrorMsg(sRes.error);
      return;
    }
    const tRes = parseJsonObject<LinuxTraceLog>(traceText, 'Linux Trace');
    if (!tRes.ok) {
      setActiveTab('trace');
      setErrorMsg(tRes.error);
      return;
    }
    const iRes = parseJsonObject<IspParamsBundle>(ispText, 'ISP Params');
    if (!iRes.ok) {
      setActiveTab('isp');
      setErrorMsg(iRes.error);
      return;
    }
    setErrorMsg(null);
    onApply({
      serdes: sRes.data,
      trace: tRes.data,
      isp: iRes.data,
    });
    onClose();
  };

  const activeValue =
    activeTab === 'serdes' ? serdesText : activeTab === 'trace' ? traceText : ispText;

  const setActiveValue = (next: string) => {
    if (activeTab === 'serdes') setSerdesText(next);
    if (activeTab === 'trace') setTraceText(next);
    if (activeTab === 'isp') setIspText(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Custom Telemetry Payload Editor"
    >
      <div className="surface-card flex h-full w-full max-w-2xl flex-col border-l shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Upload or Edit Camera Telemetry JSON
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Base: {scenarioLabel}{' '}
              {isCustomized && <span className="text-sky-500">(Custom Override Active)</span>}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="theme-btn rounded-lg p-1.5"
            aria-label="Close JSON drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-2.5">
          <div className="flex gap-1.5">
            {(
              [
                { id: 'serdes', label: 'serdes_config.json' },
                { id: 'trace', label: 'linux_trace.json' },
                { id: 'isp', label: 'isp_params.json' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                  activeTab === tab.id
                    ? 'bg-sky-600 text-white'
                    : 'theme-btn'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className="theme-btn inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs">
            <Upload className="h-3.5 w-3.5" />
            Upload JSON
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex-1 p-5">
          <textarea
            value={activeValue}
            onChange={(e) => setActiveValue(e.target.value)}
            spellCheck={false}
            className="h-full w-full resize-none rounded-xl border border-slate-700 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              onReset();
              onClose();
            }}
            className="theme-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Scenario Baseline
          </button>

          <button
            type="button"
            onClick={handleApply}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-700"
          >
            <Check className="h-3.5 w-3.5" />
            Validate & Run on Cloudflare Worker
          </button>
        </div>
      </div>
    </div>
  );
};
