import {
  WORKBENCH_METRICS_COUNT,
  WORKBENCH_PROXY_HEIGHT,
  WORKBENCH_PROXY_WIDTH,
  type DualVisionTelemetrySnapshot,
  type ScenarioRunResult,
  type WorkbenchPipelineConfig,
  type WorkbenchScenarioCase,
} from '../../../shared/workbench';
import type { WorkerInboundMessage, WorkerOutboundMessage } from './pipeline.worker';

export interface DecodedFrameViews {
  humanRgba: Uint8ClampedArray<ArrayBuffer>;
  machineRgba: Uint8ClampedArray<ArrayBuffer>;
  metrics: Float32Array;
}

export function requiredSlotBytes(
  width = WORKBENCH_PROXY_WIDTH,
  height = WORKBENCH_PROXY_HEIGHT
): number {
  return width * height * 4 * 2 + WORKBENCH_METRICS_COUNT * 4;
}

export function sliceSlotBuffer(
  buffer: ArrayBuffer,
  width = WORKBENCH_PROXY_WIDTH,
  height = WORKBENCH_PROXY_HEIGHT
): DecodedFrameViews {
  const rgbaBytes = width * height * 4;
  return {
    humanRgba: new Uint8ClampedArray(buffer, 0, rgbaBytes),
    machineRgba: new Uint8ClampedArray(buffer, rgbaBytes, rgbaBytes),
    metrics: new Float32Array(buffer, rgbaBytes * 2, WORKBENCH_METRICS_COUNT),
  };
}

export function resolveWasmAssetUrl(
  baseLocation?: string,
  basePath: string = import.meta.env.BASE_URL ?? '/'
): string {
  const originBase =
    baseLocation ?? (typeof window !== 'undefined' ? window.location.href : 'http://localhost/');
  if (!basePath || basePath === './') {
    return new URL('./wasm/serdes_pipeline.wasm', originBase).href;
  }
  const origin = new URL(originBase).origin;
  const withLeading = basePath.startsWith('/') ? basePath : `/${basePath}`;
  const normalizedBase = withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
  const baseUrl = new URL(normalizedBase, `${origin}/`);
  return new URL('wasm/serdes_pipeline.wasm', baseUrl).href;
}

export interface FrameReadyEvent {
  seq: number;
  width: number;
  height: number;
  telemetry: DualVisionTelemetrySnapshot;
  buffer: ArrayBuffer;
  slotDroppedBackpressure: number;
}

export interface ScenarioExecutionOutput {
  result: ScenarioRunResult;
  width: number;
  height: number;
  humanRgba: Uint8ClampedArray<ArrayBuffer>;
  machineRgba: Uint8ClampedArray<ArrayBuffer>;
}

export class WasmPipelineWorkerClient {
  private worker: Worker | null = null;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private initReject: ((err: Error) => void) | null = null;
  private frameListener: ((evt: FrameReadyEvent) => void) | null = null;
  private errorListener: ((errMsg: string) => void) | null = null;
  private scenarioWaiters = new Map<
    string,
    {
      resolve: (val: ScenarioExecutionOutput) => void;
      reject: (err: Error) => void;
    }
  >();

  constructor(
    private readonly width = WORKBENCH_PROXY_WIDTH,
    private readonly height = WORKBENCH_PROXY_HEIGHT,
    private readonly slotCount = 3
  ) {}

