import { describe, expect, it } from 'vitest';
import { exports } from 'cloudflare:workers';
import type { AnalyzeResponsePayload } from '../../shared/diagnostics';
import manifest from '../../fixtures_twin/manifest.json';

// Camera Twin bundles are analysed by the TypeScript engine in the Worker and must agree with the Python engine
// (tests/test_twin_fixtures.py checks the same manifest), which keeps both engines in parity on simulated input.
const files = import.meta.glob('../../fixtures_twin/twin_*/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

describe('Camera Twin bundles through the Worker', () => {
  for (const entry of manifest) {
    it(`${entry.id} yields ${entry.expected_overall} / ${entry.expected_primary_domain}`, async () => {
      const get = (name: string) => files[`../../fixtures_twin/${entry.id}/${name}`];
      const res = await exports.default.fetch('http://localhost/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          custom: { serdes: get('serdes_config.json'), trace: get('linux_trace.json'), isp: get('isp_params.json') },
        }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as AnalyzeResponsePayload;
      expect(data.report.overall_status).toBe(entry.expected_overall);
      expect(data.report.primary_domain).toBe(entry.expected_primary_domain);
    });
  }
});
