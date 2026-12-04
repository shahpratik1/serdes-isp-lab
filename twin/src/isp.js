// Reference ISP: BLC -> DPC -> LSC -> AWB -> demosaic -> CCM -> NR -> tone map -> gamma.
// Stage timings are recorded for the trace view.
import { W, H, BLACK, MAXV, VIG_K, bayerColor, CC_SRGB, srgb2lin, patchRect } from './sensor.js';

export const PRESET_UNTUNED = {
  blc: false, dpc: false, lsc: 0, awb: 'off', demosaic: 'bilinear',
  ccm: [1, 0, 0, 0, 1, 0, 0, 0, 1], nr: 0, tone: 0,
};
export const PRESET_TUNED = {
  blc: true, dpc: true, lsc: 1, awb: 'gray', demosaic: 'edge',
  ccm: [1, 0, 0, 0, 1, 0, 0, 0, 1], nr: 0.5, tone: 0, // CCM is filled by calibrateCCM()
};

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function processFrame(raw, P, tracer = null) {
  const timings = [];
  const stage = (name, fn) => { const t0 = now(); const r = fn(); timings.push({ name, ts: t0, dur: now() - t0 }); if (tracer) tracer(name, t0, now() - t0); return r; };
  const N = W * H;
  let f = new Float32Array(N);
  stage('BLC', () => {
    const bl = P.blc ? BLACK : 0, sc = 1 / (MAXV - bl);
    for (let i = 0; i < N; i++) f[i] = (raw[i] - bl) * sc;
  });
  if (P.dpc) f = stage('DPC', () => {
    const o = new Float32Array(f), thr = 0.07;
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = y * W + x, a = f[i - 2], b = f[i + 2], c = f[i - 2 * W], d = f[i + 2 * W], v = f[i];
      const mx = Math.max(a, b, c, d), mn = Math.min(a, b, c, d);
      if (v > mx + thr || v < mn - thr) o[i] = (a + b + c + d) / 4;
    }
    return o;
  });
  if (P.lsc > 0) stage('LSC', () => {
    const cx = (W - 1) / 2, cy = (H - 1) / 2, rn2 = cx * cx + cy * cy;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const r2 = ((x - cx) ** 2 + (y - cy) ** 2) / rn2, c = bayerColor(x, y);
      f[y * W + x] *= 1 / Math.max(0.2, 1 - P.lsc * VIG_K[c] * r2);
    }
  });
  let gains = [1, 1, 1];
  stage('AWB', () => {
    if (P.awb === 'gray') {
      const s = [0, 0, 0], n = [0, 0, 0];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = bayerColor(x, y); s[c] += Math.min(f[y * W + x], 0.9); n[c]++; }
      const m = s.map((v, i) => v / n[i]);
      gains = [Math.min(4, Math.max(0.5, m[1] / m[0])), 1, Math.min(4, Math.max(0.5, m[1] / m[2]))];
    } else if (Array.isArray(P.awb)) gains = P.awb;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] *= gains[bayerColor(x, y)];
  });
  let rgb = stage('Demosaic', () => (P.demosaic === 'edge' ? demosaicHA(f) : demosaicBilinear(f)));
  const preCCM = Float32Array.from(rgb);
  stage('CCM', () => {
    const m = P.ccm;
    for (let i = 0; i < N; i++) {
      const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
      rgb[i * 3] = m[0] * r + m[1] * g + m[2] * b; rgb[i * 3 + 1] = m[3] * r + m[4] * g + m[5] * b; rgb[i * 3 + 2] = m[6] * r + m[7] * g + m[8] * b;
    }
  });
  if (P.nr > 0) rgb = stage('NR', () => bilateral(rgb, P.nr));
  const linear = Float32Array.from(rgb);
  const rgba = new Uint8ClampedArray(N * 4);
  stage('Tone+Gamma', () => {
    const t = P.tone;
    for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) {
      let v = Math.max(0, rgb[i * 3 + c]);
      if (t > 0) v = v * (1 - t) + t * (v * (1 + v / 2.25) / (1 + v));
      v = Math.min(1, v);
      rgba[i * 4 + c] = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
    }
    for (let i = 0; i < N; i++) rgba[i * 4 + 3] = 255;
  });
  return { rgba, linear, preCCM, gains, timings };
}

function demosaicBilinear(f) {
  const out = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sum = [0, 0, 0], cnt = [0, 0, 0];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const c = bayerColor(xx, yy); sum[c] += f[yy * W + xx]; cnt[c]++;
    }
    for (let c = 0; c < 3; c++) out[(y * W + x) * 3 + c] = sum[c] / cnt[c];
  }
  return out;
}

