/**
 * SerDesLens Twin — single typed simulation source for virtual camera ECU telemetry.
 *
 * Public API:
 *   - getPresets() / getPreset(id) — built-in simulation presets
 *   - buildConfig(preset, overrides) — build a TwinConfig
 *   - simulate(config) — run deterministic simulation -> TwinResult
 *   - applyTwinRecommendation(result, id) — apply one simulated mitigation and rerun
 *   - applyAllTwinRecommendations(result) — apply all simulated mitigations and rerun
 *   - exportBundle(result) — JSON bundle marked simulated
 *   - exportMarkdownBrief(result) — Markdown escalation brief marked simulated
 *   - exportPerfettoTrace(result) — Perfetto trace JSON marked simulated
 *   - twinResultToLatencyBudget(result) — latency budget table
 */
export type {
  Illuminant,
  ImagerSpec,
  TwinPreset,
  TwinConfig,
  SimulatedFrame,
  SimulatedLinkHealth,
  SimulatedIspMetrics,
  TwinResult,
  TwinRecommendation,
  ParamImpactSnapshot,
  PerfettoTraceEvent,
  LatencyBudgetEntry,
} from './types.js';
export {
  getPresets,
  getPreset,
  getImagers,
  getImager,
  buildConfig,
  simulate,
  applyTwinRecommendation,
  applyAllTwinRecommendations,
  twinResultToBundle,
  twinResultToPerfetto,
  twinResultToLatencyBudget,
  twinResultToRecommendations,
  twinResultToParamImpacts,
} from './simulator.js';
export {
  exportBundle,
  exportMarkdownBrief,
  exportPerfettoTrace,
  makeTwinMetadata,
} from './exporter.js';
