// Bundle exporter: turns a Camera Twin run into the three JSON documents the SerDesLens engines consume
// (serdes_config.json, linux_trace.json, isp_params.json). Everything here is simulation output.
import { DEFAULT_SENSOR, capture, CC_SRGB, CC_NAMES, patchRect, W, H, RAMP } from './sensor.js';
import { processFrame, PRESET_TUNED, calibrateCCM } from './isp.js';
import { colorAccuracy, snr, mtf, deltaE2000, srgb2lab } from './metrics.js';
import { runSequence, SCENARIOS } from './pipeline.js';
import { DTC_DEFS } from './diag.js';
import { HARDWARE } from './templates.js';
import { makeRng } from './rng.js';

const r2 = (v, d = 2) => { const f = 10 ** d; const x = Math.round(v * f) / f; return x === 0 ? 0 : x; };
const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const GOLDEN_ISP = { ...PRESET_TUNED, ccmMode: 'cal' };
export const NOMINAL_SENSOR = { ...DEFAULT_SENSOR };

/** Resolve an ISP settings object (with ccmMode) to a concrete pipeline config; the CCM is calibrated at nominal D65 conditions. */
export function resolveIsp(settings) {
  const p = { ...settings };
  if (settings.ccmMode === 'cal') {
    const base = { ...settings, ccm: IDENT, nr: 0 };
    const frames = [11, 12, 13].map((s) => processFrame(capture({ ...NOMINAL_SENSOR, seed: s }), base).preCCM);
    p.ccm = calibrateCCM(frames);
  } else p.ccm = IDENT;
  return p;
}

/** Image-quality measurement of one ISP configuration under given sensor conditions. */
export function measureIq(sensor, isp) {
  const res = processFrame(capture({ ...NOMINAL_SENSOR, ...sensor, seed: 5000 }), isp);
  const n = W * H;
  const hist = new Array(16).fill(0); let clip = 0;
  let nScene = 0;
  for (let i = 0; i < n; i++) {
    const y = 0.2126 * res.rgba[i * 4] + 0.7152 * res.rgba[i * 4 + 1] + 0.0722 * res.rgba[i * 4 + 2];
    hist[Math.min(15, y >> 4)]++;
    if (i < RAMP.y0 * W) { nScene++; if (y >= 250) clip++; } // clipping is judged on the patch/edge area, not the deliberately over-range ramp
  }
  const dark = patchRect(23); let s = 0, s2 = 0, c = 0;
  for (let y = dark.y + 6; y < dark.y + dark.h - 6; y++) for (let x = dark.x + 6; x < dark.x + dark.w - 6; x++) {
    const i = (y * W + x) * 4, v = (0.2126 * res.rgba[i] + 0.7152 * res.rgba[i + 1] + 0.0722 * res.rgba[i + 2]) / 255; s += v; s2 += v * v; c++;
  }
  const noiseSd = Math.sqrt(Math.max(1e-12, s2 / c - (s / c) ** 2));
  const ca = colorAccuracy(res.rgba);
  const neutral = ca.perPatch.slice(18).reduce((a, b) => a + b, 0) / 6;
  const patches = [];
  for (let i = 0; i < 24; i++) {
    const r = patchRect(i), m = [0, 0, 0]; let k = 0;
    for (let y = r.y + 6; y < r.y + r.h - 6; y++) for (let x = r.x + 6; x < r.x + r.w - 6; x++) { for (let q = 0; q < 3; q++) m[q] += res.rgba[(y * W + x) * 4 + q]; k++; }
    patches.push({ rgb: m.map((v) => Math.round(v / k)), dE: ca.perPatch[i] });
  }
  // Tonal curve from the log ramp strip: scene linear input -> mean 8-bit output (normalised).
  const ramp = [];
  for (let k = 0; k <= 16; k++) {
    const x = k / 16; let out = 0;
    if (x > 0) {
      const t = Math.min(1, Math.max(0, Math.log(x / 0.002) / Math.log(4000)));
      const px = Math.round(RAMP.x0 + t * (RAMP.x1 - RAMP.x0 - 1)); let a = 0, b = 0;
      for (let y = RAMP.y0 + 4; y < RAMP.y1 - 4; y++) { const j = (y * W + px) * 4; a += 0.2126 * res.rgba[j] + 0.7152 * res.rgba[j + 1] + 0.0722 * res.rgba[j + 2]; b++; }
      out = a / b / 255;
    }
    ramp.push(out);
  }
  return {
    clipPct: (clip / nScene) * 100, noiseDb: 20 * Math.log10(noiseSd), awbDe: neutral, meanDe: ca.mean, mtf50: mtf(res.linear).mtf50,
    snrDb: snr(res.linear).db, preview: res.rgba, hist: hist.map((v) => (v / n) * 100), patches, ramp, gains: res.gains,
  };
}

