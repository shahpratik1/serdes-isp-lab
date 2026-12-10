import {
  DESERIALIZERS,
  IMAGERS,
  ISP_PROFILES,
  SERDES_PAIRS,
  SERIALIZERS,
  SOC_RECEIVERS,
  STAGE_LABELS,
  STAGE_ORDER,
  attributeReportComponents,
  buildPlainEnglishDiagnosis,
  evaluateVariantMatrix,
  generateSupplierEscalationMarkdown,
  runFullAnalysis,
  simulateComponentSwap,
} from '../../../shared/engine/index';
import type {
  AnalyzeResponsePayload,
  ComponentSwapOptions,
  HardwareCatalogPayload,
  IspParamsBundle,
  LinuxTraceLog,
  SerdesConfig,
  SwapResponsePayload,
} from '../types/diagnostics';

export function getLocalHardwareCatalog(): HardwareCatalogPayload {
  return {
    imagers: IMAGERS,
    serializers: SERIALIZERS,
    deserializers: DESERIALIZERS,
    serdesPairs: SERDES_PAIRS,
    socReceivers: SOC_RECEIVERS,
    ispProfiles: ISP_PROFILES,
    stageOrder: STAGE_ORDER,
    stageLabels: STAGE_LABELS,
  };
}

export function runOfflineAnalyze(
  serdes: SerdesConfig,
  trace: LinuxTraceLog,
  isp: IspParamsBundle
): AnalyzeResponsePayload {
  const report = runFullAnalysis(serdes, trace, isp);
  const attribution = attributeReportComponents(report);
  const plainEnglish = buildPlainEnglishDiagnosis(report, attribution);
  const escalationMarkdown = generateSupplierEscalationMarkdown(report, serdes, trace, isp);

  return {
    report,
    attribution,
    plainEnglish,
    escalationMarkdown,
    configs: { serdes, trace, isp },
    serverTimingMs: 1,
    edgeColo: 'OFFLINE-LOCAL',
  };
}

export function runOfflineSwap(
  scenarioId: string,
  serdes: SerdesConfig,
  trace: LinuxTraceLog,
  isp: IspParamsBundle,
  swapOpts: ComponentSwapOptions
): SwapResponsePayload {
  const baselineReport = runFullAnalysis(serdes, trace, isp);
  const sim = simulateComponentSwap(serdes, trace, isp, swapOpts);
  const swappedPlainEnglish = buildPlainEnglishDiagnosis(sim.report, sim.attribution);
  const swappedEscalationMarkdown = generateSupplierEscalationMarkdown(
    sim.report,
    sim.swappedSerdes,
    sim.swappedTrace,
    sim.swappedIsp
  );
  const variantMatrix = evaluateVariantMatrix(
    serdes,
    trace,
    isp,
    scenarioId,
    undefined,
    undefined,
    swapOpts.ispProfileId,
    swapOpts.socId
  );

  return {
    baselineReport,
    swappedReport: sim.report,
    swappedAttribution: sim.attribution,
    swappedPlainEnglish,
    swappedEscalationMarkdown,
    swappedConfigs: {
      serdes: sim.swappedSerdes,
      trace: sim.swappedTrace,
      isp: sim.swappedIsp,
    },
    variantMatrix,
    serverTimingMs: 1,
    edgeColo: 'OFFLINE-LOCAL',
  };
}
