import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type {
  DiagnosticFinding,
  FindingSeverity,
  IncidentSeverity,
  VerdictStatus,
} from '../types/diagnostics';

export const StatusBadge: React.FC<{
  status: VerdictStatus;
  size?: 'sm' | 'md';
}> = ({ status, size = 'sm' }) => {
  const styles: Record<VerdictStatus, string> = {
    PASS: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    WARN: 'bg-amber-500/10 text-amber-400 border-amber-500/35',
    FAIL: 'bg-rose-500/15 text-rose-400 border-rose-500/40',
  };
  const Icons = {
    PASS: CheckCircle2,
    WARN: AlertTriangle,
    FAIL: XCircle,
  };
  const Icon = Icons[status];
  const pad = size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border font-mono-tabular font-semibold tracking-wider uppercase ${pad} ${styles[status]}`}
    >
      <Icon className={size === 'md' ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
      {status}
    </span>
  );
};

export const SeverityBadge: React.FC<{
  severity: IncidentSeverity | FindingSeverity;
}> = ({ severity }) => {
  const styles: Record<string, string> = {
    P0: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
    CRITICAL: 'bg-rose-500/15 text-rose-400 border-rose-500/40',
    P1: 'bg-orange-500/15 text-orange-300 border-orange-500/40',
    P2: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    WARNING: 'bg-amber-500/10 text-amber-400 border-amber-500/35',
    NONE: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    INFO: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
  };
  const label = severity === 'NONE' ? 'NOMINAL' : severity;
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase tracking-wider ${
        styles[severity] ?? styles.INFO
      }`}
    >
      {label}
    </span>
  );
};

export const MetricTile: React.FC<{
  label: string;
  value: string;
  subvalue?: string;
  status?: VerdictStatus;
}> = ({ label, value, subvalue, status }) => {
  const borderClass =
    status === 'FAIL'
      ? 'border-rose-500/40 bg-rose-950/15'
      : status === 'WARN'
        ? 'border-amber-500/40 bg-amber-950/15'
        : 'border-slate-800 bg-[#0f172a]';

  const valClass =
    status === 'FAIL'
      ? 'text-rose-300'
      : status === 'WARN'
        ? 'text-amber-300'
        : 'text-slate-100';

  return (
    <div className={`rounded-md border p-3 ${borderClass}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          {label}
        </span>
        {status && <StatusBadge status={status} />}
      </div>
      <div className={`mt-1.5 text-lg font-semibold font-mono-tabular ${valClass}`}>
        {value}
      </div>
      {subvalue && (
        <div className="mt-0.5 text-[11px] text-slate-400 font-mono-tabular truncate">
          {subvalue}
        </div>
      )}
    </div>
  );
};

function fmtInline(val: unknown): string {
  if (val === null || val === undefined) return 'N/A';
  if (Array.isArray(val)) return val.map(String).join(', ');
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(', ');
  }
  return String(val);
}

export const FindingCard: React.FC<{ finding: DiagnosticFinding }> = ({ finding }) => {
  const leftBar =
    finding.severity === 'CRITICAL'
      ? 'border-l-rose-500'
      : finding.severity === 'WARNING'
        ? 'border-l-amber-500'
        : 'border-l-sky-500';

  return (
    <div
      className={`rounded-md border border-slate-800 border-l-4 ${leftBar} bg-[#0f172a] p-3.5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SeverityBadge severity={finding.severity} />
          <span className="text-xs font-semibold text-slate-100">{finding.title}</span>
        </div>
        <span className="text-[11px] font-mono-tabular text-slate-500">
          {finding.id} · {finding.rule}
        </span>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{finding.message}</p>
      <div className="mt-2.5 grid grid-cols-1 gap-2 rounded border border-slate-800/80 bg-[#090d14] p-2.5 text-[11px] font-mono-tabular sm:grid-cols-3">
        <div>
          <span className="text-slate-500">ACTUAL: </span>
          <span className="text-slate-200">{fmtInline(finding.actual)}</span>
        </div>
        <div>
          <span className="text-slate-500">EXPECTED: </span>
          <span className="text-slate-300">{fmtInline(finding.expected)}</span>
        </div>
        <div>
          <span className="text-slate-500">ACTION: </span>
          <span className="text-sky-300">{finding.recommendation}</span>
        </div>
      </div>
    </div>
  );
};

export const EmptyNominalBanner: React.FC<{ message: string }> = ({ message }) => (
  <div className="flex items-center gap-2.5 rounded-md border border-emerald-500/30 bg-emerald-950/15 px-4 py-3 text-xs text-emerald-300">
    <Info className="h-4 w-4 shrink-0 text-emerald-400" />
    <span>{message}</span>
  </div>
);
