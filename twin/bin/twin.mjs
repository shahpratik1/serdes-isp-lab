#!/usr/bin/env node
/**
 * SerDesLens Twin CLI — thin wrapper over the @serdeslens/twin package.
 *
 * Usage:
 *   node bin/twin.mjs generate-all --out <dir>
 *
 * Generates a Twin bundle JSON, Markdown escalation brief, and Perfetto trace
 * for every built-in preset. All outputs are marked as simulated.
 */
import {
  buildConfig,
  exportBundle,
  exportMarkdownBrief,
  exportPerfettoTrace,
  getPresets,
  simulate,
} from '../dist/index.js';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

const outDir = process.argv.includes('--out')
  ? process.argv[process.argv.indexOf('--out') + 1]
  : process.cwd();

mkdirSync(outDir, { recursive: true });

function writeFile(name, text) {
  writeFileSync(join(outDir, name), text, 'utf8');
}


async function main() {
  const presets = getPresets();
  for (const preset of presets) {
    const config = buildConfig(preset, { scenarioId: preset.id });
    const result = simulate(config);

    await writeFile(`${preset.id}_bundle.json`, exportBundle(result));
    await writeFile(`${preset.id}_brief.md`, exportMarkdownBrief(result));
    await writeFile(`${preset.id}_perfetto.json`, exportPerfettoTrace(result));
  }

  console.log(`Generated Twin bundles for ${presets.length} presets into ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
