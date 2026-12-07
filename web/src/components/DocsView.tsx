import React from 'react';
import {
  BookOpen,
  FileText,
  Layers,
  Play,
  Zap,
} from 'lucide-react';

const SIMULATED_BANNER =
  'SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. No measurements come from real hardware or any employer.';

export const DocsView: React.FC = () => {
  const tourSteps = [
    {
      title: 'Set a fault or tuning change',
      body: 'Pick a Twin preset (healthy, CRC drop, DMA starvation, AWB regression, link margin, VC collision) or override illuminant, gain, ISP tuning, and temperature.',
    },
    {
      title: 'Simulate',
      body: 'Run the deterministic Twin simulation. It generates frames, link health, ISP metrics, and DTC codes — all marked as simulated.',
    },
    {
      title: 'See the DTC and frame timeline',
      body: 'Review diagnostic trouble codes, dropped frames, link margin, and the per-frame timeline in the Analyse and Timing views.',
    },
    {
      title: 'Analyse with the deterministic engine',
      body: 'Read the plain-English attribution and the supplier escalation brief. Every rule id and verdict is reproducible.',
    },
    {
      title: 'Export the bundle and Perfetto trace',
      body: 'Download the bundle JSON, Markdown brief, and Perfetto trace. Every exported file is marked as simulated data.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-700">
        {SIMULATED_BANNER}
      </div>

      <section className="surface-card rounded-xl p-5">
        <div className="flex items-center gap-3 mb-4">
          <BookOpen className="h-5 w-5 text-sky-500" />
          <h2 className="text-lg font-semibold text-primary">SerDesLens — Guided Tour</h2>
        </div>
        <p className="text-muted text-sm mb-6">
          SerDesLens is a single-product camera bring-up and diagnostics workstation. It combines
          the Twin virtual camera ECU simulator, the deterministic SerDes/ISP analysis engine, and
          one Studio UI. Every value is simulation output — never real hardware measurement.
        </p>

        <div className="space-y-4">
          {tourSteps.map((step, i) => (
            <div key={i} className="flex gap-3">
              <div className="flex-shrink-0 w-7 h-7 rounded-full border border-border-muted flex items-center justify-center text-xs font-mono font-semibold text-muted">
                {i + 1}
              </div>
              <div>
                <h4 className="text-sm font-semibold text-primary">{step.title}</h4>
                <p className="text-xs text-secondary mt-0.5">{step.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="surface-card rounded-xl p-5">
        <h3 className="text-sm font-semibold text-primary mb-3 flex items-center gap-2">
          <Layers className="h-4 w-4" /> Architecture
        </h3>
        <div className="space-y-3 text-sm text-secondary">
          <div className="flex items-start gap-2">
            <Zap className="h-3.5 w-3.5 mt-0.5 text-sky-500 shrink-0" />
            <span>
              <strong>Twin</strong> — single typed simulation source under
              <code className="font-mono text-xs">twin/</code>. Generates telemetry for a virtual
              camera ECU: sensor, SerDes link with CRC, V4L2 queue, ISP, DTC logic.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <FileText className="h-3.5 w-3.5 mt-0.5 text-sky-500 shrink-0" />
            <span>
              <strong>One contract</strong> — <code className="font-mono text-xs">
                shared/diagnostics.ts
              </code>
              is the only schema between Twin, Python engine, Worker, and UI.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <Play className="h-3.5 w-3.5 mt-0.5 text-sky-500 shrink-0" />
            <span>
              <strong>Deterministic first</strong> — engines are rule-based and reproducible. AI
              summaries stay optional.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <span className="h-3.5 w-3.5 mt-0.5 text-sky-500 shrink-0">
              <strong>Local first</strong>
            </span>
            <span className="ml-0.5">
              — everything runs on a laptop without cloud accounts. Cloud deployment happens only
              after explicit user approval.
            </span>
          </div>
        </div>
      </section>

      <section className="surface-card rounded-xl p-5">
        <h3 className="text-sm font-semibold text-primary mb-3">Honesty Rule</h3>
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 text-xs text-amber-800">
          Every value produced by the Twin is simulation output. Label it so in the UI, the docs,
          and every exported file. Never claim measurements from real hardware or from any employer.
        </div>
      </section>
    </div>
  );
};
