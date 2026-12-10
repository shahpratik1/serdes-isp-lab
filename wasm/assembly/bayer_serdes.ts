import {
  M_BW_OVERRUN_FLAG,
  M_CRC_ERROR_COUNT,
  M_DMA_FREE_DEPTH,
  M_ECC_CORRECTED_COUNT,
  M_FRAME_DROPPED_FLAG,
  M_LINK_CAPACITY_MBPS,
  M_LINK_EFFECTIVE_MBPS,
  M_LOCK_LOST_FLAG,
  M_LOCK_RECOVERY_FRAMES,
  M_PACKET_DROPS_COUNT,
  M_STAGE_DMA_MS,
  M_STAGE_IMAGER_MS,
  M_STAGE_SERDES_MS,
  M_VSYNC_JITTER_MS,
  P_ANALOG_GAIN_DB,
  P_BLC_OFFSET,
  P_BURST_ERROR_RATE,
  P_DMA_QUEUE_DEPTH,
  P_DYNAMIC_RANGE_DB,
  P_ECC_CAPABLE,
  P_EXPOSURE_MS,
  P_HDR_MODE,
  P_HOLD_LAST_ON_DROP,
  P_LOCK_LOSS_PROB,
  P_PACKET_DROP_PROB,
  P_RAW_BIT_DEPTH,
  P_READ_NOISE_E,
  P_REQ_LINK_MBPS,
  P_SCENE_ID,
  P_SEED,
  P_SERDES_BER_EXP,
  P_SERDES_CAP_MBPS,
  P_SHOT_NOISE_FACTOR,
  P_TIMING_JITTER_MS,
  P_USE_UPLOADED_BAYER,
  bayerRaw,
  bayerRx,
  metricsScratch,
  paramScratch,
  prevLuma,
  rowErrorFlags,
} from './arena';
import { RngState, clampF32 } from './prng';

let lockRecoveryCounter: i32 = 0;
const frameRng = new RngState(1337);

export function resetSerdesState(): void {
  lockRecoveryCounter = 0;
}

@inline
function copyRowFromRaw(y: i32, width: i32, maxAdc: f32, hdrHeadroom: f32): void {
  for (let x: i32 = 0; x < width; x++) {
    const idx: i32 = y * width + x;
    const v: f32 = (f32(unchecked(bayerRaw[idx])) / maxAdc) * hdrHeadroom;
    unchecked((bayerRx[idx] = v));
  }
}

