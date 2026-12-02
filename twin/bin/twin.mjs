#!/usr/bin/env node
// Camera Twin CLI: generate serdes-isp-lab bundles from simulated runs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportBundle, TWIN_SCENARIOS } from '../src/index.js';

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const write = (dir, b) => {
  mkdirSync(dir, { recursive: true });
  for (const [f, k] of [['serdes_config.json', 'serdes'], ['linux_trace.json', 'trace'], ['isp_params.json', 'isp'], ['twin_report.json', 'twin']]) {
    writeFileSync(join(dir, f), JSON.stringify(b[k], null, 2) + '\n');
  }
};
if (cmd === 'generate-all') {
  const out = opt('out', '../fixtures_twin');
  const manifest = [];
  for (const sc of TWIN_SCENARIOS) {
    write(join(out, sc.id), exportBundle(sc));
    manifest.push({ id: sc.id, title: sc.title, expected_overall: sc.expect, expected_primary_domain: sc.domain });
    console.log('wrote', sc.id);
  }
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
} else if (cmd === 'generate') {
  const sc = TWIN_SCENARIOS.find((s) => s.id === opt('scenario'));
  if (!sc) { console.error('usage: twin.mjs generate --scenario <id> --out <dir>\nids: ' + TWIN_SCENARIOS.map((s) => s.id).join(', ')); process.exit(2); }
  write(opt('out', '.'), exportBundle(sc));
} else {
  console.error('usage: twin.mjs generate-all [--out dir] | generate --scenario <id> [--out dir]'); process.exit(2);
}
