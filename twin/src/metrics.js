// Image-quality metrics: CIEDE2000 on ColorChecker, SNR, slanted-edge MTF50, sensor dynamic range model.
import { W, H, CC_SRGB, patchRect, EDGE, FWC } from './sensor.js';
import { meanPatch } from './isp.js';

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
export function srgb2lab([r, g, b]) {
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
export function deltaE2000(l1, l2) {
  const [L1, a1, b1] = l1, [L2, a2, b2] = l2, rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2, Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2);
  const hp = (b, a) => { if (!b && !a) return 0; const h = Math.atan2(b, a) / rad; return h < 0 ? h + 360 : h; };
  const hp1 = hp(b1, ap1), hp2 = hp(b2, ap2);
  const dL = L2 - L1, dC = Cp2 - Cp1;
  let dh = 0; if (Cp1 * Cp2) { dh = hp2 - hp1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360; }
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh * rad) / 2);
  const Lm = (L1 + L2) / 2, Cpm = (Cp1 + Cp2) / 2;
  let hm = hp1 + hp2; if (Cp1 * Cp2) { hm = Math.abs(hp1 - hp2) > 180 ? (hp1 + hp2 + (hp1 + hp2 < 360 ? 360 : -360)) / 2 : (hp1 + hp2) / 2; }
  const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
  const dth = 30 * Math.exp(-(((hm - 275) / 25) ** 2)), Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2), Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T, Rt = -Math.sin(2 * dth * rad) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}

export function colorAccuracy(rgba) {
  const des = [];
  for (let i = 0; i < 24; i++) {
    const r = patchRect(i), s = [0, 0, 0]; let n = 0;
    for (let y = r.y + 6; y < r.y + r.h - 6; y++) for (let x = r.x + 6; x < r.x + r.w - 6; x++) { for (let c = 0; c < 3; c++) s[c] += rgba[(y * W + x) * 4 + c]; n++; }
    des.push(deltaE2000(srgb2lab(CC_SRGB[i]), srgb2lab(s.map((v) => v / n))));
  }
  return { perPatch: des, mean: des.reduce((a, b) => a + b, 0) / 24, max: Math.max(...des) };
}

/** SNR (dB) on neutral-5 patch (index 21) of linear output, luma. */
export function snr(linear) {
  const r = patchRect(21); let s = 0, s2 = 0, n = 0;
  for (let y = r.y + 6; y < r.y + r.h - 6; y++) for (let x = r.x + 6; x < r.x + r.w - 6; x++) {
    const i = (y * W + x) * 3, v = 0.2126 * linear[i] + 0.7152 * linear[i + 1] + 0.0722 * linear[i + 2]; s += v; s2 += v * v; n++;
  }
  const m = s / n, sd = Math.sqrt(Math.max(1e-12, s2 / n - m * m));
  return { mean: m, std: sd, db: 20 * Math.log10(m / sd) };
}

/** Slanted-edge MTF (simplified ISO 12233): 4x oversampled ESF, LSF, DFT. Returns MTF50 in cycles/pixel. */
export function mtf(linear) {
  const c = Math.cos(EDGE.theta), s = Math.sin(EDGE.theta), OS = 4, R = 12, NB = 2 * R * OS;
  const sum = new Float64Array(NB), cnt = new Float64Array(NB);
  for (let y = EDGE.y0 + 6; y < EDGE.y1 - 6; y++) for (let x = EDGE.x0 + 6; x < EDGE.x1 - 6; x++) {
    const u = (x + 0.5 - EDGE.cx) * c - (y + 0.5 - EDGE.cy) * s; if (Math.abs(u) >= R) continue;
    const b = Math.floor((u + R) * OS), i = (y * W + x) * 3;
    sum[b] += 0.2126 * linear[i] + 0.7152 * linear[i + 1] + 0.0722 * linear[i + 2]; cnt[b]++;
  }
  const esf = new Float64Array(NB);
  for (let i = 0; i < NB; i++) esf[i] = cnt[i] ? sum[i] / cnt[i] : NaN;
  for (let i = 0; i < NB; i++) if (isNaN(esf[i])) { let j = i - 1; while (j >= 0 && isNaN(esf[j])) j--; let k = i + 1; while (k < NB && isNaN(esf[k])) k++; esf[i] = j >= 0 && k < NB ? esf[j] + ((esf[k] - esf[j]) * (i - j)) / (k - j) : j >= 0 ? esf[j] : esf[k]; }
  const lsf = new Float64Array(NB - 1); for (let i = 0; i < NB - 1; i++) lsf[i] = esf[i + 1] - esf[i];
  let pk = 0; for (let i = 0; i < lsf.length; i++) if (Math.abs(lsf[i]) > Math.abs(lsf[pk])) pk = i;
  const half = 30; for (let i = 0; i < lsf.length; i++) { const d = i - pk; lsf[i] *= Math.abs(d) < half ? 0.5 * (1 + Math.cos((Math.PI * d) / half)) : 0; }
  const curve = []; let dc = 0; for (const v of lsf) dc += v;
  for (let k = 0; k <= 64; k++) {
    const f = (k / 64) * 0.5; let re = 0, im = 0; // cycles / pixel
    for (let i = 0; i < lsf.length; i++) { const a = (-2 * Math.PI * f * i) / OS; re += lsf[i] * Math.cos(a); im += lsf[i] * Math.sin(a); }
    curve.push([f, Math.hypot(re, im) / Math.abs(dc)]);
  }
  let m50 = 0.5; for (let i = 1; i < curve.length; i++) if (curve[i][1] < 0.5) { const [f0, a] = curve[i - 1], [f1, b] = curve[i]; m50 = f0 + ((a - 0.5) / (a - b)) * (f1 - f0); break; }
  return { mtf50: m50, curve };
}

/** Analytic sensor dynamic range (model): full well at given analog gain vs. read noise floor. */
export const sensorDR = (gain) => 20 * Math.log10(FWC / gain / 4);

export function grayError(rgba) { // L* error on neutral-5 patch vs reference
  const r = patchRect(21); let s = [0, 0, 0], n = 0;
  for (let y = r.y + 6; y < r.y + r.h - 6; y++) for (let x = r.x + 6; x < r.x + r.w - 6; x++) { for (let c = 0; c < 3; c++) s[c] += rgba[(y * W + x) * 4 + c]; n++; }
  return srgb2lab(s.map((v) => v / n))[0] - srgb2lab(CC_SRGB[21])[0];
}

export function evaluate(res) {
  const ca = colorAccuracy(res.rgba), sn = snr(res.linear), m = mtf(res.linear);
  return { dE: ca.mean, dEmax: ca.max, dEpatches: ca.perPatch, snr: sn.db, mtf50: m.mtf50, mtfCurve: m.curve, lErr: grayError(res.rgba) };
}
export { meanPatch };
