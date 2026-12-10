import type {
  FullAnalysisReport,
  IspParamsBundle,
  LinuxTraceLog,
  ScenarioBundle,
  SerdesConfig,
} from '../diagnostics';
import { validateSerdesConfig } from './serdesValidator';
import { analyzeLinuxTrace } from './traceAnalyzer';
import { evaluateIspIq } from './iqEvaluator';
import { synthesizeTriage } from './escalationBrief';

export { validateSerdesConfig } from './serdesValidator';
export { analyzeLinuxTrace } from './traceAnalyzer';
export { evaluateIspIq } from './iqEvaluator';
export {
  generateSupplierEscalationMarkdown,
  runEscalationCopilot,
  synthesizeTriage,
} from './escalationBrief';
export {
  DEFAULT_SWAP_SELECTIONS,
  DESERIALIZERS,
  IMAGERS,
  ISP_PROFILES,
  RULE_TO_STAGE,
  SERDES_PAIRS,
  SERIALIZERS,
  SOC_RECEIVERS,
  STAGE_LABELS,
  STAGE_ORDER,
  STAGE_TESTS,
  attributeReportComponents,
  buildComponentCoverageMatrix,
  buildSwappedConfigs,
  evaluateVariantMatrix,
  simulateComponentSwap,
} from './componentMatrix';
export { buildPlainEnglishDiagnosis } from './plainEnglish';
export { WORKBENCH_SCENARIOS, evaluateScenarioAssertions } from './scenarioRunner';
export type {
  ComponentCoverageItem,
  ComponentSwapOptions,
  PipelineStage,
  StageAttribution,
  VariantMatrixCell,
} from './componentMatrix';

export interface BatchScenarioMatrixResult {
  schema_version: '1.0.0';
  total_scenarios: number;
  overall_status: 'PASS' | 'WARN' | 'FAIL';
  passed_count: number;
  warn_count: number;
  failed_count: number;
  entries: {
    bundle: ScenarioBundle;
    report: FullAnalysisReport;
  }[];
}

export function runAllScenarios(bundles: ScenarioBundle[]): BatchScenarioMatrixResult {
  const entries = bundles.map((bundle) => ({
    bundle,
    report: runFullAnalysis(bundle.serdes, bundle.trace, bundle.isp),
  }));
  const passedCount = entries.filter((e) => e.report.overall_status === 'PASS').length;
  const warnCount = entries.filter((e) => e.report.overall_status === 'WARN').length;
  const failedCount = entries.filter((e) => e.report.overall_status === 'FAIL').length;
  const overallStatus = failedCount > 0 ? 'FAIL' : warnCount > 0 ? 'WARN' : 'PASS';

  return {
    schema_version: '1.0.0',
    total_scenarios: entries.length,
    overall_status: overallStatus,
    passed_count: passedCount,
    warn_count: warnCount,
    failed_count: failedCount,
    entries,
  };
}

export function runFullAnalysis(
  serdes: SerdesConfig,
  trace: LinuxTraceLog,
  isp: IspParamsBundle
): FullAnalysisReport {
  const serdesReport = validateSerdesConfig(serdes);
  const traceReport = analyzeLinuxTrace(trace);
  const iqReport = evaluateIspIq(isp);

  const scenarioId =
    serdes.scenario_id || trace.scenario_id || isp.scenario_id || 'custom_bundle';

  const synthesis = synthesizeTriage(
    scenarioId,
    serdes,
    trace,
    isp,
    serdesReport,
    traceReport,
    iqReport
  );

  return {
    schema_version: '1.0.0',
    scenario_id: scenarioId,
    overall_status: synthesis.overall_status,
    severity: synthesis.severity,
    primary_domain: synthesis.primary_domain,
    serdes_report: serdesReport,
    trace_report: traceReport,
    iq_report: iqReport,
    triage_synthesis: synthesis.triage_synthesis,
  };
}
