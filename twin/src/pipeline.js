// Frame-sequence simulation: sensor -> serializer -> channel -> deserializer -> ISP -> diagnostics, with fault scenarios.
import { capture, DEFAULT_SENSOR } from './sensor.js';
import { serialize, channel, deserialize } from './serdes.js';
import { processFrame } from './isp.js';
import { imageHealth, evaluateFrame, DtcManager } from './diag.js';
import { makeRng } from './rng.js';

export const SCENARIOS = {
  freeze: { label: 'Frozen frames', from: 30, to: 42 },
  drops: { label: 'Dropped frames', from: 50, to: 53 },
  bitErrors: { label: 'Bit errors (EMC burst)', from: 60, to: 68 },
  linkLoss: { label: 'Link lock loss', from: 75, to: 81 },
  blockage: { label: 'Lens blockage', from: 20, to: 70 },
  black: { label: 'Black image', from: 85, to: 92 },
  saturation: { label: 'Saturation (AE stuck)', from: 95, to: 104 },
  overtemp: { label: 'Sensor over-temperature', from: 105, to: 119 },
};

export function* sequenceSteps({ frames = 120, enabled = {}, sensor = {}, isp, fps = 30 }) {
  const rng = makeRng(42), mgr = new DtcManager(), spans = [], statuses = [];
  const on = (k, f) => enabled[k] && f >= SCENARIOS[k].from && f < SCENARIOS[k].to;
  let txFc = 0, expected = null, prevRaw = null, prevLuma = null, blurRef = null, lastGood = null;
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  for (let f = 0; f < frames; f++) {
    const S = { ...DEFAULT_SENSOR, ...sensor, seed: 1000 + f };
    const tempC = on('overtemp', f) ? 108 + (f % 4) : (sensor.tempC ?? 40);
    S.tempC = tempC;
    if (on('blockage', f)) S.smudge = 0.9;
    if (on('black', f)) S.brightness = 0.0005;
    if (on('saturation', f)) S.exposure = 40;
    const ts = clock();
    let raw = capture(S); spans.push({ track: 'Sensor', name: 'capture', ts, dur: clock() - ts, args: { frame: f } });
    let t = clock(); let lines = serialize(raw, txFc); spans.push({ track: 'SerDes', name: 'serialize', ts: t, dur: clock() - t, args: { fc: txFc } });
    const link = { lost: on('linkLoss', f), crcErrors: 0, fcGap: 0 };
    let rx;
    t = clock();
    if (on('drops', f)) { txFc++; spans.push({ track: 'SerDes', name: 'frame dropped', ts: t, dur: 0.2, args: { fc: txFc - 1 } }); lines = serialize(raw, txFc); }
    const tx = channel(lines, { bitErrorLines: on('bitErrors', f) ? 3 : 0, rng });
    rx = deserialize(tx, expected); link.crcErrors = rx.crcErrors; link.fcGap = rx.fcGap;
    if (link.lost) rx.raw = new Uint16Array(rx.raw.length).fill(256); // no valid video while unlocked
    if (on('freeze', f) && prevRaw) rx.raw = prevRaw; // frozen: same buffer re-delivered
    spans.push({ track: 'SerDes', name: 'deserialize + CRC', ts: t, dur: clock() - t, args: { crc: link.crcErrors } });
    expected = (rx.fc + 1) & 0xffff; txFc = (txFc + 1) & 0xffff; prevRaw = rx.raw;
    const res = processFrame(rx.raw, isp, (name, ts2, dur) => spans.push({ track: 'ISP', name, ts: ts2 - t0, dur, args: { frame: f } }));
    const health = imageHealth(res.rgba, prevLuma); prevLuma = health.luma;
    if (blurRef === null && f === 8) blurRef = health.lapVar;
    const flags = evaluateFrame({ health, link, tempC, blurRef: blurRef ?? 0 });
    if (f < 9) for (const k of Object.keys(flags)) if (k === 'IMG_FREEZE' || k === 'IMG_BLUR') flags[k] = false; // warm-up
    mgr.update(f, flags);
    const bad = Object.entries(flags).filter(([, v]) => v).map(([k]) => k);
    spans.push({ track: 'Diagnostics', name: bad.length ? 'FAIL ' + bad.join(',') : 'ok', ts: clock(), dur: 0.2, args: { frame: f } });
    statuses.push({ frame: f, bad, mean: health.mean, lapVar: health.lapVar, crc: link.crcErrors, fcGap: link.fcGap, lost: link.lost, frozen: !!on('freeze', f), tempC, rgba: res.rgba });
    if (!bad.length) lastGood = res.rgba;
    yield f + 1;
  }
  return { statuses, dtcs: mgr.summary(), log: mgr.log, spans, fps };
}

export function runSequence(opts) { const g = sequenceSteps(opts); let r; while (!(r = g.next()).done); return r.value; }
