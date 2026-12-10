import { evaluateScenarioAssertions } from '../../../shared/engine/scenarioRunner';
import {
  METRIC_IDX,
  WORKBENCH_METRICS_COUNT,
  WORKBENCH_PARAM_COUNT,
  WORKBENCH_PROXY_HEIGHT,
  WORKBENCH_PROXY_WIDTH,
  computeRequiredLinkMbps,
  packWorkbenchParams,
  unpackMetricsSnapshot,
  type DualVisionTelemetrySnapshot,
  type ScenarioRunResult,
  type WorkbenchPipelineConfig,
  type WorkbenchScenarioCase,
} from '../../../shared/workbench';

interface PipelineWasmExports {
  memory: WebAssembly.Memory;
  getMaxWidth: () => number;
  getMaxHeight: () => number;
  getParamPtr: () => number;
  getMetricsPtr: () => number;
  getBayerRawPtr: () => number;
  getHumanOutPtr: () => number;
  getMachineOutPtr: () => number;
  resetTemporalState: () => void;
  stepFrame: (width: number, height: number, seq: number, flags: number) => number;
}

export type WorkerInboundMessage =
  | {
      type: 'INIT';
      wasmUrl: string;
      slots: ArrayBuffer[];
      width: number;
      height: number;
    }
  | {
      type: 'CONFIG';
      config: WorkbenchPipelineConfig;
    }
  | {
      type: 'SET_UPLOADED_BAYER';
      bayerBuffer: ArrayBuffer;
    }
  | {
      type: 'CLEAR_UPLOADED_BAYER';
    }
  | {
      type: 'STEP';
      seq: number;
      resetTemporal?: boolean;
    }
  | {
      type: 'RELEASE_SLOT';
      buffer: ArrayBuffer;
    }
  | {
      type: 'RUN_SCENARIO';
      requestId: string;
      scenario: WorkbenchScenarioCase;
    };

export type WorkerOutboundMessage =
  | {
      type: 'READY';
      maxWidth: number;
      maxHeight: number;
    }
  | {
      type: 'FRAME_READY';
      seq: number;
      width: number;
      height: number;
      telemetry: DualVisionTelemetrySnapshot;
      buffer: ArrayBuffer;
      slotDroppedBackpressure: number;
    }
  | {
      type: 'SCENARIO_RESULT';
      requestId: string;
      result: ScenarioRunResult;
      width: number;
      height: number;
      buffer: ArrayBuffer;
    }
  | {
      type: 'ERROR';
      message: string;
      requestId?: string;
    };

let wasmExports: PipelineWasmExports | null = null;
const slotPool: ArrayBuffer[] = [];
let frameWidth = WORKBENCH_PROXY_WIDTH;
let frameHeight = WORKBENCH_PROXY_HEIGHT;
let latestConfig: WorkbenchPipelineConfig | null = null;
let uploadedBayerBackup: Uint16Array | null = null;
let backpressureDrops = 0;

function requiredSlotBytes(w: number, h: number): number {
  return w * h * 4 * 2 + WORKBENCH_METRICS_COUNT * 4;
}

