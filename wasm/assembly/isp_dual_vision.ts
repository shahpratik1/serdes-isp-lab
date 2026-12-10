import {
  M_AWB_DELTA_E,
  M_CRC_ERROR_COUNT,
  M_EDGE_MTF50,
  M_FRAME_DROPPED_FLAG,
  M_HUMAN_CLIP_PCT,
  M_HUMAN_HIST_START,
  M_LOCK_LOST_FLAG,
  M_MACHINE_CLIP_PCT,
  M_MACHINE_CONF_AVG,
  M_MACHINE_HIST_START,
  M_MACHINE_STABILITY_PCT,
  M_ROI_START,
  M_SHADOW_NOISE_DB,
  M_STAGE_DMA_MS,
  M_STAGE_DUAL_VISION_MS,
  M_STAGE_IMAGER_MS,
  M_STAGE_ISP_MS,
  M_STAGE_SERDES_MS,
  M_TOTAL_LATENCY_MS,
  M_VSYNC_JITTER_MS,
  P_AWB_B_GAIN,
  P_AWB_G_GAIN,
  P_AWB_R_GAIN,
  P_BLC_OFFSET,
  P_CCM_SATURATION,
  P_CCM_WARMTH,
  P_DEMOSAIC_MODE,
  P_DENOISE_SPATIAL,
  P_DENOISE_TEMPORAL,
  P_DYNAMIC_RANGE_DB,
  P_HIGHLIGHT_KNEE,
  P_HUMAN_GAMMA,
  P_LSC_STRENGTH,
  P_LTM_STRENGTH,
  P_MACHINE_EDGE_BOOST,
  P_MACHINE_GAMMA,
  P_MACHINE_HDR_PRESERVE,
  P_SHARPEN_STRENGTH,
  bayerRx,
  humanHistBins,
  humanOut,
  lumaWork,
  machineHistBins,
  machineOut,
  metricsScratch,
  paramScratch,
  prevLuma,
  prevRgb,
  rgbSmooth,
  rgbWork,
} from './arena';
import { clampF32, mixF32 } from './prng';

@inline
function pixIdx(x: i32, y: i32, width: i32, height: i32): i32 {
  const cx: i32 = x < 0 ? 0 : x >= width ? width - 1 : x;
  const cy: i32 = y < 0 ? 0 : y >= height ? height - 1 : y;
  return cy * width + cx;
}

