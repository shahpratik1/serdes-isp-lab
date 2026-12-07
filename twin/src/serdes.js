// Simulated serial camera link (GMSL/FPD-Link style): line packets with VC, frame/line counters and CRC16.
import { W, H } from './sensor.js';

export function crc16ccitt(data, crc = 0xffff) { // CRC-16/CCITT-FALSE; check("123456789") = 0x29B1
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i] << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
const u16bytes = (arr) => { const o = new Uint8Array(arr.length * 2); for (let i = 0; i < arr.length; i++) { o[2 * i] = arr[i] & 255; o[2 * i + 1] = arr[i] >> 8; } return o; };

/** Serializer: raw frame -> line packets with per-line CRC (computed before the channel). */
export function serialize(raw, frameCounter, vc = 0) {
  const lines = [];
  for (let y = 0; y < H; y++) {
    const payload = raw.slice(y * W, (y + 1) * W);
    lines.push({ vc, dt: 0x2c, fc: frameCounter & 0xffff, ln: y, payload, crc: crc16ccitt(u16bytes(payload)) });
  }
  return lines;
}

/** Channel impairments applied to a transmitted frame. */
export function channel(lines, { bitErrorLines = 0, rng }) {
  const out = lines.map((l) => ({ ...l, payload: Uint16Array.from(l.payload) }));
  for (let k = 0; k < bitErrorLines; k++) {
    const l = out[Math.floor(rng.next() * out.length)], px = Math.floor(rng.next() * W);
    l.payload[px] ^= 1 << Math.floor(rng.next() * 12);
  }
  return out;
}

/** Deserializer: verify CRC, line order and frame counter continuity. */
export function deserialize(lines, expectedFc) {
  let crcErrors = 0, lineGaps = 0; const raw = new Uint16Array(W * H);
  lines.forEach((l, y) => {
    if (crc16ccitt(u16bytes(l.payload)) !== l.crc) crcErrors++;
    if (l.ln !== y) lineGaps++;
    raw.set(l.payload, y * W);
  });
  const fc = lines[0].fc;
  return { raw, fc, crcErrors, lineGaps, fcGap: expectedFc === null ? 0 : (fc - expectedFc) & 0xffff };
}

// Illustrative I2C register map in the style of a Sony IMX219 (simplified; not a datasheet reproduction).
export const REGS = {
  0x0000: { name: 'MODEL_ID_H', ro: true, v: 0x02 }, 0x0001: { name: 'MODEL_ID_L', ro: true, v: 0x19 },
  0x0157: { name: 'ANA_GAIN', v: 0 }, 0x015a: { name: 'COARSE_INT_H', v: 0x03 }, 0x015b: { name: 'COARSE_INT_L', v: 0xe8 },
  0x0600: { name: 'TEST_PATTERN_H', v: 0 }, 0x0601: { name: 'TEST_PATTERN_L', v: 0 },
};
export const gainFromReg = (v) => 256 / (256 - Math.min(232, v)); // IMX219-style analogue gain law
export const expFromRegs = (h, l) => ((h << 8) | l) / 1000;     // integration time units -> relative exposure (1.0 at 1000)
export const SERDES_FAMILIES = [
  { name: 'GMSL2 / GMSL3', vendor: 'Analog Devices (Maxim)', fwd: '3 / 6 Gbps', back: '187.5 Mbps (GMSL2)', medium: 'Coax / STP', i2c: 'Tunnelled over back channel', diag: 'Link lock, line-fault, CRC/ECC error counters, ASIL-capable video-path checks', note: 'Widely used in ADAS cameras' },
  { name: 'FPD-Link III / IV', vendor: 'Texas Instruments', fwd: '4.2 / up to 13.5 Gbps', back: 'Bidirectional control channel', medium: 'Coax / STP', i2c: 'Tunnelled (I2C pass-through)', diag: 'Lock/link status, CRC counters, built-in pattern generator, cable diagnostics', note: 'DS90UB9xx family, Linux support' },
  { name: 'ASA Motion Link (ASA-ML)', vendor: 'ASA Alliance (open standard)', fwd: 'up to 16 Gbps (Gen2: 32)', back: 'Control/uplink in band', medium: 'Coax / STP', i2c: 'Standardised remote register access', diag: 'Standardised, multi-vendor interop, built-in security and safety (e2e protection) concepts', note: 'IEEE-style vendor-neutral successor' },
];
