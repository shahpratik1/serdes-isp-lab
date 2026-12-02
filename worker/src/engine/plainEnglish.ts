import type {
  DiagnosticFinding,
  FullAnalysisReport,
  PipelineStage,
  PlainEnglishDiagnosis,
  StageAttribution,
} from '../../../shared/diagnostics';
import { STAGE_ORDER } from './componentMatrix';

function topFindings(report: FullAnalysisReport): DiagnosticFinding[] {
  const all = [
    ...report.serdes_report.findings,
    ...report.trace_report.findings,
    ...report.iq_report.findings,
  ];
  const rank: Record<string, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  return [...all].sort((a, b) => (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3));
}

function findPrimaryFailingStage(
  attribution: Record<PipelineStage, StageAttribution>
): StageAttribution | null {
  for (const stage of STAGE_ORDER) {
    if (attribution[stage]?.status === 'FAIL') return attribution[stage];
  }
  for (const stage of STAGE_ORDER) {
    if (attribution[stage]?.status === 'WARN') return attribution[stage];
  }
  return null;
}

export function buildPlainEnglishDiagnosis(
  report: FullAnalysisReport,
  attribution: Record<PipelineStage, StageAttribution>
): PlainEnglishDiagnosis {
  const primaryStage = findPrimaryFailingStage(attribution);
  const ranked = topFindings(report);
  const sm = report.serdes_report.metrics;
  const tm = report.trace_report.metrics;
  const im = report.iq_report.metrics;

  const statusLabel =
    report.overall_status === 'FAIL'
      ? 'Issue Found — Action Required'
      : report.overall_status === 'WARN'
        ? 'Passing with Low Margin'
        : 'All Checks Passed';

  const whereItFailed = primaryStage
    ? `${primaryStage.label}${primaryStage.parts.length ? ` (${primaryStage.parts.join(', ')})` : ''}`
    : 'All 6 camera pipeline stages healthy';

  const failingStage = primaryStage ? primaryStage.stage : null;

  if (report.overall_status === 'PASS' && ranked.length === 0) {
    return {
      headline: `${sm.sensor} capture chain is healthy end-to-end`,
      statusLabel,
      whereItFailed,
      failingStage: null,
      whatHappened: `All SerDes lanes, Linux media buffers, and ISP quality gates passed cleanly (${tm.target_fps.toFixed(0)} fps target, ${tm.dropped_frames} dropped frames, and ${im.highlight_clipping_candidate_pct.toFixed(1)}% highlight clipping).`,
      whyItMatters:
        'Frames reach perception and recording without link retries, DMA stalls, or image-quality regressions.',
      nextSteps: [
        'Keep this sensor/SerDes configuration as the baseline sign-off profile.',
        'Use the Hardware Swapper to test how alternative imagers or SerDes pairs affect link headroom.',
      ],
    };
  }

  const lead = ranked[0];
  const whatHappened =
    report.triage_synthesis.root_cause_summary || lead?.message || 'Diagnostic rule triggered.';
  let whyItMatters = 'Camera reliability or perception accuracy is degraded downstream.';

  if (report.primary_domain === 'serdes') {
    whyItMatters =
      tm.dropped_frames > 0
        ? `Link errors are already causing ${tm.dropped_frames} dropped frame(s) and ${tm.csi_crc_errors} CSI-2 CRC error(s), creating gaps for downstream perception.`
        : 'Low SerDes link headroom risks intermittent frame loss under cable aging or elevated cabin heat.';
  } else if (report.primary_domain === 'media_trace') {
    whyItMatters = `Linux capture queues hit P95 latency of ${tm.latency_ms_p95.toFixed(1)} ms and ${tm.dropped_frames} frame drops, delaying frames reaching ADAS or recording pipelines.`;
  } else if (report.primary_domain === 'isp_iq') {
    whyItMatters = `Candidate ISP tuning lifted highlight clipping to ${im.highlight_clipping_candidate_pct.toFixed(1)}% and color error Delta-E to ${im.awb_delta_e_candidate.toFixed(2)}, reducing contrast in bright or low-light scenes.`;
  }

  const headline = report.triage_synthesis.root_cause_title || lead?.title || `${sm.sensor} Issue`;

  const nextSteps = Array.from(
    new Set(ranked.map((f) => f.recommendation).filter(Boolean))
  ).slice(0, 3);

  if (nextSteps.length === 0) {
    nextSteps.push('Open Engineering Deep Dive to inspect lane, register, and trace evidence.');
  }

  return {
    headline,
    statusLabel,
    whereItFailed,
    failingStage,
    whatHappened,
    whyItMatters,
    nextSteps,
  };
}
