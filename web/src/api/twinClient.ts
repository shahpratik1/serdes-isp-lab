/**
 * SerDesLens Twin client for the web app.
 *
 * Imports the single Twin simulation source (@serdeslens/twin) and exposes
 * functions the Studio UI needs: run simulation, export bundle, export
 * Perfetto trace, latency budget. All values are simulation output.
 */
import {
  buildConfig,
  applyAllTwinRecommendations,
  applyTwinRecommendation,
  exportBundle,
  exportMarkdownBrief,
  exportPerfettoTrace,
  getImager,
  getImagers,
  getPreset,
  getPresets,
  simulate,
  twinResultToLatencyBudget,
  twinResultToPerfetto,
  twinResultToRecommendations,
  twinResultToParamImpacts,
} from '@serdeslens/twin';
import type {
  ImagerSpec,
  LatencyBudgetEntry,
  ParamImpactSnapshot,
  PerfettoTraceEvent,
  TwinConfig,
  TwinPreset,
  TwinRecommendation,
  TwinResult,
} from '@serdeslens/twin';

export {
  getPresets,
  getPreset,
  getImagers,
  getImager,
  buildConfig,
  applyAllTwinRecommendations,
  applyTwinRecommendation,
  simulate,
  twinResultToPerfetto,
  twinResultToRecommendations,
  twinResultToParamImpacts,
};
export type {
  TwinPreset,
  TwinConfig,
  TwinResult,
  TwinRecommendation,
  ImagerSpec,
  ParamImpactSnapshot,
  PerfettoTraceEvent,
  LatencyBudgetEntry,
};

export function runTwinSimulation(
  presetId: string,
  overrides: Partial<TwinConfig> & { scenarioId?: string } = {}
): TwinResult {
  const preset = getPreset(presetId);
  if (!preset) {
    throw new Error(`Unknown Twin preset: ${presetId}`);
  }
  const config = buildConfig(preset, overrides);
  return simulate(config);
}

export function exportTwinBundle(result: TwinResult): string {
  return exportBundle(result);
}

export function exportTwinMarkdownBrief(result: TwinResult): string {
  return exportMarkdownBrief(result);
}

export function exportTwinPerfettoTrace(result: TwinResult): string {
  return exportPerfettoTrace(result);
}

export function twinLatencyBudget(result: TwinResult): LatencyBudgetEntry[] {
  return twinResultToLatencyBudget(result);
}

export function twinPerfettoEvents(result: TwinResult): PerfettoTraceEvent[] {
  return twinResultToPerfetto(result);
}

export function twinRecommendations(result: TwinResult): TwinRecommendation[] {
  return twinResultToRecommendations(result);
}

export function listTwinPresets(): TwinPreset[] {
  return getPresets();
}
