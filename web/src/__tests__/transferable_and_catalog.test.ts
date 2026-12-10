import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SWAP_SELECTIONS,
  IMAGERS,
  RULE_TO_STAGE,
  SERDES_PAIRS,
  SOC_RECEIVERS,
} from '../../../shared/engine/componentMatrix';
import { WORKBENCH_SCENARIOS, evaluateScenarioAssertions } from '../../../shared/engine/scenarioRunner';
import {
  METRIC_IDX,
  WORKBENCH_METRICS_COUNT,
  computeRequiredLinkMbps,
  createDefaultWorkbenchConfig,
  packWorkbenchParams,
  unpackMetricsSnapshot,
} from '../../../shared/workbench';
import {
  WasmPipelineWorkerClient,
  requiredSlotBytes,
  resolveWasmAssetUrl,
  sliceSlotBuffer,
} from '../workers/pipelineClient';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Worker Transferable ABI, Subpath URL Resolution & Catalog Parity', () => {
  it('calculates zero-copy slot buffer layout accurately without overlapping views', () => {
    const w = 160;
    const h = 120;
    const total = requiredSlotBytes(w, h);
    expect(total).toBe(w * h * 4 * 2 + WORKBENCH_METRICS_COUNT * 4);

    const buf = new ArrayBuffer(total);
    const views = sliceSlotBuffer(buf, w, h);
    views.humanRgba[0] = 111;
    views.machineRgba[0] = 222;
    views.metrics[METRIC_IDX.EDGE_MTF50] = 0.42;

    const verifyBytes = new Uint8Array(buf);
    expect(verifyBytes[0]).toBe(111);
    expect(verifyBytes[w * h * 4]).toBe(222);
    expect(views.metrics[METRIC_IDX.EDGE_MTF50]).toBeCloseTo(0.42, 4);
  });

  it('resolves WASM asset URL safely across trailing-slash and no-trailing-slash repo subpaths and root builds', () => {
    const ghPagesTrailing = resolveWasmAssetUrl(
      'https://shahpratik1.github.io/serdes-isp-lab/',
      '/serdes-isp-lab/'
    );
    expect(ghPagesTrailing).toBe('https://shahpratik1.github.io/serdes-isp-lab/wasm/serdes_pipeline.wasm');

    const ghPagesNoSlash = resolveWasmAssetUrl(
      'https://shahpratik1.github.io/serdes-isp-lab',
      '/serdes-isp-lab/'
    );
    expect(ghPagesNoSlash).toBe('https://shahpratik1.github.io/serdes-isp-lab/wasm/serdes_pipeline.wasm');

    const rootHost = resolveWasmAssetUrl('http://localhost:4173/index.html', '/');
    expect(rootHost).toBe('http://localhost:4173/wasm/serdes_pipeline.wasm');

    const relativeMode = resolveWasmAssetUrl('https://shahpratik1.github.io/serdes-isp-lab/', './');
    expect(relativeMode).toBe('https://shahpratik1.github.io/serdes-isp-lab/wasm/serdes_pipeline.wasm');
  });

  it('keeps default swapper catalog selections & stage rule mappings strictly consistent', () => {
    expect(SERDES_PAIRS[DEFAULT_SWAP_SELECTIONS.serdesPairId]).toBeDefined();
    expect(SOC_RECEIVERS[DEFAULT_SWAP_SELECTIONS.socId]).toBeDefined();
    expect(IMAGERS.IMX728).toBeDefined();

    expect(RULE_TO_STAGE.scheduler_wakeup_contention).toBe('soc_capture');
    expect(RULE_TO_STAGE.hdr_highlight_clipping_regression).toBe('isp');
    expect(RULE_TO_STAGE.hdr_highlight_clipping_warning).toBe('isp');
    expect(RULE_TO_STAGE.aeq_lock_instability).toBe('link');
  });

  it('packs parameters and computes link Mbps consistently across HDR modes', () => {
    const cfg = createDefaultWorkbenchConfig();
    const linearMbps = computeRequiredLinkMbps({ ...cfg.imager, hdrMode: 'Linear' });
    const loficMbps = computeRequiredLinkMbps({ ...cfg.imager, hdrMode: 'Dual-Gain-LOFIC' });
    const dol3Mbps = computeRequiredLinkMbps({ ...cfg.imager, hdrMode: '3-Exp-DOL' });
    expect(linearMbps).toBeLessThan(loficMbps);
    expect(loficMbps).toBeLessThan(dol3Mbps);

    const packed = packWorkbenchParams(new Float32Array(48), cfg, 320, 180);
    expect(packed[0]).toBe(320);
    expect(packed[1]).toBe(180);

    const metrics = new Float32Array(WORKBENCH_METRICS_COUNT);
    metrics[METRIC_IDX.TOTAL_LATENCY_MS] = 14.5;
    metrics[METRIC_IDX.MACHINE_BOX_STABILITY_PCT] = 94.2;
    metrics[METRIC_IDX.SHADOW_NOISE_DB] = -42.0;
    metrics[METRIC_IDX.AWB_DELTA_E] = 1.6;
    const snap = unpackMetricsSnapshot(metrics, 7, 320, 180, loficMbps);
    expect(snap.seq).toBe(7);
    expect(snap.stageLatenciesMs.total).toBeCloseTo(14.5, 2);

    const passEval = evaluateScenarioAssertions('check', 'Nominal Check', [snap], {
      ...WORKBENCH_SCENARIOS[0]!.thresholds,
      allowLockLoss: true,
      minEdgeMtf50: 0,
    });
    expect(passEval.passed).toBe(true);
  });

  it('orchestrates Transferable INIT/STEP/SCENARIO/RELEASE lifecycle cleanly in WasmPipelineWorkerClient', async () => {
    const posted: Array<{ msg: Record<string, unknown>; transferCount: number }> = [];
    const listeners: Record<string, Array<(ev: unknown) => void>> = {};

    class MockWorker {
      addEventListener(type: string, cb: (ev: unknown) => void) {
        listeners[type] ??= [];
        listeners[type]!.push(cb);
      }
      postMessage(msg: Record<string, unknown>, transfer: Transferable[] = []) {
        posted.push({ msg, transferCount: transfer.length });
        if (msg.type === 'INIT') {
          queueMicrotask(() => {
            for (const cb of listeners.message ?? []) {
              cb({ data: { type: 'READY', maxWidth: 512, maxHeight: 320 } });
            }
          });
        } else if (msg.type === 'STEP') {
          const buf = new ArrayBuffer(requiredSlotBytes(160, 120));
          for (const cb of listeners.message ?? []) {
            cb({
              data: {
                type: 'FRAME_READY',
                seq: msg.seq,
                width: 160,
                height: 120,
                telemetry: { seq: msg.seq },
                buffer: buf,
                slotDroppedBackpressure: 0,
              },
            });
          }
        } else if (msg.type === 'RUN_SCENARIO') {
          const buf = new ArrayBuffer(requiredSlotBytes(160, 120));
          for (const cb of listeners.message ?? []) {
            cb({
              data: {
                type: 'SCENARIO_RESULT',
                requestId: msg.requestId,
                width: 160,
                height: 120,
                result: { scenarioId: 'tunnel-exit-hdr-glare', passed: true },
                buffer: buf,
              },
            });
          }
        }
      }
      terminate() {}
    }

    vi.stubGlobal('Worker', MockWorker as unknown as typeof Worker);

    const client = new WasmPipelineWorkerClient(160, 120, 3);
    const frames: number[] = [];
    const errors: string[] = [];
    await client.init(
      (evt) => {
        frames.push(evt.seq);
        client.releaseSlot(evt.buffer);
      },
      (err) => errors.push(err)
    );
    expect(client.isReady()).toBe(true);
    expect(posted[0]?.msg.type).toBe('INIT');
    expect(posted[0]?.transferCount).toBe(3);

    const cfg = createDefaultWorkbenchConfig();
    client.setConfig(cfg);
    client.setUploadedBayer(new Uint16Array(160 * 120));
    expect(posted.some((p) => p.msg.type === 'SET_UPLOADED_BAYER' && p.transferCount === 1)).toBe(true);
    client.clearUploadedBayer();
    expect(posted.some((p) => p.msg.type === 'CLEAR_UPLOADED_BAYER')).toBe(true);
    client.requestStep(1, true);
    expect(frames).toEqual([1]);

    const scOut = await client.runScenario(WORKBENCH_SCENARIOS[0]!);
    expect(scOut.result.passed).toBe(true);
    expect(scOut.humanRgba.length).toBe(160 * 120 * 4);
    expect(errors).toEqual([]);

    client.dispose();
    expect(client.isReady()).toBe(false);
  });
});
