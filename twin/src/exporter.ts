/**
 * SerDesLens Twin — export utilities.
 *
 * Produces bundle JSON, Markdown escalation brief, and Perfetto trace
 * from a TwinResult. Every exported file is marked as simulated.
 */
import type { TwinMetadata, TwinResult, TwinRecommendation } from './types.js';
import {
  twinResultToBundle,
  twinResultToLatencyBudget,
  twinResultToPerfetto,
  twinResultToRecommendations,
} from './simulator.js';

const SIMULATED_NOTICE =
  'SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. ' +
  'No measurements come from real hardware or any employer.';

export function makeTwinMetadata(
  result: TwinResult,
  overrides: Partial<TwinMetadata> = {}
): TwinMetadata {
  return {
    simulated: true,
    source: 'SerDesLens Twin (virtual camera ECU)',
    generated_at: result.generatedAt,
    preset: result.config.illuminant
      ? `${result.config.illuminant}-${result.config.fault}`
      : undefined,
    run_id: result.config.scenarioId,
    ...overrides,
  };
}

export function exportBundle(result: TwinResult): string {
  const { serdes, trace, isp } = twinResultToBundle(result);
  const metadata = makeTwinMetadata(result);
  const bundle = {
    id: result.config.scenarioId,
    label: `Twin simulation: ${result.config.scenarioId}`,
    shortTitle: 'Twin Simulation',
    subtitle: 'Virtual camera ECU telemetry — simulated',
    serdes,
    trace,
    isp,
    telemetrySvg: '',
    twin_metadata: metadata,
  };
  return JSON.stringify(bundle, null, 2);
}

export function exportMarkdownBrief(result: TwinResult): string {
  const { config, frames, linkHealth, isp, dtc, overallStatus } = result;
  const dropped = frames.filter((f: { dropped: boolean }) => f.dropped).length;
  const total = frames.length;
  const metadata = makeTwinMetadata(result);
  const lines: string[] = [];
  lines.push('# SerDesLens Twin — Supplier Escalation Brief');
  lines.push('');
  lines.push('> **SIMULATED DATA** — All values in this report are output from the SerDesLens Twin');
  lines.push('> virtual camera ECU simulator. No measurements come from real hardware or any employer.');
  lines.push('');
  lines.push('## Simulation Metadata');
  lines.push(`- Scenario: ${config.scenarioId}`);
  lines.push(`- Illuminant: ${config.illuminant}`);
  lines.push(`- Brightness: ${config.brightness}`);
  lines.push(`- Analogue gain: ${config.analogueGain}x`);
  lines.push(`- ISP tuning: ${config.ispTuning}`);
  lines.push(`- Temperature: ${config.temperatureC} C`);
  lines.push(`- Frames: ${total} (${dropped} dropped)`);
  lines.push(`- Generated: ${metadata.generated_at}`);
  lines.push(`- Simulated: ${metadata.simulated}`);
  lines.push('');
  lines.push('## Overall Status');
  lines.push(`- Status: **${overallStatus}**`);
  lines.push('');
  lines.push('## Diagnostic Trouble Codes (DTC)');
  if (dtc.length === 0) {
    lines.push('- None — all checks passed.');
  } else {
    for (const code of dtc) {
      lines.push(`- ${code}`);
    }
  }
  lines.push('');
  lines.push('## Link Health');
  lines.push(`- Link margin: ${linkHealth.linkMarginDb} dB`);
  lines.push(`- Temperature: ${linkHealth.temperatureC} C`);
  lines.push(`- AEQ locked: ${linkHealth.aeqLocked}`);
  lines.push(`- AEQ oscillation: ${linkHealth.aeqOscillation}`);
  lines.push(`- AEQ retrain count: ${linkHealth.aeqRetrainCount}`);
  lines.push(`- Link locked: ${linkHealth.linkLocked}`);
  lines.push(`- CRC errors: ${linkHealth.crcErrors}`);
  lines.push(`- ECC errors: ${linkHealth.eccErrors}`);
  lines.push('');
  lines.push('## ISP Metrics');
  lines.push(`- Highlight clipping: ${isp.highlightClippingPct}%`);
  lines.push(`- Shadow noise floor: ${isp.shadowNoiseFloorDb} dB`);
  lines.push(`- AWB Delta-E: ${isp.awbDeltaE}`);
  lines.push(`- Edge MTF50: ${isp.edgeMt50} cy/px`);
  lines.push(`- ISP payload bytes/frame: ${isp.payloadBytesPerFrame}`);
  lines.push(`- ISP latency: ${isp.ispLatencyMs} ms`);
  lines.push('');
  lines.push('## SerDes Link Health');
  lines.push(`- Required bandwidth: ${linkHealth.requiredBandwidthMbps} Mbps`);
  lines.push(`- Bandwidth utilization: ${linkHealth.bandwidthUtilizationPct}%`);
  lines.push(`- Link margin: ${linkHealth.linkMarginDb} dB`);
  lines.push(`- Temperature: ${linkHealth.temperatureC} C`);
  lines.push(`- AEQ locked: ${linkHealth.aeqLocked}`);
  lines.push(`- AEQ oscillation: ${linkHealth.aeqOscillation}`);
  lines.push(`- AEQ retrain count: ${linkHealth.aeqRetrainCount}`);
  lines.push(`- Link locked: ${linkHealth.linkLocked}`);
  lines.push(`- CRC errors: ${linkHealth.crcErrors}`);
  lines.push(`- ECC errors: ${linkHealth.eccErrors}`);
  lines.push('');
  lines.push('## Frame Timeline');
  lines.push(`- Total frames: ${total}`);
  lines.push(`- Dropped frames: ${dropped}`);
  lines.push(`- Drop rate: ${((dropped / total) * 100).toFixed(2)}%`);
  lines.push('');
  lines.push('## Latency Budget');
  const budget = twinResultToLatencyBudget(result);
  for (const entry of budget) {
    lines.push(
      `- ${entry.stage}: ${entry.measuredMs} ms / ${entry.budgetMs} ms budget (${entry.status})`
    );
  }
  lines.push('');
  lines.push('## Recommendations');
  const recommendations: TwinRecommendation[] = twinResultToRecommendations(result);
  if (recommendations.length === 0) {
    lines.push('- None — all checks passed.');
  } else {
    for (const rec of recommendations) {
      lines.push(`- [${rec.severity}] ${rec.title} — ${rec.message}`);
      lines.push(`  Rule: ${rec.rule} | Stage: ${rec.stage} | Action: ${rec.action}`);
    }
  }
  lines.push('');
  lines.push('---');
  lines.push(SIMULATED_NOTICE);
  return lines.join('\n');
}

export function exportPerfettoTrace(result: TwinResult): string {
  const events = twinResultToPerfetto(result);
  const metadata = makeTwinMetadata(result);
  const traceEvents = [
    {
      cat: 'twin.metadata',
      name: 'simulation_notice',
      ph: 'i',
      ts: 0,
      pid: 1001,
      tid: 1002,
      args: {
        notice: SIMULATED_NOTICE,
        scenario_id: `${result.config.scenarioId} (${result.config.illuminant}, gain ${result.config.analogueGain}x, ${result.config.temperatureC}C)`,
        simulated: true,
        source: metadata.source,
        generated_at: metadata.generated_at,
      },
    },
    ...events.map((e) => ({
      cat: e.cat,
      name: e.name,
      ph: e.ph,
      ts: e.ts,
      dur: e.dur,
      pid: e.pid,
      tid: e.tid,
      args: e.args,
    })),
  ];
  return JSON.stringify(traceEvents, null, 2);
}
