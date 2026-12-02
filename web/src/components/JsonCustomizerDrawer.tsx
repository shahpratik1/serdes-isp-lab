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
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-sm">
      <div className="surface-card flex h-full w-full max-w-3xl flex-col shadow-2xl">
        {/* Drawer header */}
        <div className="surface-inset border-theme flex items-center justify-between border-b px-5 py-3.5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="txt-primary text-sm font-semibold">
                Telemetry JSON Inspector & Live Override
              </h2>
              {isCustomized && (
                <span className="pill-accent rounded px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase">
                  CUSTOM ACTIVE
                </span>
              )}
            </div>
            <p className="txt-muted mt-0.5 text-xs">
              Active base: <span className="txt-secondary font-mono-tabular">{scenarioLabel}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="theme-btn rounded p-1.5"
            aria-label="Close JSON editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-tabs + upload */}
        <div className="surface-card border-theme flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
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
                    ? 'pill-accent font-semibold'
                    : 'txt-muted hover:txt-primary border border-transparent'
                }`}
              >
                {filename}
              </button>
            ))}
          </div>

          <label className="theme-btn inline-flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1.5 text-xs">
            <FileUp className="txt-accent h-3.5 w-3.5" />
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
          <div className="pill-crit mx-5 mt-3 flex items-start gap-2 rounded px-3 py-2 text-xs">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="font-mono-tabular">{errorMsg}</span>
          </div>
        )}
        {appliedFlash && !errorMsg && (
          <div className="pill-ok mx-5 mt-3 flex items-center gap-2 rounded px-3 py-2 text-xs">
            <Check className="h-4 w-4 shrink-0" />
            <span>Validated and applied custom JSON across all workstation tabs.</span>
          </div>
        )}

        {/* Code editor textarea */}
        <div className="flex-1 overflow-hidden p-5">
          <textarea
            value={currentText}
            onChange={(e) => setCurrentText(e.target.value)}
            spellCheck={false}
            className="surface-code h-full w-full resize-none rounded-md p-3.5 font-mono-tabular text-xs leading-relaxed focus:border-sky-500/60 focus:outline-none"
          />
        </div>

        {/* Footer actions */}
        <div className="surface-inset border-theme flex items-center justify-between border-t px-5 py-3">
          <button
            onClick={() => {
              onReset();
              setErrorMsg(null);
              setAppliedFlash(false);
            }}
            className="theme-btn inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Scenario Defaults
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="theme-btn rounded px-3 py-1.5 text-xs"
            >
              Close
            </button>
            <button
              onClick={handleApply}
              className="theme-btn-primary rounded px-4 py-1.5 text-xs font-semibold"
            >
              Validate &amp; Apply JSON
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
