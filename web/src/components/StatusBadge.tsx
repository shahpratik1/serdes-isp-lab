import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type {
  DiagnosticFinding,
  FindingSeverity,
  IncidentSeverity,
  VerdictStatus,
} from '../types/diagnostics';

export const StatusBadge: React.FC<{
  status: VerdictStatus | 'OK';
  size?: 'sm' | 'md';
}> = ({ status, size = 'sm' }) => {
  const verdict = status === 'OK' ? 'PASS' : status;
  const styles: Record<VerdictStatus, string> = {
    PASS: 'pill-ok',
    WARN: 'pill-warn',
    FAIL: 'pill-crit',
  };
  const Icons = {
    PASS: CheckCircle2,
    WARN: AlertTriangle,
    FAIL: XCircle,
  };
  const Icon = Icons[verdict];
  const pad = size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded font-mono-tabular font-semibold tracking-wider uppercase ${pad} ${styles[verdict]}`}
    >
      <Icon className={size === 'md' ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
      {verdict}
    </span>
  );
};

export const SeverityBadge: React.FC<{
  severity: IncidentSeverity | FindingSeverity;
}> = ({ severity }) => {
  const styles: Record<string, string> = {
    P0: 'pill-crit',
    CRITICAL: 'pill-crit',
    P1: 'pill-warn',
    P2: 'pill-warn',
    WARNING: 'pill-warn',
    NONE: 'pill-ok',
    INFO: 'pill-accent',
  };
  const label = severity === 'NONE' ? 'NOMINAL' : severity;
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold uppercase tracking-wider ${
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
  const boxStyle: React.CSSProperties =
    status === 'FAIL'
      ? { backgroundColor: 'var(--bg-crit-soft)', borderColor: 'var(--border-crit-soft)' }
      : status === 'WARN'
        ? { backgroundColor: 'var(--bg-warn-soft)', borderColor: 'var(--border-warn-soft)' }
        : {};

  const valClass =
    status === 'FAIL'
      ? 'txt-crit'
      : status === 'WARN'
        ? 'txt-warn'
        : 'txt-primary';

  return (
    <div
      className="surface-card rounded-md p-3.5 transition-colors"
      style={boxStyle}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="txt-muted text-[11px] font-medium uppercase tracking-wider">
          {label}
        </span>
        {status && <StatusBadge status={status} />}
      </div>
      <div className={`mt-1.5 text-lg font-semibold font-mono-tabular ${valClass}`}>
        {value}
      </div>
      {subvalue && (
        <div className="txt-muted mt-0.5 truncate text-[11px] font-mono-tabular">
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
    <div className={`surface-card rounded-md border-l-4 ${leftBar} p-3.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SeverityBadge severity={finding.severity} />
          <span className="txt-primary text-xs font-semibold">{finding.title}</span>
        </div>
        <span className="txt-faint text-[11px] font-mono-tabular">
          {finding.id} · {finding.rule}
        </span>
      </div>
      <p className="txt-secondary mt-1.5 text-xs leading-relaxed">{finding.message}</p>
      <div className="surface-inset mt-2.5 grid grid-cols-1 gap-2 rounded p-2.5 text-[11px] font-mono-tabular sm:grid-cols-3">
        <div>
          <span className="txt-faint">ACTUAL: </span>
          <span className="txt-primary">{fmtInline(finding.actual)}</span>
        </div>
        <div>
          <span className="txt-faint">EXPECTED: </span>
          <span className="txt-secondary">{fmtInline(finding.expected)}</span>
        </div>
        <div>
          <span className="txt-faint">ACTION: </span>
          <span className="txt-accent">{finding.recommendation}</span>
        </div>
      </div>
    </div>
  );
};

export const EmptyNominalBanner: React.FC<{ message: string }> = ({ message }) => (
  <div className="pill-ok flex items-center gap-2.5 rounded-md px-4 py-3 text-xs">
    <Info className="h-4 w-4 shrink-0" />
    <span>{message}</span>
  </div>
);
