// Synthetic scene + RGGB raw sensor model (lens blur, vignetting, crosstalk, shot/read noise,
// black level, defective pixels, 12-bit ADC). Everything is deterministic given the seed.
import { makeRng } from './rng.js';

export const W = 320, H = 240;
export const BLACK = 256, MAXV = 4095, FWC = 6000; // 12-bit, electrons at full well

// X-Rite ColorChecker (approx. sRGB values), row-major 6x4
export const CC_SRGB = [
  [115,82,68],[194,150,130],[98,122,157],[87,108,67],[133,128,177],[103,189,170],
  [214,126,44],[80,91,166],[193,90,99],[94,60,108],[157,188,64],[224,163,46],
  [56,61,150],[70,148,73],[175,54,60],[231,199,31],[187,86,149],[8,133,161],
  [243,243,242],[200,200,200],[160,160,160],[122,122,121],[85,85,85],[52,52,52],
];
export const CC_NAMES = ['Dark skin','Light skin','Blue sky','Foliage','Blue flower','Bluish green',
  'Orange','Purplish blue','Moderate red','Purple','Yellow green','Orange yellow',
  'Blue','Green','Red','Yellow','Magenta','Cyan','White','Neutral 8','Neutral 6.5','Neutral 5','Neutral 3.5','Black'];
export const PATCH = { size: 30, pitch: 33, x0: 8, y0: 8 };
export const patchRect = (i) => ({
  x: PATCH.x0 + (i % 6) * PATCH.pitch, y: PATCH.y0 + Math.floor(i / 6) * PATCH.pitch, w: PATCH.size, h: PATCH.size,
});
export const EDGE = { x0: 216, y0: 8, x1: 312, y1: 104, cx: 264, cy: 56, theta: (5 * Math.PI) / 180 };
export const RAMP = { x0: 8, x1: 312, y0: 150, y1: 190 };
export const CHIRP = { x0: 8, x1: 312, y0: 200, y1: 232 };

export const ILLUMINANTS = { D65: [1, 1, 1], A: [1.35, 1, 0.52], CWF: [1.1, 1, 0.75] };
// Sensor spectral response / crosstalk (what the CCM has to undo)
export const SENSOR_M = [[0.85, 0.12, 0.03], [0.10, 0.80, 0.10], [0.03, 0.15, 0.82]];
export const VIG_K = [0.50, 0.45, 0.40]; // per-channel radial falloff

export const srgb2lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
export const bayerColor = (x, y) => (y & 1) ? ((x & 1) ? 2 : 1) : ((x & 1) ? 1 : 0); // RGGB: 0=R 1=G 2=B

function gaussBlur(img, w, h, ch, sigma) {
  if (sigma <= 0.01) return img;
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1); let s = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(img.length), out = new Float32Array(img.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) {
    let a = 0;
    for (let i = -r; i <= r; i++) a += img[(y * w + Math.min(w - 1, Math.max(0, x + i))) * ch + c] * k[i + r];
    tmp[(y * w + x) * ch + c] = a;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) {
    let a = 0;
    for (let i = -r; i <= r; i++) a += tmp[(Math.min(h - 1, Math.max(0, y + i)) * w + x) * ch + c] * k[i + r];
    out[(y * w + x) * ch + c] = a;
  }
  return out;
}

