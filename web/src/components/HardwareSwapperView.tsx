import React, { useEffect, useState } from 'react';
import { ArrowRight, Cloud, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { DEFAULT_SWAP_SELECTIONS } from '../../../shared/engine/componentMatrix';
import { simulateSwap } from '../api/workerClient';
import type {
  HardwareCatalogPayload,
  ScenarioCatalogSummary,
  ScenarioId,
  SwapResponsePayload,
} from '../types/diagnostics';
import { StatusBadge } from './StatusBadge';

interface HardwareSwapperViewProps {
  workerUrl: string;
  scenarios: ScenarioCatalogSummary[];
  catalog: HardwareCatalogPayload | null;
  initialScenarioId: ScenarioId;
  onInspectScenario: (id: ScenarioId) => void;
}

export const HardwareSwapperView: React.FC<HardwareSwapperViewProps> = ({
  workerUrl,
  scenarios,
  catalog,
  initialScenarioId,
  onInspectScenario,
}) => {
  const [scenarioId, setScenarioId] = useState<ScenarioId>(initialScenarioId);
  const [imagerId, setImagerId] = useState('IMX728');
  const [serdesPairId, setSerdesPairId] = useState<string>(DEFAULT_SWAP_SELECTIONS.serdesPairId);
  const [socId, setSocId] = useState<string>(DEFAULT_SWAP_SELECTIONS.socId);
  const [ispProfileId, setIspProfileId] = useState('scenario_default');

  const [result, setResult] = useState<SwapResponsePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setScenarioId(initialScenarioId);
  }, [initialScenarioId]);

  useEffect(() => {
    if (!workerUrl || !catalog) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    simulateSwap(workerUrl, {
      scenarioId,
      imagerId,
      serdesPairId,
      socId,
      ispProfileId: ispProfileId === 'scenario_default' ? undefined : ispProfileId,
    })
      .then((res) => {
        if (!cancelled) setResult(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Swap simulation failed');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workerUrl, catalog, scenarioId, imagerId, serdesPairId, socId, ispProfileId]);

  if (!catalog) {
    return (
      <div className="surface-card rounded-2xl p-6 text-xs text-[var(--text-muted)]">
        Loading hardware catalog from Cloudflare Worker...
      </div>
    );
  }

  const imagers = Object.values(catalog.imagers);
  const pairs = Object.values(catalog.serdesPairs);
  const socs = Object.values(catalog.socReceivers);
  const ispProfiles = Object.values(catalog.ispProfiles);

  return (
    <div className="space-y-6">
      <section className="surface-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="pill-accent flex h-9 w-9 items-center justify-center rounded-xl">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Same-Scenario Hardware Swapper
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Keep the exact fault trace and test how swapping imager, SerDes pair, SoC, or ISP tuning changes the outcome on Cloudflare Workers.
              </p>
            </div>
          </div>

          {result && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-3 py-1 font-mono text-[11px] text-sky-500">
              <Cloud className="h-3.5 w-3.5" /> {result.edgeColo} · {result.serverTimingMs} ms
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              Base Fault Scenario
            </label>
            <select
              value={scenarioId}
              onChange={(e) => setScenarioId(e.target.value as ScenarioId)}
              className="theme-input w-full rounded-xl px-3 py-2 text-xs"
            >
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortTitle} ({s.expectedStatus})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              Image Sensor
            </label>
            <select
              value={imagerId}
              onChange={(e) => setImagerId(e.target.value)}
              className="theme-input w-full rounded-xl px-3 py-2 text-xs"
            >
              {imagers.map((img) => (
                <option key={img.id} value={img.id}>
                  {img.part} ({img.width}x{img.height}@{img.fps})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              SerDes TX/RX Pair
            </label>
            <select
              value={serdesPairId}
              onChange={(e) => setSerdesPairId(e.target.value)}
              className="theme-input w-full rounded-xl px-3 py-2 text-xs"
            >
              {pairs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              SoC Receiver
            </label>
            <select
              value={socId}
              onChange={(e) => setSocId(e.target.value)}
              className="theme-input w-full rounded-xl px-3 py-2 text-xs"
            >
              {socs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.part}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              ISP Profile
            </label>
            <select
              value={ispProfileId}
              onChange={(e) => setIspProfileId(e.target.value)}
              className="theme-input w-full rounded-xl px-3 py-2 text-xs"
            >
              <option value="scenario_default">Keep Scenario ISP Tuning</option>
              {ispProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-500">
          {error}
        </div>
      )}

      {loading && !result && (
        <div className="surface-card flex items-center gap-2 rounded-2xl p-6 text-xs text-[var(--text-muted)]">
          <RefreshCw className="h-4 w-4 animate-spin text-sky-500" />
          Computing Imager × SerDes matrix on Cloudflare Worker...
        </div>
      )}

      {result && (
        <>
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="surface-card rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Original Bench Baseline
                </span>
                <StatusBadge status={result.baselineReport.overall_status} size="md" />
              </div>
              <h3 className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                {result.baselineReport.triage_synthesis.root_cause_title}
              </h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {result.baselineReport.triage_synthesis.root_cause_summary}
              </p>
              <div className="mt-3 flex flex-wrap gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                <span>Utilization: {result.baselineReport.serdes_report.metrics.bandwidth_utilization_pct.toFixed(1)}%</span>
                <span>·</span>
                <span>Drops: {result.baselineReport.trace_report.metrics.dropped_frames}</span>
              </div>
            </div>

            <div className="surface-card rounded-2xl border-sky-500/35 p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-sky-500">
                  Swapped Hardware Result
                </span>
                <div className="flex items-center gap-2">
                  {loading && <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-500" />}
                  <StatusBadge status={result.swappedReport.overall_status} size="md" />
                </div>
              </div>
              <h3 className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                {result.swappedPlainEnglish.headline}
              </h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {result.swappedPlainEnglish.whatHappened}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Utilization: {result.swappedReport.serdes_report.metrics.bandwidth_utilization_pct.toFixed(1)}% · Where:{' '}
                  {result.swappedPlainEnglish.whereItFailed}
                </span>
                <button
                  type="button"
                  onClick={() => onInspectScenario(scenarioId)}
                  className="theme-btn inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px]"
                >
                  Open in Live Check <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          </section>

          {/* 4x4 Variant Compatibility Matrix */}
          <section className="surface-card overflow-hidden rounded-2xl">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Imager × SerDes Combination Matrix (Click any cell to apply)
              </h3>
            </div>
            <div className="overflow-x-auto p-4">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                    <th className="py-2 pr-3 font-semibold">Imager</th>
                    {result.variantMatrix.serdes_pairs.map((pair) => (
                      <th key={pair.id} className="px-2 py-2 font-semibold">
                        {pair.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {result.variantMatrix.imagers.map((img) => (
                    <tr key={img.id}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                        <div>{img.part}</div>
                        <div className="font-mono text-[10px] text-[var(--text-muted)]">
                          {img.width}x{img.height}@{img.fps}
                        </div>
                      </td>
                      {result.variantMatrix.serdes_pairs.map((pair) => {
                        const cell = result.variantMatrix.cells.find(
                          (c) => c.imager_id === img.id && c.serdes_pair_id === pair.id
                        );
                        if (!cell) return <td key={pair.id} className="px-2 py-2">-</td>;
                        const activeCell = imagerId === img.id && serdesPairId === pair.id;
                        return (
                          <td key={pair.id} className="px-2 py-2">
                            <button
                              type="button"
                              onClick={() => {
                                setImagerId(img.id);
                                setSerdesPairId(pair.id);
                              }}
                              className={`w-full rounded-xl border p-2.5 text-left transition ${
                                activeCell
                                  ? 'border-sky-500 bg-sky-500/12 ring-1 ring-sky-500/50'
                                  : 'surface-inset hover:border-[var(--border-strong)]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <StatusBadge status={cell.overall_status} size="sm" />
                                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                  {cell.bandwidth_utilization_pct.toFixed(0)}%
                                </span>
                              </div>
                              <div className="mt-1 truncate font-mono text-[10px] text-[var(--text-secondary)]">
                                {cell.finding_rules.length > 0
                                  ? cell.finding_rules[0]
                                  : 'Clean headroom'}
                              </div>
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