const ispParams = (settings, gains) => ({
  tone_mapping_knee: r2(0.7 - 0.3 * settings.tone, 2),
  ltm_gain: r2(1.35 + settings.tone, 2),
  exposure_hdr_ratio: 16,
  awb_r_gain: r2(gains[0], 3),
  awb_b_gain: r2(gains[2], 3),
  denoise_3d_strength: r2(settings.nr, 2),
  sharpen_gain: 0.5,
  blc_enabled: settings.blc ? 1 : 0,
  dpc_enabled: settings.dpc ? 1 : 0,
  lsc_strength: r2(settings.lsc, 2),
  demosaic_edge_directed: settings.demosaic === 'edge' ? 1 : 0,
});

const metrics = (m) => ({
  highlight_clipping_pct: r2(m.clipPct), shadow_noise_floor_db: r2(m.noiseDb, 1), awb_delta_e: r2(m.awbDe), edge_mtf50: r2(m.mtf50, 3),
});

export function buildIspBundle(id, sensor, ispSettings, goldenOverride) {
  const golden = resolveIsp(goldenOverride ?? GOLDEN_ISP), cand = resolveIsp(ispSettings);
  const g = measureIq(NOMINAL_SENSOR, golden), c = measureIq(sensor, cand);
  return {
    scenario_id: id,
    baseline: { version: 'twin-golden', params: ispParams(golden, g.gains), metrics: metrics(g) },
    candidate: { version: 'twin-candidate', params: ispParams(cand, c.gains), metrics: metrics(c) },
    tonal_curve: g.ramp.map((v, k) => ({ input: k / 16, baseline_output: r2(v, 4), candidate_output: r2(c.ramp[k], 4) })),
    histogram: g.hist.map((v, k) => ({ bin: `${k * 16}-${k * 16 + 15}`, baseline_pct: r2(v, 1), candidate_pct: r2(c.hist[k], 1) })),
    macbeth_patches: CC_NAMES.map((name, k) => ({
      id: k + 1, name, reference_rgb: CC_SRGB[k], baseline_rgb: g.patches[k].rgb, candidate_rgb: c.patches[k].rgb,
      baseline_delta_e: r2(g.patches[k].dE), candidate_delta_e: r2(c.patches[k].dE),
    })),
  };
}

const inWin = (w, f) => w && f >= w.from && f < w.to;

