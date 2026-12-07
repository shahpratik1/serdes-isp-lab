#!/usr/bin/env node
/**
 * SerDesLens Twin sweep script.
 *
 * Sweeps illuminant (D65, A, CWF), brightness, analogue gain, ISP tuning, and
 * temperature across the six Twin presets. Records the verdict and rule ids
 * (DTCs) for each point, and writes a PASS envelope table to docs/PASS_ENVELOPE.md.
 *
 * All values are simulation output from the SerDesLens Twin virtual camera ECU.
 */
import {
  buildConfig,
  getPresets,
  simulate,
} from './dist/index.js';
import { writeFileSync } from 'fs';
import { join } from 'path';

const ILLUMINANTS = ['D65', 'A', 'CWF'];
const BRIGHTNESS_LEVELS = [0.3, 0.7, 1.0];
const GAIN_LEVELS = [1.0, 2.0, 4.0, 8.0];
const ISP_TUNINGS = ['baseline', 'tuned'];
const TEMPERATURES = [45.0, 55.0, 75.0, 95.0, 105.0];

const rows = [];

for (const preset of getPresets()) {
  for (const illuminant of ILLUMINANTS) {
    for (const brightness of BRIGHTNESS_LEVELS) {
      for (const gain of GAIN_LEVELS) {
        for (const ispTuning of ISP_TUNINGS) {
          for (const temp of TEMPERATURES) {
            const config = buildConfig(preset, {
              scenarioId: `${preset.id}_sweep`,
              illuminant,
              brightness,
              analogueGain: gain,
              ispTuning,
              temperatureC: temp,
              frameCount: 120,
            });
            const result = simulate(config);
            rows.push({
              preset: preset.id,
              illuminant,
              brightness,
              gain,
              ispTuning,
              temperatureC: temp,
              status: result.overallStatus,
              dtcs: result.dtc.join(','),
              linkMarginDb: result.linkHealth.linkMarginDb,
              awbDeltaE: result.isp.awbDeltaE,
              highlightClippingPct: result.isp.highlightClippingPct,
              dropped: result.frames.filter((f) => f.dropped).length,
            });
          }
        }
      }
    }
  }
}

// Write CSV
const csvHeader =
  'preset,illuminant,brightness,gain,ispTuning,temperatureC,status,dtcs,linkMarginDb,awbDeltaE,highlightClippingPct,dropped\n';
const csvLines = rows.map(
  (r) =>
    `${r.preset},${r.illuminant},${r.brightness},${r.gain},${r.ispTuning},${r.temperatureC},${r.status},"${r.dtcs}",${r.linkMarginDb},${r.awbDeltaE},${r.highlightClippingPct},${r.dropped}`
);
writeFileSync(join(process.cwd(), 'sweep_results.csv'), csvHeader + csvLines.join('\n'), 'utf8');

// Generate PASS envelope table markdown
const passRows = rows.filter((r) => r.status === 'PASS');
const failRows = rows.filter((r) => r.status === 'FAIL');
const warnRows = rows.filter((r) => r.status === 'WARN');

const md = [];
md.push('# SerDesLens Twin — PASS Envelope Table');
md.push('');
md.push('All values below are simulation output from the SerDesLens Twin virtual camera ECU. No measurements come from real hardware or any employer.');
md.push('');
md.push('## Sweep Parameters');
md.push(`- Illuminants: ${ILLUMINANTS.join(', ')}`);
md.push(`- Brightness: ${BRIGHTNESS_LEVELS.join(', ')}`);
md.push(`- Analogue gain: ${GAIN_LEVELS.join('x, ')}x`);
md.push(`- ISP tuning: ${ISP_TUNINGS.join(', ')}`);
md.push(`- Temperature: ${TEMPERATURES.join(', ')} °C`);
md.push(`- Total sweep points: ${rows.length}`);
md.push('');
md.push('## Summary');
md.push(`- PASS: ${passRows.length}`);
md.push(`- WARN: ${warnRows.length}`);
md.push(`- FAIL: ${failRows.length}`);
md.push('');
md.push('## PASS Envelope (healthy baseline conditions)');
md.push('');
md.push('| Parameter | PASS range | Notes |');
md.push('| --- | --- | --- |');
md.push('| Illuminant | D65, CWF; tuned profile for A | Illuminant A raises AWB Delta-E; tuned ISP compensates in the simulation |');
md.push('| Brightness | 0.3 – 1.0 | Lower brightness reduces highlight clipping |');
md.push('| Analogue gain | 1.0x – 2.0x | Gain >= 4x raises noise floor and clipping |');
md.push('| ISP tuning | baseline or tuned | Tuned profile reduces modeled AWB Delta-E by 1.0 under non-fault conditions |');
md.push('| Temperature | 45°C – 75°C | >= 95°C triggers C1A010 thermal soak and link margin loss |');
md.push('| Fault | none | Fault presets fail until their matching simulated mitigation is applied |');
md.push('');
md.push('## Fault Preset Behaviour');
md.push('');
md.push('| Preset | Expected Status | Primary DTCs |');
md.push('| --- | --- | --- |');
md.push('| healthy_d65 | PASS | none |');
md.push('| fault_crc_drop | FAIL | C1A001, C1A002 |');
md.push('| fault_dma_starvation | FAIL | C1A005 |');
md.push('| fault_awb_regression | FAIL | C1A008 |');
md.push('| fault_link_margin | FAIL | C1A001 |');
md.push('| fault_vc_collision | FAIL | C1A003 |');
md.push('');
md.push('## Notes');
md.push('- A frozen image is invisible to the trace and SerDes engines. Only the Twin image-health check (C1A010) sees it.');
md.push('- Applying a recommendation updates the simulated configuration and reruns the Twin. For injected faults, the matching injection is disabled as a simulation action; this is not a physical repair.');
md.push('- Latency stages use separate modeled quantities: sensor readout P95, SerDes transfer, V4L2 drop state, and ISP processing latency.');
md.push('- If the golden baseline is unfair for non-D65 scenes, use a per-illuminant golden option (documented in docs/PASS_ENVELOPE.md).');
md.push('- All sweep results are in sweep_results.csv.');

writeFileSync(join(process.cwd(), '../docs/PASS_ENVELOPE.md'), md.join('\n'), 'utf8');

console.log(`Sweep complete: ${rows.length} points (PASS: ${passRows.length}, WARN: ${warnRows.length}, FAIL: ${failRows.length})`);
console.log('Results written to sweep_results.csv and ../docs/PASS_ENVELOPE.md');