const sceneCache = new Map();
/** Linear-RGB scene radiance (before sensor). Cached by key. */
export function renderScene({ illum = 'D65', testPattern = 0, blur = 0.7 } = {}) {
  const key = `${illum}|${testPattern}|${blur}`;
  if (sceneCache.has(key)) return sceneCache.get(key);
  const il = ILLUMINANTS[illum] || ILLUMINANTS.D65;
  const img = new Float32Array(W * H * 3);
  const put = (x, y, r, g, b) => { const i = (y * W + x) * 3; img[i] = r * il[0]; img[i + 1] = g * il[1]; img[i + 2] = b * il[2]; };
  if (testPattern === 2) { // colour bars (sensor test pattern)
    const bars = [[1,1,1],[1,1,0],[0,1,1],[0,1,0],[1,0,1],[1,0,0],[0,0,1],[0,0,0]];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const b = bars[Math.floor((x / W) * 8)]; put(x, y, 0.8 * b[0] + 0.01, 0.8 * b[1] + 0.01, 0.8 * b[2] + 0.01); }
  } else {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, 0.18, 0.18, 0.18);
    for (let i = 0; i < 24; i++) {
      const r = patchRect(i), c = CC_SRGB[i].map(srgb2lin);
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) put(x, y, c[0], c[1], c[2]);
    }
    const c = Math.cos(EDGE.theta), s = Math.sin(EDGE.theta);
    for (let y = EDGE.y0; y < EDGE.y1; y++) for (let x = EDGE.x0; x < EDGE.x1; x++) {
      const u = (x + 0.5 - EDGE.cx) * c - (y + 0.5 - EDGE.cy) * s;
      const cov = Math.min(1, Math.max(0, u + 0.5));
      const v = 0.05 + 0.75 * cov; put(x, y, v, v, v);
    }
    for (let y = RAMP.y0; y < RAMP.y1; y++) for (let x = RAMP.x0; x < RAMP.x1; x++) {
      const t = (x - RAMP.x0) / (RAMP.x1 - RAMP.x0); const v = 0.002 * Math.pow(4000, t); put(x, y, v, v, v);
    }
    const L = CHIRP.x1 - CHIRP.x0, f0 = 1 / 16, f1 = 0.45;
    for (let y = CHIRP.y0; y < CHIRP.y1; y++) for (let x = CHIRP.x0; x < CHIRP.x1; x++) {
      const xp = x - CHIRP.x0, ph = f0 * xp + ((f1 - f0) * xp * xp) / (2 * L);
      const v = 0.4 + 0.35 * Math.sin(2 * Math.PI * ph); put(x, y, v, v, v);
    }
  }
  const out = gaussBlur(img, W, H, 3, blur);
  sceneCache.set(key, out);
  return out;
}

let defectMap = null;
function getDefects() {
  if (defectMap) return defectMap;
  const rng = makeRng(777); defectMap = [];
  const n = Math.round(W * H * 0.0025);
  for (let i = 0; i < n; i++) defectMap.push({ idx: Math.floor(rng.next() * W * H), type: rng.next() < 0.5 ? 'hot' : 'dead' });
  return defectMap;
}
export const countDefects = () => getDefects().length;

export const DEFAULT_SENSOR = {
  illum: 'D65', brightness: 1.0, exposure: 1.0, gain: 1.0, blur: 0.7,
  noise: true, defects: true, testPattern: 0, tempC: 40, smudge: 0, seed: 1,
};

let smudgeCache = null;
/** Capture one raw RGGB frame (Uint16, 12-bit incl. black level). */
export function capture(p = {}) {
  const P = { ...DEFAULT_SENSOR, ...p };
  const scene = renderScene({ illum: P.illum, testPattern: P.testPattern, blur: P.blur });
  let blurred = null;
  if (P.smudge > 0) { smudgeCache = smudgeCache || gaussBlur(scene, W, H, 3, 7); blurred = smudgeCache; }
  const rng = makeRng(P.seed * 9973 + 13);
  const raw = new Uint16Array(W * H);
  const cx = (W - 1) / 2, cy = (H - 1) / 2, rn2 = cx * cx + cy * cy;
  const dark = 4 * Math.pow(2, (P.tempC - 25) / 7); // dark-current electrons, doubles every 7 degC
  const adc = (MAXV - BLACK) / FWC;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, c = bayerColor(x, y), m = SENSOR_M[c];
    let r = scene[i * 3], g = scene[i * 3 + 1], b = scene[i * 3 + 2];
    if (blurred) { // lens blockage: circular smudge, blurred and attenuated
      const dx = x - 230, dy = y - 170, d = Math.sqrt(dx * dx + dy * dy);
      const a = P.smudge * Math.max(0, Math.min(1, (70 - d) / 20));
      if (a > 0) { r = r * (1 - a) + blurred[i * 3] * 0.35 * a; g = g * (1 - a) + blurred[i * 3 + 1] * 0.35 * a; b = b * (1 - a) + blurred[i * 3 + 2] * 0.35 * a; }
    }
    const rr = (x - cx) * (x - cx) + (y - cy) * (y - cy);
    const vig = Math.max(0.05, 1 - (VIG_K[c] * rr) / rn2);
    let e = (m[0] * r + m[1] * g + m[2] * b) * P.brightness * P.exposure * FWC * vig + dark;
    if (P.noise) e += Math.sqrt(Math.max(e, 0)) * rng.gauss() + 4 * rng.gauss();
    raw[i] = Math.max(0, Math.min(MAXV, Math.round(BLACK + e * adc * P.gain)));
  }
  if (P.defects) for (const d of getDefects()) raw[d.idx] = d.type === 'hot' ? MAXV : BLACK;
  return raw;
}
