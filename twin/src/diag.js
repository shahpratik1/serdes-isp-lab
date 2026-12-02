// Diagnostics: image-health checks + UDS-style DTC state machine (fault detection counter, confirm, heal).
import { W, H } from './sensor.js';

export const DTC_DEFS = {
  LNK_LOCK: { code: 'C1A001', name: 'Serial link: lock lost', asil: 'ASIL B' },
  LNK_CRC: { code: 'C1A002', name: 'Serial link: line CRC errors', asil: 'ASIL B' },
  SEQ_GAP: { code: 'C1A003', name: 'Frame counter gap (dropped frames)', asil: 'ASIL B' },
  IMG_FREEZE: { code: 'C1A010', name: 'Frozen image', asil: 'ASIL B' },
  IMG_BLACK: { code: 'C1A011', name: 'Black image', asil: 'ASIL B' },
  IMG_SAT: { code: 'C1A012', name: 'Saturated image', asil: 'QM' },
  IMG_BLUR: { code: 'C1A013', name: 'Blur / lens blockage', asil: 'ASIL A' },
  SNS_TEMP: { code: 'C1A020', name: 'Sensor over-temperature', asil: 'QM' },
};

/** Per-frame image statistics from the final 8-bit RGBA output. */
export function imageHealth(rgba, prevLuma) {
  const n = W * H, luma = new Uint8Array(n); let sum = 0, sat = 0;
  for (let i = 0; i < n; i++) { const y = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8; luma[i] = y; sum += y; if (y > 250) sat++; }
  // Laplacian variance inside the blockage-prone lower-right region (sharpness proxy)
  let ls = 0, ls2 = 0, ln = 0;
  for (let y = 152; y < 188; y += 1) for (let x = 190; x < 280; x += 1) {
    const i = y * W + x, l = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - W] - luma[i + W]; ls += l; ls2 += l * l; ln++;
  }
  const lapVar = ls2 / ln - (ls / ln) ** 2;
  let diff = 0; if (prevLuma) for (let i = 0; i < n; i += 3) diff += Math.abs(luma[i] - prevLuma[i]);
  return { luma, mean: sum / n, satFrac: sat / n, lapVar, diff: prevLuma ? diff / (n / 3) : 99 };
}

/** Frame-level fail conditions -> raw fail flags per DTC. */
export function evaluateFrame({ health, link, tempC, blurRef }) {
  return {
    LNK_LOCK: !!link.lost,
    LNK_CRC: link.crcErrors > 0,
    SEQ_GAP: link.fcGap !== 0,
    IMG_FREEZE: health.diff < 0.05,
    IMG_BLACK: health.mean < 8,
    IMG_SAT: health.satFrac > 0.35,
    IMG_BLUR: health.lapVar < blurRef * 0.35,
    SNS_TEMP: tempC > 105,
  };
}

/** UDS-like debouncing: fault detection counter +step on fail, -1 on pass; confirmed at +limit, healed at 0. */
export class DtcManager {
  constructor({ limit = 6, step = 2 } = {}) { this.limit = limit; this.step = step; this.st = {}; this.log = []; }
  update(frame, flags) {
    for (const k of Object.keys(DTC_DEFS)) {
      const s = (this.st[k] ||= { fdc: 0, confirmed: false, pending: false, first: null, confirmedAt: null, healedAt: null, count: 0 });
      if (flags[k]) {
        s.fdc = Math.min(this.limit + 4, s.fdc + this.step);
        if (!s.pending) { s.pending = true; if (s.first === null) s.first = frame; s.count++; this.log.push({ frame, key: k, event: 'pending' }); }
        if (s.fdc >= this.limit && !s.confirmed) { s.confirmed = true; s.confirmedAt = frame; s.healedAt = null; this.log.push({ frame, key: k, event: 'confirmed' }); }
      } else {
        s.fdc = Math.max(0, s.fdc - 1);
        if (s.fdc === 0 && s.pending) { s.pending = false; if (s.confirmed) { s.healedAt = frame; this.log.push({ frame, key: k, event: 'healed' }); } else this.log.push({ frame, key: k, event: 'cleared' }); }
      }
    }
  }
  summary() { return Object.entries(this.st).filter(([, s]) => s.count > 0).map(([k, s]) => ({ key: k, ...DTC_DEFS[k], ...s })); }
}