async function instantiateWasmModule(wasmUrl: string): Promise<PipelineWasmExports> {
  const imports = {
    env: {
      abort: (msgPtr: number, filePtr: number, line: number, col: number) => {
        throw new Error(`WASM abort at ${line}:${col} (${msgPtr}, ${filePtr})`);
      },
    },
  };

  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch WASM binary (${response.status}) from ${wasmUrl}`);
  }

  try {
    if (typeof WebAssembly.instantiateStreaming === 'function') {
      const { instance } = await WebAssembly.instantiateStreaming(response.clone(), imports);
      return instance.exports as unknown as PipelineWasmExports;
    }
  } catch {
    // Fallback cleanly when CDN serves application/octet-stream instead of application/wasm
  }

  const rawBytes = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(rawBytes, imports);
  return instance.exports as unknown as PipelineWasmExports;
}

function writeUploadedBayerToArena(wasm: PipelineWasmExports): void {
  if (!uploadedBayerBackup) return;
  const arenaBayer = new Uint16Array(
    wasm.memory.buffer,
    wasm.getBayerRawPtr(),
    frameWidth * frameHeight
  );
  arenaBayer.set(uploadedBayerBackup.subarray(0, arenaBayer.length));
}

function executeSingleFrame(
  wasm: PipelineWasmExports,
  cfg: WorkbenchPipelineConfig,
  seq: number,
  w: number,
  h: number,
  useUploaded: boolean
): DualVisionTelemetrySnapshot {
  const paramsView = new Float32Array(
    wasm.memory.buffer,
    wasm.getParamPtr(),
    WORKBENCH_PARAM_COUNT
  );
  packWorkbenchParams(paramsView, cfg, w, h, useUploaded);
  wasm.stepFrame(w, h, seq, 0);

  const metricsView = new Float32Array(
    wasm.memory.buffer,
    wasm.getMetricsPtr(),
    WORKBENCH_METRICS_COUNT
  );
  return unpackMetricsSnapshot(
    metricsView,
    seq,
    w,
    h,
    computeRequiredLinkMbps(cfg.imager)
  );
}

function copyArenaToSlot(
  wasm: PipelineWasmExports,
  targetBuffer: ArrayBuffer,
  w: number,
  h: number
): ArrayBuffer {
  const rgbaBytes = w * h * 4;
  const metricsBytes = WORKBENCH_METRICS_COUNT * 4;
  const needed = rgbaBytes * 2 + metricsBytes;
  const outBuf = targetBuffer.byteLength >= needed ? targetBuffer : new ArrayBuffer(needed);

  const outBytes = new Uint8Array(outBuf);
  const humanSlice = new Uint8Array(wasm.memory.buffer, wasm.getHumanOutPtr(), rgbaBytes);
  const machineSlice = new Uint8Array(wasm.memory.buffer, wasm.getMachineOutPtr(), rgbaBytes);
  const metricsSlice = new Uint8Array(wasm.memory.buffer, wasm.getMetricsPtr(), metricsBytes);

  outBytes.set(humanSlice, 0);
  outBytes.set(machineSlice, rgbaBytes);
  outBytes.set(metricsSlice, rgbaBytes * 2);
  return outBuf;
}

function postTyped(msg: WorkerOutboundMessage, transfer: Transferable[] = []): void {
  (self as unknown as { postMessage: (m: unknown, t?: Transferable[]) => void }).postMessage(
    msg,
    transfer
  );
}

self.addEventListener('message', (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;

  if (msg.type === 'RELEASE_SLOT') {
    slotPool.push(msg.buffer);
    return;
  }

  if (msg.type === 'CONFIG') {
    latestConfig = msg.config;
    return;
  }

  if (msg.type === 'SET_UPLOADED_BAYER') {
    uploadedBayerBackup = new Uint16Array(msg.bayerBuffer);
    if (wasmExports) {
      writeUploadedBayerToArena(wasmExports);
    }
    return;
  }

  if (msg.type === 'CLEAR_UPLOADED_BAYER') {
    uploadedBayerBackup = null;
    return;
  }

  if (msg.type === 'INIT') {
    slotPool.length = 0;
    for (const buf of msg.slots) {
      slotPool.push(buf);
    }

    void instantiateWasmModule(msg.wasmUrl)
      .then((exports) => {
        wasmExports = exports;
        const maxW = exports.getMaxWidth();
        const maxH = exports.getMaxHeight();
        frameWidth = Math.max(32, Math.min(maxW, msg.width));
        frameHeight = Math.max(32, Math.min(maxH, msg.height));
        exports.resetTemporalState();
        if (uploadedBayerBackup) {
          writeUploadedBayerToArena(exports);
        }
        postTyped({
          type: 'READY',
          maxWidth: maxW,
          maxHeight: maxH,
        });
      })
      .catch((err) => {
        postTyped({
          type: 'ERROR',
          message: err instanceof Error ? err.message : 'WASM initialization failed',
        });
      });
    return;
  }

  if (msg.type === 'STEP') {
    if (!wasmExports || !latestConfig) return;
    if (msg.resetTemporal) {
      wasmExports.resetTemporalState();
    }
    const slot = slotPool.pop();
    if (!slot) {
      backpressureDrops += 1;
      return;
    }

    const telemetry = executeSingleFrame(
      wasmExports,
      latestConfig,
      msg.seq,
      frameWidth,
      frameHeight,
      uploadedBayerBackup !== null
    );
    const outBuf = copyArenaToSlot(wasmExports, slot, frameWidth, frameHeight);
    const dropped = backpressureDrops;
    backpressureDrops = 0;
    postTyped(
      {
        type: 'FRAME_READY',
        seq: msg.seq,
        width: frameWidth,
        height: frameHeight,
        telemetry,
        buffer: outBuf,
        slotDroppedBackpressure: dropped,
      },
      [outBuf]
    );
    return;
  }

  if (msg.type === 'RUN_SCENARIO') {
    if (!wasmExports) {
      postTyped({
        type: 'ERROR',
        requestId: msg.requestId,
        message: 'WASM runtime not ready for scenario execution',
      });
      return;
    }

    const scenario = msg.scenario;
    wasmExports.resetTemporalState();

    const frameSnapshots: DualVisionTelemetrySnapshot[] = [];
    for (let seq = 0; seq < scenario.frameCount; seq += 1) {
      frameSnapshots.push(
        executeSingleFrame(wasmExports, scenario.config, seq, frameWidth, frameHeight, false)
      );
    }

    const result = evaluateScenarioAssertions(
      scenario.id,
      scenario.title,
      frameSnapshots,
      scenario.thresholds
    );
    const outBuf = copyArenaToSlot(
      wasmExports,
      new ArrayBuffer(requiredSlotBytes(frameWidth, frameHeight)),
      frameWidth,
      frameHeight
    );

    wasmExports.resetTemporalState();
    if (uploadedBayerBackup) {
      writeUploadedBayerToArena(wasmExports);
    }
    void METRIC_IDX;

    postTyped(
      {
        type: 'SCENARIO_RESULT',
        requestId: msg.requestId,
        result,
        width: frameWidth,
        height: frameHeight,
        buffer: outBuf,
      },
      [outBuf]
    );
  }
});
