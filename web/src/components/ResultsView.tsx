import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileCode2,
  Activity,
} from 'lucide-react';
import type { TwinResult } from '../api/twinClient';
import {
  exportTwinBundle,
  exportTwinMarkdownBrief,
  exportTwinPerfettoTrace,
  applyAllTwinRecommendations,
  applyTwinRecommendation,
  twinLatencyBudget,
  twinPerfettoEvents,
  twinRecommendations,
} from '../api/twinClient';
import type { TwinConfig } from '../api/twinClient';
import { MetricTile, StatusBadge } from './StatusBadge';

const SIMULATED_BANNER =
  'SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. No measurements come from real hardware or any employer.';

interface ResultsViewProps {
  result: TwinResult | null;
  onResultChange: (result: TwinResult) => void;
}

export const ResultsView: React.FC<ResultsViewProps> = ({ result, onResultChange }) => {
  const [appliedRecs, setAppliedRecs] = useState<Set<string>>(new Set());
  const [appliedChanges, setAppliedChanges] = useState<
    Array<{ key: keyof TwinConfig; before: string; after: string }>
  >([]);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const expectedResult = useRef<TwinResult | null>(null);
  const recommendations = result ? twinRecommendations(result) : [];
  const budget = result ? twinLatencyBudget(result) : [];
  const events = result ? twinPerfettoEvents(result) : [];

  const publishAppliedResult = useCallback((next: TwinResult, appliedIds: string[]) => {
    if (!result) return;
    const changedKeys = (Object.keys(result.config) as Array<keyof TwinConfig>)
      .filter((key) => result.config[key] !== next.config[key]);
    setAppliedChanges(changedKeys.map((key) => ({
      key,
      before: String(result.config[key]),
      after: String(next.config[key]),
    })));
    expectedResult.current = next;
    setAppliedRecs((prev) => new Set([...prev, ...appliedIds]));
    setApplyError(null);
    onResultChange(next);
  }, [result, onResultChange]);

  useEffect(() => {
    if (result && result === expectedResult.current) {
      expectedResult.current = null;
      return;
    }
    expectedResult.current = null;
    setAppliedRecs(new Set());
    setAppliedChanges([]);
    setApplyError(null);
  }, [result]);

  const handleApplyRecommendation = useCallback((recId: string) => {
    if (!result) return;
    try {
      const next = applyTwinRecommendation(result, recId);
      publishAppliedResult(next, [recId]);
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Unable to apply recommendation');
    }
  }, [result, publishAppliedResult]);

  const handleApplyAllRecommendations = useCallback(() => {
    if (!result || result.recommendations.length === 0) return;
    try {
      const next = applyAllTwinRecommendations(result);
      publishAppliedResult(next, result.recommendations.map((recommendation) => recommendation.id));
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Unable to apply recommendations');
    }
  }, [result, publishAppliedResult]);

  if (!result) {
    return (
      <div className="surface-card rounded-xl p-8 text-center">
        <Activity className="mx-auto h-12 w-12 text-muted" />
        <h3 className="mt-4 text-sm font-semibold text-primary">No simulation data</h3>
        <p className="mt-1 text-xs text-muted">
          Run a simulation in Pipeline or Simulate view to see results.
        </p>
      </div>
    );
  }

  const dropped = result.frames.filter((f) => f.dropped).length;

  const handleCopyTrace = () => {
    navigator.clipboard.writeText(exportTwinPerfettoTrace(result));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleExport = (kind: 'bundle' | 'brief' | 'perfetto') => {
    let text: string;
    let fileName: string;
    let mime: string;
    if (kind === 'bundle') {
      text = exportTwinBundle(result);
      fileName = `${result.config.scenarioId}_bundle.json`;
      mime = 'application/json';
    } else if (kind === 'brief') {
      text = exportTwinMarkdownBrief(result);
      fileName = `${result.config.scenarioId}_escalation_brief.md`;
      mime = 'text/markdown';
    } else {
      text = exportTwinPerfettoTrace(result);
      fileName = `${result.config.scenarioId}_perfetto_trace.json`;
      mime = 'application/json';
    }
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-700">
        {SIMULATED_BANNER}
      </div>

      {/* Header */}
      <section className="surface-card rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold text-primary">Results — {result.config.scenarioId}</h2>
            <p className="text-[10px] text-muted">
              All values are simulation output from the SerDesLens Twin virtual camera ECU.
            </p>
          </div>
          <StatusBadge status={result.overallStatus} size="md" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <MetricTile label="Status" value={result.overallStatus} status={result.overallStatus} />
          <MetricTile label="DTCs" value={result.dtc.length.toString()} />
          <MetricTile label="Dropped" value={dropped.toString()} subvalue={`${result.frames.length} frames`} />
          <MetricTile label="Link Margin" value={`${result.linkHealth.linkMarginDb} dB`} />
          <MetricTile label="BW Util" value={`${result.linkHealth.bandwidthUtilizationPct}%`} />
          <MetricTile label="ISP Latency" value={`${result.isp.ispLatencyMs} ms`} />
        </div>
      </section>

      {appliedChanges.length > 0 && (
        <section className="surface-card rounded-xl border border-green-500/30 bg-green-50/50 p-4">
          <h3 className="text-sm font-semibold text-green-800">Applied simulated changes</h3>
          <p className="mt-1 text-[11px] text-green-700">
            Twin reran with the revised configuration. Any cleared fault injection is a simulated
            diagnostic action, not a physical repair.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {appliedChanges.map(({ key, before, after }) => (
              <span key={key} className="rounded border border-green-300 bg-white px-2 py-1 text-[11px] font-mono text-green-800">
                {key}: {before} → {after}
              </span>
            ))}
            <span className="rounded border border-green-300 bg-white px-2 py-1 text-[11px] font-mono font-semibold text-green-800">
              Current result: {result.overallStatus}
            </span>
          </div>
        </section>
      )}

      {applyError && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-50 p-3 text-xs text-rose-700">
          {applyError}
        </div>
      )}

      {/* DTC Codes */}
      <section className="surface-card rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-primary">Diagnostic Trouble Codes</h3>
        </div>
        {result.dtc.length === 0 ? (
          <div className="pill-ok flex items-center gap-2 px-3 py-2 text-xs">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>No DTCs — all checks passed.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {result.dtc.map((code) => (
              <div key={code} className="flex items-center justify-between px-3 py-2 rounded border border-rose-500/30 bg-rose-50 text-xs font-mono">
                <span className="text-rose-600 font-semibold">{code}</span>
                <span className="text-muted">Triggered</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Link Health + ISP Metrics side by side */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="surface-card rounded-xl p-5">
          <h3 className="text-sm font-semibold text-primary mb-4">Link Health</h3>
          <div className="space-y-2 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-muted">Protocol</span>
              <span className="text-primary">{result.linkHealth.protocol}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Temperature</span>
              <span className={`text-${result.linkHealth.temperatureC >= 95 ? 'crit' : 'ok'}`}>
                {result.linkHealth.temperatureC}°C
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Required Bandwidth</span>
              <span className="text-primary">{result.linkHealth.requiredBandwidthMbps} Mbps</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Utilization</span>
              <span className={`text-${result.linkHealth.bandwidthUtilizationPct > 90 ? 'crit' : 'ok'}`}>
                {result.linkHealth.bandwidthUtilizationPct}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Link Margin</span>
              <span className={`text-${result.linkHealth.linkMarginDb < 5 ? 'crit' : 'ok'}`}>
                {result.linkHealth.linkMarginDb} dB
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">AEQ Locked</span>
              <span className={`text-${result.linkHealth.aeqLocked ? 'ok' : 'crit'}`}>
                {result.linkHealth.aeqLocked ? 'LOCKED' : 'UNLOCKED'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">AEQ Oscillation</span>
              <span className={`text-${result.linkHealth.aeqOscillation ? 'crit' : 'ok'}`}>
                {result.linkHealth.aeqOscillation ? 'YES' : 'NO'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">AEQ Retrains</span>
              <span className="text-primary">{result.linkHealth.aeqRetrainCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">CRC Errors</span>
              <span className={`text-${result.linkHealth.crcErrors > 0 ? 'crit' : 'ok'}`}>
                {result.linkHealth.crcErrors}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">ECC Errors</span>
              <span className={`text-${result.linkHealth.eccErrors > 0 ? 'crit' : 'ok'}`}>
                {result.linkHealth.eccErrors}
              </span>
            </div>
          </div>
        </div>

        <div className="surface-card rounded-xl p-5">
          <h3 className="text-sm font-semibold text-primary mb-4">ISP / IQ Metrics</h3>
          <div className="space-y-2 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-muted">Highlight Clipping</span>
              <span className={`text-${result.isp.highlightClippingPct > 2.5 ? 'crit' : 'ok'}`}>
                {result.isp.highlightClippingPct}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Shadow Noise Floor</span>
              <span className="text-primary">{result.isp.shadowNoiseFloorDb} dB</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">AWB Delta-E</span>
              <span className={`text-${result.isp.awbDeltaE > 4.0 ? 'crit' : 'ok'}`}>
                {result.isp.awbDeltaE}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Edge MTF50</span>
              <span className="text-primary">{result.isp.edgeMt50} cy/px</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Payload Bytes/Frame</span>
              <span className="text-primary">{result.isp.payloadBytesPerFrame}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">ISP Latency</span>
              <span className="text-primary">{result.isp.ispLatencyMs} ms</span>
            </div>
          </div>
        </div>
      </section>

      {/* Latency Budget */}
      <section className="surface-card rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-primary">Latency Budget</h3>
        </div>
        <div className="space-y-2">
          {budget.map((b) => (
            <div key={b.stage} className="flex items-center justify-between px-3 py-2 rounded border border-border-muted text-xs font-mono">
              <span className="text-muted">{b.stage}</span>
              <div className="flex items-center gap-3">
                <span className="text-secondary">{b.measuredMs} ms</span>
                <span className="text-faint">/ {b.budgetMs} ms</span>
                <span className="text-faint">headroom {b.headroomMs} ms</span>
                <StatusBadge status={b.status} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recommendations with parameter highlighting */}
      <section className="surface-card rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-primary">Recommendations</h3>
          {recommendations.length > 0 && (
            <button
              type="button"
              onClick={handleApplyAllRecommendations}
              className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
            >
              Apply all &amp; rerun
            </button>
          )}
        </div>
        {recommendations.length === 0 ? (
          <div className="pill-ok flex items-center gap-2 px-3 py-2 text-xs">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>No recommendations — all checks passed.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {recommendations.map((rec) => {
              const applied = appliedRecs.has(rec.id);
              return (
                <div
                  key={rec.id}
                  className={`flex items-center justify-between px-3 py-2 rounded border text-xs font-mono transition-all ${
                    applied
                      ? 'border-green-500 bg-green-50/50 shadow-sm'
                      : rec.severity === 'CRITICAL'
                        ? 'border-rose-500/30 bg-rose-50'
                        : rec.severity === 'WARNING'
                          ? 'border-amber-500/30 bg-amber-50'
                          : 'border-blue-500/30 bg-blue-50'
                  }`}
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-1 mb-0.5">
                      <span className="font-semibold">{rec.title}</span>
                      <span className={`text-[10px] uppercase ${
                        applied ? 'text-green-600' : rec.severity === 'CRITICAL' ? 'text-rose-600' : 'text-amber-600'
                      }`}>
                        {applied ? 'APPLIED' : rec.severity}
                      </span>
                    </div>
                    <div className="text-[10px] text-secondary">{rec.message}</div>
                    <div className="text-[10px] text-muted">
                      Rule: {rec.rule} · Stage: {rec.stage}
                    </div>
                    <div className="text-[10px] text-muted mt-0.5">
                      Action: {rec.action}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleApplyRecommendation(rec.id)}
                    disabled={applied}
                    className={`px-3 py-1 rounded text-[10px] font-medium transition-all ${
                      applied
                        ? 'bg-green-100 text-green-700 border border-green-200'
                        : 'bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100'
                    }`}
                  >
                    {applied ? 'Applied ✓' : 'Apply'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Perfetto Trace */}
      <section className="surface-card rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-primary">Perfetto Trace</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyTrace}
              className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              {copied ? 'Copied!' : 'Copy Trace JSON'}
            </button>
          </div>
        </div>
        <div className="surface-code rounded-xl p-4 overflow-x-auto max-h-96 overflow-y-auto">
          <pre className="text-[10px] font-mono text-secondary">
            {JSON.stringify(events.slice(0, 10), null, 2)}
          </pre>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="text-[10px] text-muted font-mono">
            {events.length} trace events · simulated
          </span>
        </div>
      </section>

      {/* Export */}
      <section className="surface-card rounded-xl p-5">
        <h3 className="text-sm font-semibold text-primary mb-4">Export</h3>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => handleExport('bundle')}
            className="flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
          >
            <FileCode2 className="h-3.5 w-3.5 mr-1.5" /> Bundle JSON
          </button>
          <button
            type="button"
            onClick={() => handleExport('brief')}
            className="flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
          >
            <FileCode2 className="h-3.5 w-3.5 mr-1.5" /> Markdown Brief
          </button>
          <button
            type="button"
            onClick={() => handleExport('perfetto')}
            className="flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-medium text-muted transition hover:bg-surface-alt"
          >
            <FileCode2 className="h-3.5 w-3.5 mr-1.5" /> Perfetto Trace
          </button>
        </div>
      </section>
    </div>
  );
};