// Hamilton-Adams edge-directed green, then colour-difference interpolation for R/B.
function demosaicHA(f) {
  const g = new Float32Array(W * H);
  const at = (x, y) => f[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (bayerColor(x, y) === 1) { g[y * W + x] = f[y * W + x]; continue; }
    const p = at(x, y);
    const dh = Math.abs(at(x - 1, y) - at(x + 1, y)) + Math.abs(2 * p - at(x - 2, y) - at(x + 2, y));
    const dv = Math.abs(at(x, y - 1) - at(x, y + 1)) + Math.abs(2 * p - at(x, y - 2) - at(x, y + 2));
    const gh = (at(x - 1, y) + at(x + 1, y)) / 2 + (2 * p - at(x - 2, y) - at(x + 2, y)) / 4;
    const gv = (at(x, y - 1) + at(x, y + 1)) / 2 + (2 * p - at(x, y - 2) - at(x, y + 2)) / 4;
    g[y * W + x] = dh < dv ? gh : dv < dh ? gv : (gh + gv) / 2;
  }
  const out = new Float32Array(W * H * 3);
  for (const ch of [0, 2]) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        if (bayerColor(xx, yy) === ch) { s += f[yy * W + xx] - g[yy * W + xx]; n++; }
      }
      out[(y * W + x) * 3 + ch] = g[y * W + x] + s / n;
    }
  }
  for (let i = 0; i < W * H; i++) out[i * 3 + 1] = g[i];
  return out;
}

function bilateral(rgb, strength) {
  const out = new Float32Array(rgb.length), sig = 0.01 + 0.06 * strength, inv = 1 / (2 * sig * sig);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ci = (y * W + x) * 3, yc = 0.3 * rgb[ci] + 0.6 * rgb[ci + 1] + 0.1 * rgb[ci + 2];
    let a0 = 0, a1 = 0, a2 = 0, ws = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.min(W - 1, Math.max(0, x + dx)), yy = Math.min(H - 1, Math.max(0, y + dy)), j = (yy * W + xx) * 3;
      const yj = 0.3 * rgb[j] + 0.6 * rgb[j + 1] + 0.1 * rgb[j + 2], d = yj - yc;
      const w = (dx || dy ? 0.7 : 1) * Math.exp(-d * d * inv);
      a0 += w * rgb[j]; a1 += w * rgb[j + 1]; a2 += w * rgb[j + 2]; ws += w;
    }
    out[ci] = a0 / ws; out[ci + 1] = a1 / ws; out[ci + 2] = a2 / ws;
  }
  return out;
}

export const meanPatch = (lin, i, shrink = 6) => {
  const r = patchRect(i), s = [0, 0, 0]; let n = 0;
  for (let y = r.y + shrink; y < r.y + r.h - shrink; y++) for (let x = r.x + shrink; x < r.x + r.w - shrink; x++) { for (let c = 0; c < 3; c++) s[c] += lin[(y * W + x) * 3 + c]; n++; }
  return s.map((v) => v / n);
};

/** Least-squares 3x3 CCM from ColorChecker patches (rows normalised to sum 1 to keep white balance). */
export function calibrateCCM(preCCMFrames) {
  const n = preCCMFrames.length, meas = [], ref = [];
  for (let i = 0; i < 24; i++) {
    const m = [0, 0, 0]; for (const fr of preCCMFrames) { const p = meanPatch(fr, i); for (let c = 0; c < 3; c++) m[c] += p[c] / n; }
    meas.push(m); ref.push(CC_SRGB[i].map(srgb2lin));
  }
  let sm = 0, sr = 0; for (let i = 18; i < 24; i++) { sm += meas[i][1]; sr += ref[i][1]; }
  const k = sm / sr;
  const ata = [[0,0,0],[0,0,0],[0,0,0]];
  for (const m of meas) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) ata[a][b] += m[a] * m[b];
  const inv = inv3(ata), out = [];
  for (let c = 0; c < 3; c++) {
    const atb = [0, 0, 0]; for (let i = 0; i < 24; i++) for (let a = 0; a < 3; a++) atb[a] += meas[i][a] * ref[i][c] * k;
    const row = [0, 1, 2].map((a) => inv[a][0] * atb[0] + inv[a][1] * atb[1] + inv[a][2] * atb[2]);
    const s = row[0] + row[1] + row[2]; out.push(...row.map((v) => v / s));
  }
  return out;
}
function inv3(m) {
  const [[a,b,c],[d,e,f],[g,h,i]] = m, A = e*i-f*h, B = -(d*i-f*g), C = d*h-e*g, det = a*A + b*B + c*C;
  return [[A, -(b*i-c*h), b*f-c*e],[B, a*i-c*g, -(a*f-c*d)],[C, -(a*h-b*g), a*e-b*d]].map((r) => r.map((v) => v / det));
}
