import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cloud, RefreshCw, Terminal, X, XCircle } from 'lucide-react';
import type { WorkerHealthResponse } from '../types/diagnostics';
import { getConfiguredEnvWorkerUrl, isLocalBrowserHost } from '../api/workerClient';

interface WorkerSettingsModalProps {
  open: boolean;
  onClose: () => void;
  workerUrl: string;
  health: WorkerHealthResponse | null;
  error: string | null;
  onSaveUrl: (url: string) => Promise<void>;
}

export const WorkerSettingsModal: React.FC<WorkerSettingsModalProps> = ({
  open,
  onClose,
  workerUrl,
  health,
  error,
  onSaveUrl,
}) => {
  const [draftUrl, setDraftUrl] = useState(workerUrl);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (open) {
      setDraftUrl(workerUrl);
    }
  }, [open, workerUrl]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    try {
      await onSaveUrl(draftUrl);
    } finally {
      setTesting(false);
    }
  };

  const handleUseLocalhost = async () => {
    const localUrl = 'http://127.0.0.1:8787';
    setDraftUrl(localUrl);
    setTesting(true);
    try {
      await onSaveUrl(localUrl);
    } finally {
      setTesting(false);
    }
  };

  const isConnected = Boolean(health?.ok);
  const envWorkerUrl = getConfiguredEnvWorkerUrl();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Cloudflare Worker Connection Settings"
    >
      <div className="surface-card w-full max-w-lg rounded-2xl p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="pill-accent flex h-9 w-9 items-center justify-center rounded-xl">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Cloudflare Worker Edge Backend
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Diagnostics, live SSE streaming, scenarios, and hardware swaps execute here.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="theme-btn rounded-lg p-1.5"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Worker API URL
            </label>
            <input
              type="url"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder="https://serdes-isp-api.<your-subdomain>.workers.dev"
              className="theme-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
              required
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={testing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`} />
              {testing ? 'Connecting...' : 'Test & Connect'}
            </button>

            {isLocalBrowserHost() && (
              <button
                type="button"
                onClick={handleUseLocalhost}
                disabled={testing}
                className="theme-btn rounded-xl px-3 py-2 text-xs font-medium"
              >
                Use Local Dev (127.0.0.1:8787)
              </button>
            )}

            {envWorkerUrl && (
              <button
                type="button"
                onClick={async () => {
                  setDraftUrl(envWorkerUrl);
                  setTesting(true);
                  try {
                    await onSaveUrl(envWorkerUrl);
                  } finally {
                    setTesting(false);
                  }
                }}
                disabled={testing}
                className="theme-btn rounded-xl px-3 py-2 text-xs font-medium"
              >
                Use Configured Edge URL
              </button>
            )}

            {draftUrl && (
              <button
                type="button"
                onClick={async () => {
                  setDraftUrl('');
                  setTesting(true);
                  try {
                    await onSaveUrl('');
                    onClose();
                  } finally {
                    setTesting(false);
                  }
                }}
                disabled={testing}
                className="theme-btn rounded-xl px-3 py-2 text-xs font-medium"
              >
                Offline Mode (Clear URL)
              </button>
            )}
          </div>
        </form>

        <div className="surface-inset mt-5 rounded-xl p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--text-secondary)]">Edge Status</span>
            {isConnected ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-500">
                <CheckCircle2 className="h-3.5 w-3.5" /> Connected ({health?.edgeColo})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-semibold text-rose-500">
                <XCircle className="h-3.5 w-3.5" /> Not Connected
              </span>
            )}
          </div>

          {health && (
            <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-[var(--text-muted)]">
              <div>
                Service: <span className="font-mono text-[var(--text-primary)]">{health.service}</span>
              </div>
              <div>
                Scenarios: <span className="font-mono text-[var(--text-primary)]">{health.scenarioCount}</span>
              </div>
              <div>
                Workers AI:{' '}
                <span className="font-mono text-[var(--text-primary)]">
                  {health.aiBindingConfigured ? 'Bound' : 'Off'}
                </span>
              </div>
            </div>
          )}

          {error && (
            <p className="mt-2 rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-500">
              {error}
            </p>
          )}
        </div>

        <div className="surface-inset mt-4 rounded-xl p-3.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
            <Terminal className="h-3.5 w-3.5 text-sky-500" />
            Quick Worker Setup (Local or Cloudflare Edge)
          </div>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 p-2.5 font-mono text-[11px] leading-relaxed text-slate-200">
{`# Run locally on port 8787
cd worker && npm install && npm run dev

# Build & deploy to your Cloudflare account
npx cf auth login
npm run build && npm run deploy`}
          </pre>
        </div>
      </div>
    </div>
  );
};