function sampleSceneLinear(
  nx: f32,
  ny: f32,
  sceneId: i32,
  seq: i32
): StaticArray<f32> {
  // Returns [r, g, b] in HDR linear units (approx 0.002..6.5) via reused temp array
  const drift: f32 = Mathf.sin(f32(seq) * 0.12) * 0.015;
  let r: f32 = 0.05;
  let g: f32 = 0.055;
  let b: f32 = 0.065;

  const dxCar: f32 = nx - (0.5 + drift);
  const dyCar: f32 = ny - 0.56;
  const distTailLeft: f32 = (nx - (0.43 + drift)) * (nx - (0.43 + drift)) + (ny - 0.55) * (ny - 0.55);
  const distTailRight: f32 = (nx - (0.57 + drift)) * (nx - (0.57 + drift)) + (ny - 0.55) * (ny - 0.55);
  const inLeadCar: bool = Mathf.abs(dxCar) < 0.095 && dyCar > -0.09 && dyCar < 0.06;

  // Perspective road corridor
  const roadHalf: f32 = 0.08 + (ny - 0.48) * 0.85;
  const onRoad: bool = ny > 0.48 && Mathf.abs(nx - 0.5) < roadHalf;
  const onLaneDash: bool =
    onRoad &&
    Mathf.abs(nx - 0.5) < 0.012 * (0.4 + (ny - 0.48) * 2.2) &&
    ((i32((ny - 0.48) * 40.0 + f32(seq) * 0.25) & 1) == 0);
  const onSideLine: bool =
    onRoad && Mathf.abs(Mathf.abs(nx - 0.5) - roadHalf * 0.88) < 0.01;

  // Roadside VRU / Pedestrian silhouette on right shoulder
  const pedX: f32 = nx - (0.76 - drift * 0.6);
  const pedY: f32 = ny - 0.54;
  const inPed: bool = Mathf.abs(pedX) < 0.022 && pedY > -0.11 && pedY < 0.1;

  // Resolution / slanted-edge test target on upper right gantry
  const inSignBox: bool = nx > 0.68 && nx < 0.86 && ny > 0.14 && ny < 0.28;

  if (sceneId == 0) {
    // Tunnel Exit HDR: very dark shadowed tunnel surround + blinding 5.5x solar portal
    r = 0.018;
    g = 0.02;
    b = 0.024;
    if (onRoad) {
      r = 0.04;
      g = 0.043;
      b = 0.048;
    }
    const portalDx: f32 = (nx - 0.5) / 0.27;
    const portalDy: f32 = (ny - 0.44) / 0.29;
    const portalD2: f32 = portalDx * portalDx + portalDy * portalDy;
    if (portalD2 < 1.0 && ny < 0.58) {
      const glow: f32 = 3.8 + (1.0 - portalD2) * 3.2;
      r = glow * 1.04;
      g = glow * 0.99;
      b = glow * 0.88;
      if (nx > 0.46 && nx < 0.54 && ny > 0.24 && ny < 0.34) {
        // Overhead sign in highlight portal (tests LTM / HDR clipping preservation)
        r *= 0.36;
        g *= 0.55;
        b *= 0.82;
      }
    } else if (ny < 0.48) {
      // Concrete ribs inside tunnel ceiling
      const stripe: f32 = ((i32(ny * 36.0) & 1) == 0) ? 1.4 : 0.7;
      r *= stripe;
      g *= stripe;
      b *= stripe;
    }
  } else if (sceneId == 1) {
    // Night Rain: deep shadow asphalt, wet reflections & blinding opposing headlights
    r = 0.012;
    g = 0.015;
    b = 0.022;
    if (onRoad) {
      r = 0.022;
      g = 0.026;
      b = 0.036;
    }
    const head1: f32 = (nx - 0.28) * (nx - 0.28) + (ny - 0.45) * (ny - 0.45);
    const head2: f32 = (nx - 0.35) * (nx - 0.35) + (ny - 0.45) * (ny - 0.45);
    const glare: f32 = 0.008 / (head1 + 0.0018) + 0.008 / (head2 + 0.0018);
    r += glare * 1.08;
    g += glare * 1.02;
    b += glare * 0.9;
    if (ny > 0.56 && (Mathf.abs(nx - 0.28) < 0.05 || Mathf.abs(nx - 0.35) < 0.05)) {
      const wetRefl: f32 = 0.22 * (0.4 + 0.6 * Mathf.abs(Mathf.sin(ny * 90.0)));
      r += wetRefl;
      g += wetRefl * 0.95;
      b += wetRefl * 0.85;
    }
  } else if (sceneId == 2) {
    // Urban Crosswalk: daylight cityscape with zebra crosswalk & high-frequency MTF chart
    if (ny < 0.48) {
      r = 0.32;
      g = 0.48;
      b = 0.78;
      if (nx < 0.28 && ny > 0.15) {
        r = 0.24;
        g = 0.26;
        b = 0.3;
      }
    } else {
      r = onRoad ? 0.16 : 0.22;
      g = onRoad ? 0.17 : 0.24;
      b = onRoad ? 0.19 : 0.25;
      if (onRoad && ny > 0.68 && ny < 0.86) {
        const zebra: i32 = i32((nx - 0.2) * 28.0);
        if ((zebra & 1) == 0) {
          r = 0.86;
          g = 0.88;
          b = 0.9;
        }
      }
    }
  } else {
    // Highway Glare: low sun disc + warm shadow asphalt
    if (ny < 0.48) {
      r = 0.48;
      g = 0.44;
      b = 0.56;
      const sunD2: f32 = (nx - 0.24) * (nx - 0.24) + (ny - 0.22) * (ny - 0.22);
      const sun: f32 = 0.055 / (sunD2 + 0.008);
      r += sun * 1.25;
      g += sun * 0.92;
      b += sun * 0.55;
    } else {
      r = onRoad ? 0.12 : 0.16;
      g = onRoad ? 0.125 : 0.18;
      b = onRoad ? 0.13 : 0.15;
    }
  }

  if (onLaneDash) {
    r = sceneId == 1 ? 0.65 : 1.15;
    g = sceneId == 1 ? 0.62 : 1.12;
    b = sceneId == 1 ? 0.45 : 0.95;
  }
  if (onSideLine) {
    r = 0.85;
    g = 0.72;
    b = 0.24;
  }

  if (inLeadCar) {
    r = 0.085;
    g = 0.095;
    b = 0.12;
    if (dyCar < -0.025 && Mathf.abs(dxCar) < 0.065) {
      r = 0.16;
      g = 0.22;
      b = 0.28;
    }
    if (distTailLeft < 0.00045 || distTailRight < 0.00045) {
      r = 2.6;
      g = 0.18;
      b = 0.14;
    }
  }

  if (inPed) {
    r = pedY < -0.04 ? 0.22 : 0.12;
    g = pedY < -0.04 ? 0.17 : 0.28;
    b = pedY < -0.04 ? 0.14 : 0.42;
  }

  if (inSignBox) {
    // High-contrast slanted checkerboard / Siemens bar for MTF50 measurement
    const sx: f32 = (nx - 0.68) * 45.0;
    const sy: f32 = (ny - 0.14) * 35.0;
    const bar: i32 = i32(sx + sy * 0.28);
    if ((bar & 1) == 0) {
      r = 0.92;
      g = 0.92;
      b = 0.92;
    } else {
      r = 0.04;
      g = 0.04;
      b = 0.04;
    }
  }

  // Calibration neutral patch + RGB swatches bottom-left (for AWB Delta-E verification)
  if (nx > 0.04 && nx < 0.16 && ny > 0.82 && ny < 0.93) {
    if (nx < 0.08) {
      r = 0.48;
      g = 0.16;
      b = 0.15;
    } else if (nx < 0.12) {
      r = 0.18;
      g = 0.48;
      b = 0.2;
    } else {
      r = 0.38;
      g = 0.38;
      b = 0.38;
    }
  }

  sceneSample[0] = r;
  sceneSample[1] = g;
  sceneSample[2] = b;
  return sceneSample;
}

