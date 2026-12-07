// Chrome Trace Event JSON export (opens in ui.perfetto.dev) and a glass-to-glass latency budget.
export function toChromeTrace(spans, meta = {}) {
  const ev = [{ ph: 'M', pid: 1, name: 'process_name', args: { name: 'camlab virtual camera ECU' } }];
  const tids = {}; let next = 1;
  for (const s of spans) {
    if (!(s.track in tids)) { tids[s.track] = next++; ev.push({ ph: 'M', pid: 1, tid: tids[s.track], name: 'thread_name', args: { name: s.track } }); }
    ev.push({ ph: 'X', pid: 1, tid: tids[s.track], name: s.name, ts: Math.round(s.ts * 1000), dur: Math.max(1, Math.round(s.dur * 1000)), args: s.args || {} });
  }
  return JSON.stringify({ traceEvents: ev, displayTimeUnit: 'ms', metadata: meta });
}

export const RES_PRESETS = { '1280x960 (1.2 MP)': [1280, 960], '1920x1080 (2 MP)': [1920, 1080], '2880x1860 (5.4 MP)': [2880, 1860], '3840x2160 (8 MP)': [3840, 2160] };

/** Serial-path glass-to-glass estimate. All stage values in milliseconds. */
export function latencyBudget({ fps = 30, res = [1920, 1080], bits = 12, linkGbps = 3, exposureMs = 10, ispMs = 8, queueFrames = 1, displayHz = 60, serdesMs = 0.2, csiMs = 0.5 }) {
  const frame = 1000 / fps, readout = frame * 0.8; // rolling shutter readout uses ~80 % of the frame period
  const linkMs = (res[0] * res[1] * bits) / (linkGbps * 1e9) * 1000; // time on wire for one frame
  const rows = [
    ['Exposure (centre-to-readout)', exposureMs / 2 + readout / 2, 'mid-exposure to mid-readout'],
    ['Sensor readout (rolling shutter)', readout / 2, 'to the centre line'],
    ['Serializer + link + deserializer', serdesMs + Math.min(linkMs, readout) * 0.1 + 0.05, `wire time ${linkMs.toFixed(2)} ms/frame, streamed line-by-line`],
    ['CSI-2 receive + DMA to memory', csiMs + frame * 0.0, 'frame-end interrupt'],
    ['ISP / pre-processing', ispMs, 'frame-based pipeline'],
    ['Buffer queue', queueFrames * frame, `${queueFrames} frame(s) queued`],
    ['Display scan-out', 1000 / displayHz * 1.5, 'wait for vsync + half scan'],
  ];
  return { rows, total: rows.reduce((a, r) => a + r[1], 0), linkMs, frame };
}