export function runIspAndDualVisionStage(width: i32, height: i32, seq: i32): void {
  const pixelCount: i32 = width * height;
  const blc: f32 = paramScratch[P_BLC_OFFSET];
  const lscStrength: f32 = paramScratch[P_LSC_STRENGTH];
  const rGain: f32 = paramScratch[P_AWB_R_GAIN];
  const gGain: f32 = paramScratch[P_AWB_G_GAIN];
  const bGain: f32 = paramScratch[P_AWB_B_GAIN];
  const edgeAware: bool = paramScratch[P_DEMOSAIC_MODE] >= 0.5;
  const ccmSat: f32 = paramScratch[P_CCM_SATURATION];
  const ccmWarm: f32 = paramScratch[P_CCM_WARMTH];
  const denoiseSpatial: f32 = clampF32(paramScratch[P_DENOISE_SPATIAL], 0.0, 1.0);
  const denoiseTemporal: f32 = clampF32(paramScratch[P_DENOISE_TEMPORAL], 0.0, 0.92);
  const sharpen: f32 = clampF32(paramScratch[P_SHARPEN_STRENGTH], 0.0, 2.5);

  const ltmStrength: f32 = clampF32(paramScratch[P_LTM_STRENGTH], 0.0, 1.0);
  const knee: f32 = clampF32(paramScratch[P_HIGHLIGHT_KNEE], 0.2, 1.5);
  const humanInvGamma: f32 = 1.0 / clampF32(paramScratch[P_HUMAN_GAMMA], 1.0, 3.0);

  const machineHdr: f32 = clampF32(paramScratch[P_MACHINE_HDR_PRESERVE], 0.0, 1.0);
  const machineInvGamma: f32 = 1.0 / clampF32(paramScratch[P_MACHINE_GAMMA], 0.6, 2.2);
  const machineEdgeBoost: f32 = clampF32(paramScratch[P_MACHINE_EDGE_BOOST], 0.0, 1.5);
  const dynRangeDb: f32 = clampF32(paramScratch[P_DYNAMIC_RANGE_DB], 65.0, 145.0);
  const hdrMaxStops: f32 = Mathf.max(1.8, Mathf.pow(10.0, (dynRangeDb - 70.0) / 55.0));

  // 1. BLC + Radial LSC + AWB Gains on Bayer plane (saved back into prevLuma temporarily for neighborhood reads)
  const invW: f32 = 1.0 / f32(width);
  const invH: f32 = 1.0 / f32(height);
  for (let y: i32 = 0; y < height; y++) {
    const dy: f32 = (f32(y) + 0.5) * invH - 0.5;
    const yOdd: i32 = y & 1;
    for (let x: i32 = 0; x < width; x++) {
      const dx: f32 = (f32(x) + 0.5) * invW - 0.5;
      const r2: f32 = clampF32((dx * dx + dy * dy) * 2.0, 0.0, 1.0);
      const lscGain: f32 = 1.0 + 0.38 * lscStrength * r2;
      const phase: i32 = (yOdd << 1) | (x & 1);
      const awb: f32 = phase == 0 ? rGain : phase == 3 ? bGain : gGain;
      const idx: i32 = y * width + x;
      const rawRx: f32 = unchecked(bayerRx[idx]);
      unchecked((prevLuma[idx] = rawRx)); // Save pre-ISP raw Bayer sample for holdLastOnDrop
      const val: f32 = Mathf.max(0.0, rawRx - blc) * lscGain * awb;
      unchecked((bayerRx[idx] = val));
    }
  }

  // 2. Demosaic (Bilinear or Edge-Aware Gradient Interpolator) + 3x3 CCM
  const s: f32 = ccmSat;
  const invS: f32 = 1.0 - s;
  const c00: f32 = 0.299 * invS + s + ccmWarm * 0.22;
  const c01: f32 = 0.587 * invS - ccmWarm * 0.1;
  const c02: f32 = 0.114 * invS - ccmWarm * 0.12;
  const c10: f32 = 0.299 * invS - ccmWarm * 0.05;
  const c11: f32 = 0.587 * invS + s + ccmWarm * 0.05;
  const c12: f32 = 0.114 * invS;
  const c20: f32 = 0.299 * invS - ccmWarm * 0.15;
  const c21: f32 = 0.587 * invS - ccmWarm * 0.05;
  const c22: f32 = 0.114 * invS + s + ccmWarm * 0.2;

  for (let y: i32 = 0; y < height; y++) {
    const yOdd: i32 = y & 1;
    for (let x: i32 = 0; x < width; x++) {
      const idx: i32 = y * width + x;
      const phase: i32 = (yOdd << 1) | (x & 1);
      const cVal: f32 = unchecked(bayerRx[idx]);
      const left: f32 = unchecked(bayerRx[pixIdx(x - 1, y, width, height)]);
      const right: f32 = unchecked(bayerRx[pixIdx(x + 1, y, width, height)]);
      const up: f32 = unchecked(bayerRx[pixIdx(x, y - 1, width, height)]);
      const down: f32 = unchecked(bayerRx[pixIdx(x, y + 1, width, height)]);
      const tl: f32 = unchecked(bayerRx[pixIdx(x - 1, y - 1, width, height)]);
      const tr: f32 = unchecked(bayerRx[pixIdx(x + 1, y - 1, width, height)]);
      const bl: f32 = unchecked(bayerRx[pixIdx(x - 1, y + 1, width, height)]);
      const br: f32 = unchecked(bayerRx[pixIdx(x + 1, y + 1, width, height)]);

      let r: f32 = 0.0;
      let g: f32 = 0.0;
      let b: f32 = 0.0;

      if (phase == 0) {
        // Red center
        r = cVal;
        if (edgeAware) {
          const dh: f32 = Mathf.abs(left - right);
          const dv: f32 = Mathf.abs(up - down);
          g = dh < dv ? 0.5 * (left + right) : 0.5 * (up + down);
        } else {
          g = 0.25 * (left + right + up + down);
        }
        b = 0.25 * (tl + tr + bl + br);
      } else if (phase == 1) {
        // Green on Red row
        g = cVal;
        r = 0.5 * (left + right);
        b = 0.5 * (up + down);
      } else if (phase == 2) {
        // Green on Blue row
        g = cVal;
        r = 0.5 * (up + down);
        b = 0.5 * (left + right);
      } else {
        // Blue center
        b = cVal;
        if (edgeAware) {
          const dh: f32 = Mathf.abs(left - right);
          const dv: f32 = Mathf.abs(up - down);
          g = dh < dv ? 0.5 * (left + right) : 0.5 * (up + down);
        } else {
          g = 0.25 * (left + right + up + down);
        }
        r = 0.25 * (tl + tr + bl + br);
      }

      const o: i32 = idx * 3;
      unchecked((rgbWork[o] = Mathf.max(0.0, c00 * r + c01 * g + c02 * b)));
      unchecked((rgbWork[o + 1] = Mathf.max(0.0, c10 * r + c11 * g + c12 * b)));
      unchecked((rgbWork[o + 2] = Mathf.max(0.0, c20 * r + c21 * g + c22 * b)));
    }
  }

  // 3. Spatial + Temporal Denoise (producing rgbSmooth for Human Vision while preserving crisp Machine buffer in rgbWork)
  const useTemporal: f32 = seq > 0 ? denoiseTemporal : 0.0;
  for (let y: i32 = 0; y < height; y++) {
    for (let x: i32 = 0; x < width; x++) {
      const idx: i32 = y * width + x;
      const o: i32 = idx * 3;
      const rC: f32 = unchecked(rgbWork[o]);
      const gC: f32 = unchecked(rgbWork[o + 1]);
      const bC: f32 = unchecked(rgbWork[o + 2]);
      const lC: f32 = 0.2126 * rC + 0.7152 * gC + 0.0722 * bC;
      unchecked((lumaWork[idx] = lC));

      if (denoiseSpatial > 0.01 || useTemporal > 0.01) {
        const iL: i32 = pixIdx(x - 1, y, width, height) * 3;
        const iR: i32 = pixIdx(x + 1, y, width, height) * 3;
        const iU: i32 = pixIdx(x, y - 1, width, height) * 3;
        const iD: i32 = pixIdx(x, y + 1, width, height) * 3;
        const avgR: f32 =
          0.4 * rC + 0.15 * (unchecked(rgbWork[iL]) + unchecked(rgbWork[iR]) + unchecked(rgbWork[iU]) + unchecked(rgbWork[iD]));
        const avgG: f32 =
          0.4 * gC + 0.15 * (unchecked(rgbWork[iL + 1]) + unchecked(rgbWork[iR + 1]) + unchecked(rgbWork[iU + 1]) + unchecked(rgbWork[iD + 1]));
        const avgB: f32 =
          0.4 * bC + 0.15 * (unchecked(rgbWork[iL + 2]) + unchecked(rgbWork[iR + 2]) + unchecked(rgbWork[iU + 2]) + unchecked(rgbWork[iD + 2]));

        const sr: f32 = mixF32(rC, avgR, denoiseSpatial);
        const sg: f32 = mixF32(gC, avgG, denoiseSpatial);
        const sb: f32 = mixF32(bC, avgB, denoiseSpatial);

        const diff: f32 = Mathf.abs(sr - unchecked(prevRgb[o])) + Mathf.abs(sg - unchecked(prevRgb[o + 1]));
        const motionGuard: f32 = diff < 0.22 ? useTemporal : useTemporal * 0.25;
        const fr: f32 = mixF32(sr, unchecked(prevRgb[o]), motionGuard);
        const fg: f32 = mixF32(sg, unchecked(prevRgb[o + 1]), motionGuard);
        const fb: f32 = mixF32(sb, unchecked(prevRgb[o + 2]), motionGuard);

        unchecked((rgbSmooth[o] = fr));
        unchecked((rgbSmooth[o + 1] = fg));
        unchecked((rgbSmooth[o + 2] = fb));
        unchecked((prevRgb[o] = fr));
        unchecked((prevRgb[o + 1] = fg));
        unchecked((prevRgb[o + 2] = fb));
      } else {
        unchecked((rgbSmooth[o] = rC));
        unchecked((rgbSmooth[o + 1] = gC));
        unchecked((rgbSmooth[o + 2] = bC));
        unchecked((prevRgb[o] = rC));
        unchecked((prevRgb[o + 1] = gC));
        unchecked((prevRgb[o + 2] = bC));
      }
    }
  }

  // Clear histograms
  for (let i: i32 = 0; i < 32; i++) {
    unchecked((humanHistBins[i] = 0));
    unchecked((machineHistBins[i] = 0));
  }

  let humanClipCount: i32 = 0;
  let machineClipCount: i32 = 0;
  let edgeSum: f32 = 0.0;
  let edgeSamples: i32 = 0;
  let shadowSum: f32 = 0.0;
  let shadowSqSum: f32 = 0.0;
  let shadowSamples: i32 = 0;
  let grayR: f32 = 0.0;
  let grayG: f32 = 0.0;
  let grayB: f32 = 0.0;
  let graySamples: i32 = 0;

  // 4. Parallel Post-ISP Fork -> Human Vision (Display/HMI) + Machine Vision (Perception/HDR)
  for (let y: i32 = 0; y < height; y++) {
    const ny: f32 = (f32(y) + 0.5) * invH;
    for (let x: i32 = 0; x < width; x++) {
      const nx: f32 = (f32(x) + 0.5) * invW;
      const idx: i32 = y * width + x;
      const o: i32 = idx * 3;
      const rgbaIdx: i32 = idx * 4;

      // Local sharpening + Sobel gradient magnitude from linear lumaWork
      const lumC: f32 = unchecked(lumaWork[idx]);
      const lumL: f32 = unchecked(lumaWork[pixIdx(x - 1, y, width, height)]);
      const lumR: f32 = unchecked(lumaWork[pixIdx(x + 1, y, width, height)]);
      const lumU: f32 = unchecked(lumaWork[pixIdx(x, y - 1, width, height)]);
      const lumD: f32 = unchecked(lumaWork[pixIdx(x, y + 1, width, height)]);
      const highPass: f32 = lumC - 0.25 * (lumL + lumR + lumU + lumD);
      const sharpDelta: f32 = highPass * sharpen * 0.45;
      const gradMag: f32 = Mathf.abs(lumR - lumL) + Mathf.abs(lumD - lumU);

      if ((x & 1) == 0 && (y & 1) == 0 && gradMag > 0.04) {
        edgeSum += clampF32(gradMag, 0.0, 2.0);
        edgeSamples += 1;
      }

      // Shadow ROI (flat dark left shoulder common across all 4 automotive scenes)
      if (nx > 0.04 && nx < 0.18 && ny > 0.52 && ny < 0.66) {
        const sVal: f32 = unchecked(rgbSmooth[o + 1]);
        shadowSum += sVal;
        shadowSqSum += sVal * sVal;
        shadowSamples += 1;
      }

      // Neutral swatch (bottom-left gray patch) for AWB Delta-E estimation
      if (nx > 0.125 && nx < 0.155 && ny > 0.83 && ny < 0.91) {
        grayR += unchecked(rgbSmooth[o]);
        grayG += unchecked(rgbSmooth[o + 1]);
        grayB += unchecked(rgbSmooth[o + 2]);
        graySamples += 1;
      }

      // --- BRANCH A: HUMAN VISION (LTM shoulder compression + sRGB display gamma) ---
      const hr: f32 = Mathf.max(0.0, unchecked(rgbSmooth[o]) + sharpDelta);
      const hg: f32 = Mathf.max(0.0, unchecked(rgbSmooth[o + 1]) + sharpDelta);
      const hb: f32 = Mathf.max(0.0, unchecked(rgbSmooth[o + 2]) + sharpDelta);

      const tmRoll: f32 = (ltmStrength * 1.45) / Mathf.max(0.25, knee);
      const tr: f32 = hr / (1.0 + tmRoll * hr);
      const tg: f32 = hg / (1.0 + tmRoll * hg);
      const tb: f32 = hb / (1.0 + tmRoll * hb);

      const hRByte: u8 = u8(clampF32(Mathf.pow(clampF32(tr, 0.0, 1.0), humanInvGamma) * 255.0, 0.0, 255.0));
      const hGByte: u8 = u8(clampF32(Mathf.pow(clampF32(tg, 0.0, 1.0), humanInvGamma) * 255.0, 0.0, 255.0));
      const hBByte: u8 = u8(clampF32(Mathf.pow(clampF32(tb, 0.0, 1.0), humanInvGamma) * 255.0, 0.0, 255.0));

      unchecked((humanOut[rgbaIdx] = hRByte));
      unchecked((humanOut[rgbaIdx + 1] = hGByte));
      unchecked((humanOut[rgbaIdx + 2] = hBByte));
      unchecked((humanOut[rgbaIdx + 3] = 255));

      const hLumaByte: i32 = (i32(hRByte) * 77 + i32(hGByte) * 150 + i32(hBByte) * 29) >> 8;
      if (hLumaByte >= 248) humanClipCount += 1;
      const hBin: i32 = hLumaByte >> 3;
      unchecked((humanHistBins[hBin < 31 ? hBin : 31] += 1));

      // --- BRANCH B: MACHINE VISION (Linear / Extended Log HDR + gradient preservation) ---
      const mr: f32 = Mathf.max(0.0, unchecked(rgbWork[o]) + sharpDelta * 1.15);
      const mg: f32 = Mathf.max(0.0, unchecked(rgbWork[o + 1]) + sharpDelta * 1.15);
      const mb: f32 = Mathf.max(0.0, unchecked(rgbWork[o + 2]) + sharpDelta * 1.15);

      const logScale: f32 = 1.0 + machineHdr * 6.5;
      const logNorm: f32 = Mathf.log2(1.0 + hdrMaxStops * logScale);
      const lr: f32 = mixF32(clampF32(mr, 0.0, 1.0), Mathf.log2(1.0 + mr * logScale) / logNorm, machineHdr);
      const lg: f32 = mixF32(clampF32(mg, 0.0, 1.0), Mathf.log2(1.0 + mg * logScale) / logNorm, machineHdr);
      const lb: f32 = mixF32(clampF32(mb, 0.0, 1.0), Mathf.log2(1.0 + mb * logScale) / logNorm, machineHdr);

      let mRVal: f32 = Mathf.pow(clampF32(lr, 0.0, 1.0), machineInvGamma);
      let mGVal: f32 = Mathf.pow(clampF32(lg, 0.0, 1.0), machineInvGamma);
      let mBVal: f32 = Mathf.pow(clampF32(lb, 0.0, 1.0), machineInvGamma);

      // Measure clipping on true HDR perception signal prior to visualization overlay
      const trueMLuma: i32 = i32((0.299 * mRVal + 0.587 * mGVal + 0.114 * mBVal) * 255.0);
      if (trueMLuma >= 248) machineClipCount += 1;
      const mBin: i32 = trueMLuma < 0 ? 0 : (trueMLuma >> 3) < 31 ? (trueMLuma >> 3) : 31;
      unchecked((machineHistBins[mBin] += 1));

      if (machineEdgeBoost > 0.02) {
        const edgeOverlay: f32 = clampF32((gradMag - 0.06) * machineEdgeBoost * 0.9, 0.0, 0.65);
        mGVal = clampF32(mGVal + edgeOverlay * 0.65, 0.0, 1.0);
        mBVal = clampF32(mBVal + edgeOverlay * 0.9, 0.0, 1.0);
      }

      const mRByte: u8 = u8(clampF32(mRVal * 255.0, 0.0, 255.0));
      const mGByte: u8 = u8(clampF32(mGVal * 255.0, 0.0, 255.0));
      const mBByte: u8 = u8(clampF32(mBVal * 255.0, 0.0, 255.0));

      unchecked((machineOut[rgbaIdx] = mRByte));
      unchecked((machineOut[rgbaIdx + 1] = mGByte));
      unchecked((machineOut[rgbaIdx + 2] = mBByte));
      unchecked((machineOut[rgbaIdx + 3] = 255));
    }
  }

  // Write normalized 32-bin histograms
  const safePixels: i32 = pixelCount > 0 ? pixelCount : 1;
  const invTotalPct: f32 = 100.0 / f32(safePixels);
  for (let i: i32 = 0; i < 32; i++) {
    metricsScratch[M_HUMAN_HIST_START + i] = f32(unchecked(humanHistBins[i])) * invTotalPct;
    metricsScratch[M_MACHINE_HIST_START + i] = f32(unchecked(machineHistBins[i])) * invTotalPct;
  }

  const humanClipPct: f32 = f32(humanClipCount) * invTotalPct;
  const machineClipPct: f32 = f32(machineClipCount) * invTotalPct;

  // Shadow noise floor in dB (reflects spatial/temporal denoise dampening and raw noise std)
  let shadowNoiseDb: f32 = -42.0;
  if (shadowSamples > 4) {
    const mean: f32 = shadowSum / f32(shadowSamples);
    const variance: f32 = Mathf.max(0.00001, shadowSqSum / f32(shadowSamples) - mean * mean);
    const std: f32 = Mathf.sqrt(variance);
    shadowNoiseDb = clampF32(20.0 * Mathf.log10(std + 0.0012), -55.0, -18.0);
  }

  // Edge MTF50 sharpness proxy degraded by excessive spatial denoise, enhanced by edge-aware demosaic + sharpen
  const rawEdge: f32 = edgeSamples > 0 ? edgeSum / f32(edgeSamples) : 0.15;
  const mtfMod: f32 =
    (edgeAware ? 1.08 : 0.92) *
    (1.0 + sharpen * 0.12 - denoiseSpatial * 0.28 - denoiseTemporal * 0.08);
  const edgeMtf50: f32 = clampF32(rawEdge * 1.15 * mtfMod, 0.04, 0.92);

  // AWB Delta-E from neutral swatch channel divergence
  let awbDeltaE: f32 = 1.6;
  if (graySamples > 2) {
    const invG: f32 = 1.0 / f32(graySamples);
    const mr: f32 = grayR * invG;
    const mg: f32 = grayG * invG;
    const mb: f32 = grayB * invG;
    const avg: f32 = (mr + mg + mb) / 3.0 + 0.001;
    awbDeltaE = clampF32(
      ((Mathf.abs(mr - avg) + Mathf.abs(mg - avg) + Mathf.abs(mb - avg)) / avg) * 28.0,
      0.4,
      18.0
    );
  }

  // ISP & Dual-Vision compute latency stages
  const stageIspMs: f32 =
    2.4 +
    (edgeAware ? 1.1 : 0.4) +
    denoiseSpatial * 2.2 +
    denoiseTemporal * 1.8 +
    sharpen * 0.55;
  const stageDualMs: f32 = 1.35 + ltmStrength * 0.7 + machineEdgeBoost * 0.65;
  const totalLatencyMs: f32 =
    metricsScratch[M_STAGE_IMAGER_MS] +
    metricsScratch[M_STAGE_SERDES_MS] +
    metricsScratch[M_STAGE_DMA_MS] +
    stageIspMs +
    stageDualMs;

  // Deterministic ADAS perception metrics & synthetic ROI boxes
  const crcErrs: f32 = metricsScratch[M_CRC_ERROR_COUNT];
  const lockLost: bool = metricsScratch[M_LOCK_LOST_FLAG] >= 0.5;
  const dropped: bool = metricsScratch[M_FRAME_DROPPED_FLAG] >= 0.5;
  const jitterMs: f32 = metricsScratch[M_VSYNC_JITTER_MS];

  let stability: f32 =
    98.5 -
    machineClipPct * 2.4 -
    Mathf.max(0.0, shadowNoiseDb + 38.0) * 1.4 -
    Mathf.max(0.0, 0.28 - edgeMtf50) * 45.0 -
    crcErrs * 0.85 -
    jitterMs * 2.1 -
    (dropped ? 18.0 : 0.0);
  if (lockLost) stability = 12.0;
  stability = clampF32(stability, 5.0, 99.6);

  let confAvg: f32 = stability / 104.0;
  if (lockLost) confAvg = 0.08;
  confAvg = clampF32(confAvg, 0.05, 0.98);

  const wobble: f32 = ((100.0 - stability) / 100.0) * 0.025 * Mathf.sin(f32(seq) * 0.9);
  const frameDrift: f32 = Mathf.sin(f32(seq) * 0.12) * 0.015;

  // Lead vehicle ROI
  metricsScratch[M_ROI_START] = 0.405 + frameDrift + wobble;
  metricsScratch[M_ROI_START + 1] = 0.47;
  metricsScratch[M_ROI_START + 2] = 0.19;
  metricsScratch[M_ROI_START + 3] = 0.15;
  // VRU Pedestrian ROI
  metricsScratch[M_ROI_START + 4] = 0.735 - frameDrift * 0.6 - wobble * 0.8;
  metricsScratch[M_ROI_START + 5] = 0.42;
  metricsScratch[M_ROI_START + 6] = 0.055;
  metricsScratch[M_ROI_START + 7] = 0.22;
  // Lane Corridor ROI
  metricsScratch[M_ROI_START + 8] = 0.29 + wobble * 0.5;
  metricsScratch[M_ROI_START + 9] = 0.58;
  metricsScratch[M_ROI_START + 10] = 0.42;
  metricsScratch[M_ROI_START + 11] = 0.36;

  metricsScratch[M_HUMAN_CLIP_PCT] = humanClipPct;
  metricsScratch[M_MACHINE_CLIP_PCT] = machineClipPct;
  metricsScratch[M_SHADOW_NOISE_DB] = shadowNoiseDb;
  metricsScratch[M_EDGE_MTF50] = edgeMtf50;
  metricsScratch[M_AWB_DELTA_E] = awbDeltaE;
  metricsScratch[M_STAGE_ISP_MS] = stageIspMs;
  metricsScratch[M_STAGE_DUAL_VISION_MS] = stageDualMs;
  metricsScratch[M_TOTAL_LATENCY_MS] = totalLatencyMs;
  metricsScratch[M_MACHINE_CONF_AVG] = confAvg;
  metricsScratch[M_MACHINE_STABILITY_PCT] = stability;
}
