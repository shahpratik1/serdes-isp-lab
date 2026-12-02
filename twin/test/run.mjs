import assert from 'node:assert/strict';
import { crc16ccitt, exportBundle, TWIN_SCENARIOS, runSequence, PRESET_TUNED, resolveIsp, GOLDEN_ISP } from '../src/index.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok', n, name); };

ok('CRC-16/CCITT-FALSE check value', () => assert.equal(crc16ccitt(new TextEncoder().encode('123456789')), 0x29b1));
const sc = (id) => TWIN_SCENARIOS.find((s) => s.id === id);
const healthy = exportBundle({ ...sc('twin_1_healthy_gmsl2'), frames: 40 });
ok('healthy run has no drops and no confirmed DTC', () => {
  assert.equal(healthy.trace.frames.filter((f) => f.dropped).length, 0);
  assert.equal(healthy.twin.dtcs.length, 0);
});
ok('healthy bundle follows the lab schema', () => {
  for (const k of ['link_protocol', 'sensor', 'csi2', 'i2c', 'link_health']) assert.ok(k in healthy.serdes, k);
  assert.ok(healthy.serdes.link_health.link_margin_db > 6);
  assert.equal(healthy.isp.macbeth_patches.length, 24);
  assert.equal(healthy.isp.tonal_curve.length, 17);
  assert.equal(healthy.isp.histogram.length, 16);
  assert.deepEqual(healthy.isp.baseline.metrics, healthy.isp.candidate.metrics);
});
ok('export is deterministic', () => {
  const again = exportBundle({ ...sc('twin_1_healthy_gmsl2'), frames: 40 });
  assert.deepEqual(again.trace, healthy.trace); assert.deepEqual(again.isp, healthy.isp);
});
const emc = exportBundle({ ...sc('twin_2_emc_burst_gmsl2'), frames: 90 });
ok('EMC burst raises CSI CRC counters, drops and DTC C1A002', () => {
  assert.ok(emc.trace.pcap_csi_summary.csi_crc_errors > 0);
  assert.ok(emc.trace.frames.some((f) => f.dropped && f.drop_reason === 'csi2_crc_error'));
  assert.ok(emc.twin.dtcs.some((d) => d.code === 'C1A002'));
});
ok('link loss lowers margin and counts retrains', () => {
  assert.ok(emc.serdes.link_health.link_margin_db < healthy.serdes.link_health.link_margin_db);
  assert.ok(emc.serdes.link_health.aeq_retrain_count > 0);
});
const dma = exportBundle({ ...sc('twin_4_dma_starvation'), frames: 90 });
ok('DMA starvation drains the free buffer count to zero', () => {
  assert.ok(dma.trace.frames.some((f) => f.dmabuf_free_count === 0 && f.drop_reason === 'dmabuf_starvation'));
  assert.ok(dma.trace.events.some((e) => e.type === 'irq_handler_entry'));
});
ok('untuned ISP under tungsten light regresses colour and sharpness', () => {
  const b = exportBundle({ ...sc('twin_5_untuned_isp_tungsten'), frames: 12 });
  assert.ok(b.isp.candidate.metrics.awb_delta_e > b.isp.baseline.metrics.awb_delta_e + 2);
  assert.ok(b.isp.candidate.metrics.edge_mtf50 < b.isp.baseline.metrics.edge_mtf50);
});
ok('tuned ISP is calibrated (CCM rows sum to one)', () => {
  const p = resolveIsp(GOLDEN_ISP);
  for (let r = 0; r < 3; r++) assert.ok(Math.abs(p.ccm[r * 3] + p.ccm[r * 3 + 1] + p.ccm[r * 3 + 2] - 1) < 1e-6);
});
ok('sequence reports link fields per frame', () => {
  const r = runSequence({ frames: 4, enabled: {}, sensor: {}, isp: resolveIsp(PRESET_TUNED), fps: 30 });
  assert.equal(r.statuses.length, 4); assert.ok('fcGap' in r.statuses[0]);
});
console.log(`${n} checks passed`);
