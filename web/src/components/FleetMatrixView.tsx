import React, { useEffect, useState } from 'react';
import { ArrowRight, Cloud, RefreshCw } from 'lucide-react';
import { fetchMatrix } from '../api/workerClient';
import type { MatrixApiResponsePayload, PipelineStage, ScenarioId } from '../types/diagnostics';
import { StatusBadge } from './StatusBadge';

interface FleetMatrixViewProps {
  workerUrl: string;
  onInspectScenario: (id: ScenarioId) => void;
}

const STAGES: { key: PipelineStage; short: string }[] = [
  { key: 'imager', short: 'Sensor' },
  { key: 'serializer', short: 'TX Ser' },
  { key: 'link', short: 'PHY Link' },
  { key: 'deserializer', short: 'RX Deser' },
  { key: 'soc_capture', short: 'SoC / V4L2' },
  { key: 'isp', short: 'ISP IQ' },
];

export const FleetMatrixView: React.FC<FleetMatrixViewProps> = ({
  workerUrl,
  onInspectScenario,
}) => {
  const [matrix, setMatrix] = useState<MatrixApiResponsePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!workerUrl) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchMatrix(workerUrl)
      .then((res) => {
        if (active) setMatrix(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load fleet matrix');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workerUrl]);

  if (loading && !matrix) {
    return (
      <div className="surface-card flex items-center gap-2 rounded-2xl p-6 text-xs text-[var(--text-muted)]">
        <RefreshCw className="h-4 w-4 animate-spin text-sky-500" />
        Running all 7 scenarios on Cloudflare Worker...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-500">
        {error}
      </div>
    );
  }

  if (!matrix) return null;

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="surface-card rounded-2xl p-4">
          <div className="text-xs text-[var(--text-muted)]">Scenarios Evaluated</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)]">
            {matrix.total_scenarios}
          </div>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <div className="text-xs text-[var(--text-muted)]">Healthy Pass</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-500">
            {matrix.passed}
          </div>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <div className="text-xs text-[var(--text-muted)]">Margin Watch</div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-500">
            {matrix.warned}
          </div>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <div className="text-xs text-[var(--text-muted)]">Failures Flagged</div>
          <div className="mt-1 font-mono text-2xl font-bold text-rose-500">
            {matrix.failed}
          </div>
        </div>
      </section>

      <section className="surface-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Fleet Scenario × Pipeline Stage Health Matrix
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Click any bench row to inspect its live SSE stream & findings.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-3 py-1 font-mono text-[11px] text-sky-500">
            <Cloud className="h-3.5 w-3.5" /> {matrix.edgeColo} · {matrix.serverTimingMs} ms
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <th className="px-4 py-3 font-semibold">Camera Bench</th>
                <th className="px-3 py-3 font-semibold">Verdict</th>
                {STAGES.map((st) => (
                  <th key={st.key} className="px-2 py-3 font-semibold">
                    {st.short}
                  </th>
                ))}
                <th className="px-4 py-3 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {matrix.rows.map((row) => (
                <tr
                  key={row.summary.id}
                  onClick={() => onInspectScenario(row.summary.id)}
                  className="cursor-pointer transition hover:bg-sky-500/5"
                >
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[var(--text-primary)]">
                      {row.summary.shortTitle}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {row.summary.symptomPlain}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge status={row.report.overall_status} size="sm" />
                  </td>
                  {STAGES.map((st) => (
                    <td key={st.key} className="px-2 py-3">
                      <StatusBadge status={row.stages[st.key].status} size="sm" />
                    </td>
                  ))}
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 font-medium text-sky-500">
                      Open <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