/** Run the twin and export { serdes, trace, isp, twin } for one scenario. */
export function exportBundle(cfg) {
  const { id = 'twin_run', hardware = 'gmsl2', frames = 120, enabled = {}, sensor = {}, isp = GOLDEN_ISP, system = {}, description = '' } = cfg;
  const hw = HARDWARE[hardware]; if (!hw) throw new Error('unknown hardware preset ' + hardware);
  const ispCfg = resolveIsp(isp);
  const run = runSequence({ frames, enabled, sensor, isp: ispCfg, fps: 30 });
  const st = run.statuses;
  const maxTemp = Math.max(...st.map((s) => s.tempC));
  const crcTotal = st.reduce((a, s) => a + s.crc, 0);
  const lossFrames = st.filter((s) => s.lost).length;
  const lossEpisodes = st.filter((s, i) => s.lost && !(i > 0 && st[i - 1].lost)).length;
  const margin = Math.max(0.5, 7.8 - Math.max(0, maxTemp - 60) * 0.12 - Math.min(4, crcTotal * 0.15));
  const retrain = lossEpisodes * 3 + Math.ceil(crcTotal / 6) + (maxTemp > hw.thermalWarnC ? 8 : 0);
  const oscillation = retrain >= 10 || margin < 3;
  const serdes = {
    scenario_id: id,
    description: description || `Camera Twin (simulated): ${hw.label}`,
    ...structuredClone(hw.base),
    link_health: {
      link_margin_db: r2(margin, 1), temperature_c: r2(maxTemp, 1), thermal_warn_c: hw.thermalWarnC,
      aeq_locked: !oscillation, aeq_oscillation: oscillation, aeq_retrain_count: retrain, link_locked: !st.slice(-3).every((s) => s.lost),
    },
  };

  const rng = makeRng(7);
  const ring = 8, frameMs = 1000 / 30, tf = [], events = [];
  let dmaStall = 0;
  for (let f = 0; f < frames; f++) {
    const s = st[f], starve = inWin(system.dmaStarve, f), storm = inWin(system.irqStorm, f);
    let jitter = rng.gauss() * 0.22, latency = 10.2 + rng.gauss() * 0.25, free = 5 + (f % 3 === 0 ? 1 : 0) - (rng.next() < 0.1 ? 1 : 0);
    if (storm) { jitter += (rng.next() < 0.5 ? -1 : 1) * (2.5 + rng.next() * 3); latency += 4 + rng.next() * 8; }
    let dropped = false, reason = null;
    if (starve) {
      dmaStall = Math.min(ring - 2, dmaStall + 1); free = Math.max(0, 5 - dmaStall); latency += dmaStall * 1.8;
      if (free === 0) { dropped = true; reason = 'dmabuf_starvation'; }
    } else dmaStall = Math.max(0, dmaStall - 1);
    if (s.lost) { dropped = true; reason = 'serdes_link_unlock'; } else if (s.fcGap > 0) { dropped = true; reason = 'frame_counter_gap'; } else if (s.crc > 0) { dropped = true; reason = 'csi2_crc_error'; }
    tf.push({
      frame_id: f, ts_ms: r2(f * frameMs + jitter, 2), vsync_jitter_ms: r2(jitter, 2), latency_ms: r2(latency, 2),
      dmabuf_free_count: Math.max(0, Math.min(ring, free)), dropped, drop_reason: reason,
    });
  }
  events.push({ ts_ms: 400.0, type: 'sched_wakeup', cpu: 2, irq_delay_ms: 0.42, sched_latency_ms: 0.95, detail: 'Camera Twin: nominal capture cadence' });
  for (let f = 0; f < frames; f++) if (inWin(system.irqStorm, f) && (f - system.irqStorm.from) % 3 === 0) {
    events.push({ ts_ms: r2(f * frameMs, 2), type: 'irq_handler_entry', cpu: 0, irq_delay_ms: r2(3.4 + rng.next() * 3, 2), sched_latency_ms: r2(6 + rng.next() * 6, 2), detail: 'Camera Twin: IRQ storm on CPU0 (simulated contention)' });
  }
  for (const e of run.log) if (e.event === 'confirmed') {
    events.push({ ts_ms: r2(e.frame * frameMs, 2), type: 'twin_dtc_confirmed', cpu: 0, detail: `${DTC_DEFS[e.key].code} ${DTC_DEFS[e.key].name} confirmed at frame ${e.frame}` });
  }
  events.sort((a, b) => a.ts_ms - b.ts_ms);
  const lines = serdes.sensor.height;
  const trace = {
    scenario_id: id, target_fps: 30.0, nominal_latency_ms: 10.2,
    v4l2: { allocator: 'vb2-dma-contig', dmabuf_ring_size: ring },
    pcap_csi_summary: { csi_crc_errors: crcTotal, csi_ecc_errors: crcTotal > 0 ? Math.round(crcTotal * 3.3) : 0, total_packets: frames * lines, virtual_channel: 0 },
    frames: tf, events,
  };
  const ispBundle = buildIspBundle(id, sensor, isp);
  const twin = {
    scenario_id: id, simulated: true, hardware, frames, enabled_faults: Object.keys(enabled).filter((k) => enabled[k]),
    system_faults: Object.keys(system), dtcs: run.dtcs.filter((d) => d.confirmed).map((d) => ({ code: d.code, name: d.name, first_frame: d.first, confirmed_frame: d.confirmedAt, healed_frame: d.healedAt })),
    note: 'All values are produced by a software model. They are not measurements from real hardware.',
  };
  const preview = measureIq(sensor, resolveIsp(isp)).preview;
  const frameStatus = st.map((s) => ({ frame: s.frame, bad: s.bad }));
  return { serdes, trace, isp: ispBundle, twin, preview, frameStatus };
}
export { SCENARIOS, deltaE2000, srgb2lab };