  async init(
    onFrame: (evt: FrameReadyEvent) => void,
    onError: (errMsg: string) => void
  ): Promise<void> {
    this.frameListener = onFrame;
    this.errorListener = onError;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      this.initReject = reject;
      const failInit = (err: Error) => {
        this.initPromise = null;
        this.initReject = null;
        this.errorListener?.(err.message);
        reject(err);
      };

      try {
        const worker = new Worker(new URL('./pipeline.worker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker = worker;

        worker.addEventListener('error', (ev) => {
          failInit(new Error(ev.message || 'Web Worker execution error'));
        });

        worker.addEventListener('message', (event: MessageEvent<WorkerOutboundMessage>) => {
          const msg = event.data;
          if (msg.type === 'READY') {
            this.ready = true;
            this.initReject = null;
            resolve();
            return;
          }
          if (msg.type === 'ERROR') {
            const waiter = msg.requestId ? this.scenarioWaiters.get(msg.requestId) : undefined;
            if (waiter && msg.requestId) {
              this.scenarioWaiters.delete(msg.requestId);
              waiter.reject(new Error(msg.message));
            } else if (!this.ready) {
              failInit(new Error(msg.message));
            } else {
              this.errorListener?.(msg.message);
            }
            return;
          }
          if (msg.type === 'FRAME_READY') {
            this.frameListener?.(msg);
            return;
          }
          if (msg.type === 'SCENARIO_RESULT') {
            const waiter = this.scenarioWaiters.get(msg.requestId);
            if (!waiter) return;
            this.scenarioWaiters.delete(msg.requestId);
            const views = sliceSlotBuffer(msg.buffer, msg.width, msg.height);
            waiter.resolve({
              result: msg.result,
              width: msg.width,
              height: msg.height,
              humanRgba: new Uint8ClampedArray(views.humanRgba),
              machineRgba: new Uint8ClampedArray(views.machineRgba),
            });
          }
        });

        const slotBytes = requiredSlotBytes(this.width, this.height);
        const slots = Array.from({ length: this.slotCount }, () => new ArrayBuffer(slotBytes));
        const initMsg: WorkerInboundMessage = {
          type: 'INIT',
          wasmUrl: resolveWasmAssetUrl(),
          slots,
          width: this.width,
          height: this.height,
        };
        worker.postMessage(initMsg, slots);
      } catch (err) {
        failInit(err instanceof Error ? err : new Error('Failed to start Web Worker'));
      }
    });

    return this.initPromise;
  }

  isReady(): boolean {
    return this.ready;
  }

  setConfig(config: WorkbenchPipelineConfig): void {
    if (!this.worker) return;
    const msg: WorkerInboundMessage = { type: 'CONFIG', config };
    this.worker.postMessage(msg);
  }

  setUploadedBayer(bayer: Uint16Array): void {
    if (!this.worker) return;
    const copy = new Uint16Array(bayer);
    const msg: WorkerInboundMessage = {
      type: 'SET_UPLOADED_BAYER',
      bayerBuffer: copy.buffer,
    };
    this.worker.postMessage(msg, [copy.buffer]);
  }

  clearUploadedBayer(): void {
    if (!this.worker) return;
    const msg: WorkerInboundMessage = { type: 'CLEAR_UPLOADED_BAYER' };
    this.worker.postMessage(msg);
  }

  requestStep(seq: number, resetTemporal = false): void {
    if (!this.worker || !this.ready) return;
    const msg: WorkerInboundMessage = { type: 'STEP', seq, resetTemporal };
    this.worker.postMessage(msg);
  }

  releaseSlot(buffer: ArrayBuffer): void {
    if (!this.worker) return;
    const msg: WorkerInboundMessage = { type: 'RELEASE_SLOT', buffer };
    this.worker.postMessage(msg, [buffer]);
  }

  runScenario(scenario: WorkbenchScenarioCase): Promise<ScenarioExecutionOutput> {
    if (!this.worker || !this.ready) {
      return Promise.reject(new Error('WASM Worker engine is still initializing.'));
    }
    const requestId = `sc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return new Promise<ScenarioExecutionOutput>((resolve, reject) => {
      this.scenarioWaiters.set(requestId, { resolve, reject });
      const msg: WorkerInboundMessage = { type: 'RUN_SCENARIO', requestId, scenario };
      this.worker?.postMessage(msg);
    });
  }

  dispose(): void {
    if (this.initReject) {
      this.initReject(new Error('Pipeline worker disposed before initialization completed'));
      this.initReject = null;
    }
    this.scenarioWaiters.forEach((waiter) =>
      waiter.reject(new Error('Pipeline worker terminated'))
    );
    this.scenarioWaiters.clear();
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.initPromise = null;
  }
}
