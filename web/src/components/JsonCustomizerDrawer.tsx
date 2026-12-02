import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, FileUp, RotateCcw, X } from 'lucide-react';
import {
  parseAndValidateIsp,
  parseAndValidateSerdes,
  parseAndValidateTrace,
} from '../analyzers/jsonValidation';
import type { IspParamsBundle, LinuxTraceLog, SerdesConfig } from '../types/diagnostics';

type EditorTab = 'serdes' | 'trace' | 'isp';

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
  const [activeTab, setActiveTab] = useState<EditorTab>('serdes');
  const [serdesText, setSerdesText] = useState('');
  const [traceText, setTraceText] = useState('');
  const [ispText, setIspText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedFlash, setAppliedFlash] = useState(false);

  useEffect(() => {
    if (open) {
      setSerdesText(JSON.stringify(serdes, null, 2));
      setTraceText(JSON.stringify(trace, null, 2));
      setIspText(JSON.stringify(isp, null, 2));
      setErrorMsg(null);
      setAppliedFlash(false);
    }
  }, [open, serdes, trace, isp]);

  if (!open) return null;

  const currentText =
    activeTab === 'serdes' ? serdesText : activeTab === 'trace' ? traceText : ispText;

  const setCurrentText = (val: string) => {
    setErrorMsg(null);
    setAppliedFlash(false);
    if (activeTab === 'serdes') setSerdesText(val);
    else if (activeTab === 'trace') setTraceText(val);
    else setIspText(val);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCurrentText(text);
    e.target.value = '';
  };

  const handleApply = () => {
    const sRes = parseAndValidateSerdes(serdesText);
    if (!sRes.ok || !sRes.data) {
      setActiveTab('serdes');
      setErrorMsg(`serdes_config.json: ${sRes.error}`);
      return;
    }
    const tRes = parseAndValidateTrace(traceText);
    if (!tRes.ok || !tRes.data) {
      setActiveTab('trace');
      setErrorMsg(`linux_trace.json: ${tRes.error}`);
      return;
    }
    const iRes = parseAndValidateIsp(ispText);
    if (!iRes.ok || !iRes.data) {
      setActiveTab('isp');
      setErrorMsg(`isp_params.json: ${iRes.error}`);
      return;
    }

    onApply({
      serdes: sRes.data,
      trace: tRes.data,
      isp: iRes.data,
    });
    setErrorMsg(null);
    setAppliedFlash(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-3xl flex-col border-l border-slate-800 bg-[#090d14] shadow-2xl">
        {/* Drawer header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0f172a] px-5 py-3.5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-100">
                Telemetry JSON Inspector & Live Override
              </h2>
              {isCustomized && (
                <span className="rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase text-sky-300">
                  CUSTOM ACTIVE
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Active base: <span className="font-mono-tabular text-slate-300">{scenarioLabel}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:border-slate-600 hover:text-slate-100"
            aria-label="Close JSON editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-tabs + upload */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0d1422] px-5 py-2.5">
          <div className="flex items-center gap-1.5">
            {(
              [
                ['serdes', 'serdes_config.json'],
                ['trace', 'linux_trace.json'],
                ['isp', 'isp_params.json'],
              ] as const
            ).map(([key, filename]) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={`rounded px-3 py-1.5 text-xs font-mono-tabular transition ${
                  activeTab === key
                    ? 'border border-sky-500/50 bg-sky-500/15 text-sky-300'
                    : 'border border-transparent text-slate-400 hover:border-slate-800 hover:text-slate-200'
                }`}
              >
                {filename}
              </button>
            ))}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-700 bg-[#0f172a] px-2.5 py-1.5 text-xs text-slate-200 hover:border-slate-600">
            <FileUp className="h-3.5 w-3.5 text-sky-400" />
            <span>Upload .json</span>
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleFileUpload}
            />
          </label>
        </div>

        {/* Validation banner */}
        {errorMsg && (
          <div className="mx-5 mt-3 flex items-start gap-2 rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span className="font-mono-tabular">{errorMsg}</span>
          </div>
        )}
        {appliedFlash && !errorMsg && (
          <div className="mx-5 mt-3 flex items-center gap-2 rounded border border-emerald-500/40 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-300">
            <Check className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>Validated and applied custom JSON across all 4 diagnostic tabs.</span>
          </div>
        )}

        {/* Code editor textarea */}
        <div className="flex-1 overflow-hidden p-5">
          <textarea
            value={currentText}
            onChange={(e) => setCurrentText(e.target.value)}
            spellCheck={false}
            className="h-full w-full resize-none rounded-md border border-slate-800 bg-[#05080d] p-3.5 font-mono-tabular text-xs leading-relaxed text-slate-200 focus:border-sky-500/60 focus:outline-none"
          />
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-[#0f172a] px-5 py-3">
          <button
            onClick={() => {
              onReset();
              setErrorMsg(null);
              setAppliedFlash(false);
            }}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Scenario Defaults
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Close
            </button>
            <button
              onClick={handleApply}
              className="rounded border border-sky-500/50 bg-sky-500/20 px-4 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/30"
            >
              Validate &amp; Apply JSON
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
