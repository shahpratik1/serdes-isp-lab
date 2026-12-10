import {
  MAX_HEIGHT,
  MAX_WIDTH,
  P_HEIGHT,
  P_WIDTH,
  bayerRaw,
  humanOut,
  machineOut,
  metricsScratch,
  paramScratch,
  prevLuma,
  prevRgb,
} from './arena';
import { resetSerdesState, runImagerAndSerdesStage } from './bayer_serdes';
import { runIspAndDualVisionStage } from './isp_dual_vision';

export function getMaxWidth(): i32 {
  return MAX_WIDTH;
}

export function getMaxHeight(): i32 {
  return MAX_HEIGHT;
}

export function getParamPtr(): usize {
  return changetype<usize>(paramScratch);
}

export function getMetricsPtr(): usize {
  return changetype<usize>(metricsScratch);
}

export function getBayerRawPtr(): usize {
  return changetype<usize>(bayerRaw);
}

export function getHumanOutPtr(): usize {
  return changetype<usize>(humanOut);
}

export function getMachineOutPtr(): usize {
  return changetype<usize>(machineOut);
}

export function resetTemporalState(): void {
  resetSerdesState();
  for (let i: i32 = 0; i < prevLuma.length; i++) {
    unchecked((prevLuma[i] = 0.0));
  }
  for (let i: i32 = 0; i < prevRgb.length; i++) {
    unchecked((prevRgb[i] = 0.0));
  }
}

export function stepFrame(width: i32, height: i32, seq: i32, _flags: i32): usize {
  const safeW: i32 = width < 32 ? 32 : width > MAX_WIDTH ? MAX_WIDTH : width;
  const safeH: i32 = height < 32 ? 32 : height > MAX_HEIGHT ? MAX_HEIGHT : height;
  paramScratch[P_WIDTH] = f32(safeW);
  paramScratch[P_HEIGHT] = f32(safeH);

  runImagerAndSerdesStage(safeW, safeH, seq);
  runIspAndDualVisionStage(safeW, safeH, seq);
  return getMetricsPtr();
}