const sceneSample = new StaticArray<f32>(3);

export function runImagerAndSerdesStage(width: i32, height: i32, seq: i32): void {
  const sceneId: i32 = i32(paramScratch[P_SCENE_ID]);
  const baseSeed: u32 = u32(paramScratch[P_SEED]);
  frameRng.reseed((baseSeed ^ u32(seq * 2654435761)) >>> 0);

  const bitDepth: i32 = i32(clampF32(paramScratch[P_RAW_BIT_DEPTH], 10.0, 16.0));
  const maxAdc: f32 = f32((1 << bitDepth) - 1);
  const hdrMode: i32 = i32(paramScratch[P_HDR_MODE]);
  const dynRangeDb: f32 = paramScratch[P_DYNAMIC_RANGE_DB];
  const exposureMs: f32 = paramScratch[P_EXPOSURE_MS];
  const gainDb: f32 = paramScratch[P_ANALOG_GAIN_DB];
  const readNoiseE: f32 = paramScratch[P_READ_NOISE_E];
  const shotFactor: f32 = paramScratch[P_SHOT_NOISE_FACTOR];
  const blcNorm: f32 = paramScratch[P_BLC_OFFSET];
  const useUploaded: bool = paramScratch[P_USE_UPLOADED_BAYER] >= 0.5;

  const gainLinear: f32 = Mathf.pow(10.0, gainDb / 20.0);
  const exposureScale: f32 = (exposureMs / 11.2) * gainLinear;
  const hdrHeadroom: f32 = hdrMode == 0 ? 1.0 : Mathf.pow(10.0, (dynRangeDb - 70.0) / 55.0);

  // Stage 1: Raw Bayer synthesis unless host supplied raw sensor buffer
  if (!useUploaded) {
    const invW: f32 = 1.0 / f32(width);
    const invH: f32 = 1.0 / f32(height);
    for (let y: i32 = 0; y < height; y++) {
      const ny: f32 = (f32(y) + 0.5) * invH;
      const dy: f32 = ny - 0.5;
      const yOdd: i32 = y & 1;
      for (let x: i32 = 0; x < width; x++) {
        const nx: f32 = (f32(x) + 0.5) * invW;
        const dx: f32 = nx - 0.5;
        const r2: f32 = clampF32((dx * dx + dy * dy) * 2.0, 0.0, 1.0);
        const vig: f32 = 1.0 - 0.28 * r2;

        sampleSceneLinear(nx, ny, sceneId, seq);
        const phase: i32 = (yOdd << 1) | (x & 1);
        let sig: f32 = sceneSample[1]; // G at phase 1 or 2
        if (phase == 0) sig = sceneSample[0]; // R
        else if (phase == 3) sig = sceneSample[2]; // B

        // Apply lens vignetting, exposure, HDR sensor compression, read + Poisson shot noise
        let rad: f32 = sig * vig * exposureScale;
        if (hdrMode == 0) {
          rad = clampF32(rad, 0.0, 1.0);
        } else {
          // Companded HDR response mapping wide linear stops into normalized range
          const comp: f32 = rad / (1.0 + rad / (hdrHeadroom * 1.45));
          rad = clampF32(comp, 0.0, hdrHeadroom);
        }

        const normSig: f32 = rad / hdrHeadroom;
        const shotSigma: f32 =
          shotFactor * Mathf.sqrt(clampF32(normSig, 0.0, 1.0) * gainLinear) * 0.012;
        const readSigma: f32 = (readNoiseE / 120.0) * gainLinear * 0.008;
        const noisy: f32 =
          normSig + blcNorm + frameRng.nextSignedF32() * (shotSigma + readSigma);
        const adc: i32 = i32(clampF32(noisy, 0.0, 1.0) * maxAdc);
        unchecked((bayerRaw[y * width + x] = u16(adc)));
      }
    }
  }

  // Stage 2: SerDes PHY, Bandwidth, CRC/ECC, Packet Drop & Lock-Loss Simulator
  const serdesCap: f32 = Mathf.max(100.0, paramScratch[P_SERDES_CAP_MBPS]);
  const reqLink: f32 = Mathf.max(10.0, paramScratch[P_REQ_LINK_MBPS]);
  const berExp: f32 = paramScratch[P_SERDES_BER_EXP];
  const burstRate: f32 = clampF32(paramScratch[P_BURST_ERROR_RATE], 0.0, 1.0);
  const dropProb: f32 = clampF32(paramScratch[P_PACKET_DROP_PROB], 0.0, 1.0);
  const lockProb: f32 = clampF32(paramScratch[P_LOCK_LOSS_PROB], 0.0, 0.95);
  const jitterConfigMs: f32 = Mathf.max(0.0, paramScratch[P_TIMING_JITTER_MS]);
  const dmaDepth: f32 = Mathf.max(2.0, paramScratch[P_DMA_QUEUE_DEPTH]);
  const holdLast: bool = paramScratch[P_HOLD_LAST_ON_DROP] >= 0.5;
  const eccCapable: bool = paramScratch[P_ECC_CAPABLE] >= 0.5;

  const overrun: bool = reqLink > serdesCap;
  const effDropProb: f32 = clampF32(dropProb + (overrun ? 0.32 : 0.0), 0.0, 0.98);
  const berProb: f32 = Mathf.pow(10.0, clampF32(berExp, -10.0, -1.5));

  if (lockRecoveryCounter > 0) {
    lockRecoveryCounter -= 1;
  } else if (frameRng.nextF32() < lockProb) {
    lockRecoveryCounter = 2; // Typical 2-frame SerDes AEQ/PLL re-lock recovery
  }

  const lockLost: bool = lockRecoveryCounter > 0;
  let crcErrors: i32 = 0;
  let eccCorrected: i32 = 0;
  let packetDrops: i32 = 0;

  for (let y: i32 = 0; y < height; y++) {
    unchecked((rowErrorFlags[y] = 0));
    if (lockLost) {
      for (let x: i32 = 0; x < width; x++) {
        const idx: i32 = y * width + x;
        unchecked((bayerRx[idx] = blcNorm));
      }
      continue;
    }

    // Per-scanline CSI-2 long packet check
    const lineDropRoll: f32 = frameRng.nextF32();
    const lineDropped: bool = lineDropRoll < effDropProb * 0.28;
    const burstRoll: f32 = frameRng.nextF32();
    const hasBitNoise: bool =
      burstRoll < burstRate * 0.22 + berProb * 420.0 + (overrun ? 0.18 : 0.0);

    if (lineDropped) {
      packetDrops += 1;
      unchecked((rowErrorFlags[y] = 2));
      for (let x: i32 = 0; x < width; x++) {
        const idx: i32 = y * width + x;
        const held: f32 = holdLast && seq > 0 ? unchecked(prevLuma[idx]) : blcNorm;
        unchecked((bayerRx[idx] = held));
      }
      continue;
    }

    if (hasBitNoise) {
      if (eccCapable && burstRoll > burstRate * 0.14) {
        eccCorrected += 1;
        copyRowFromRaw(y, width, maxAdc, hdrHeadroom);
      } else {
        crcErrors += 1;
        unchecked((rowErrorFlags[y] = 1));
        const corruptStart: i32 = i32(frameRng.nextF32() * f32(width * 0.55));
        const corruptLen: i32 = 18 + i32(frameRng.nextF32() * f32(width * 0.35));
        for (let x: i32 = 0; x < width; x++) {
          const idx: i32 = y * width + x;
          let v: f32 = (f32(unchecked(bayerRaw[idx])) / maxAdc) * hdrHeadroom;
          if (x >= corruptStart && x < corruptStart + corruptLen) {
            v = ((x & 1) == 0 ? 0.88 : 0.08) * hdrHeadroom;
          }
          unchecked((bayerRx[idx] = v));
        }
      }
    } else {
      copyRowFromRaw(y, width, maxAdc, hdrHeadroom);
    }
  }

  const frameDropped: bool =
    lockLost || frameRng.nextF32() < effDropProb * 0.35 || packetDrops > height / 4;

  // Timing jitter, DMA starvation & stage latency budget telemetry
  const vsyncJitter: f32 =
    jitterConfigMs * (0.45 + 0.9 * frameRng.nextF32()) + (overrun ? 2.4 : 0.0);
  const dmaPressure: f32 = clampF32(vsyncJitter / 4.2 + (frameDropped ? 2.0 : 0.0), 0.0, dmaDepth);
  const dmaFree: i32 = i32(Mathf.max(0.0, Mathf.floor(dmaDepth - 2.0 - dmaPressure)));

  const stageImagerMs: f32 = exposureMs * 0.45 + (hdrMode > 0 ? 2.2 : 0.6);
  const stageSerdesMs: f32 =
    0.85 + (reqLink / serdesCap) * 1.4 + f32(crcErrors) * 0.14 + (lockLost ? 14.0 : 0.0);
  const stageDmaMs: f32 = 1.4 + vsyncJitter + (dmaFree <= 1 ? 6.5 : 0.0);

  metricsScratch[M_LINK_EFFECTIVE_MBPS] = reqLink;
  metricsScratch[M_LINK_CAPACITY_MBPS] = serdesCap;
  metricsScratch[M_CRC_ERROR_COUNT] = f32(crcErrors);
  metricsScratch[M_ECC_CORRECTED_COUNT] = f32(eccCorrected);
  metricsScratch[M_PACKET_DROPS_COUNT] = f32(packetDrops);
  metricsScratch[M_LOCK_LOST_FLAG] = lockLost ? 1.0 : 0.0;
  metricsScratch[M_LOCK_RECOVERY_FRAMES] = f32(lockRecoveryCounter);
  metricsScratch[M_FRAME_DROPPED_FLAG] = frameDropped ? 1.0 : 0.0;
  metricsScratch[M_VSYNC_JITTER_MS] = vsyncJitter;
  metricsScratch[M_DMA_FREE_DEPTH] = f32(dmaFree);
  metricsScratch[M_STAGE_IMAGER_MS] = stageImagerMs;
  metricsScratch[M_STAGE_SERDES_MS] = stageSerdesMs;
  metricsScratch[M_STAGE_DMA_MS] = stageDmaMs;
  metricsScratch[M_BW_OVERRUN_FLAG] = overrun ? 1.0 : 0.0;
}
