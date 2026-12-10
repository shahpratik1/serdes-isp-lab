import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  WORKBENCH_SCENARIOS,
  evaluateScenarioAssertions,
} from '../../shared/engine/scenarioRunner.ts';
import {
  METRIC_IDX,
  PARAM_IDX,
  WORKBENCH_METRICS_COUNT,
  WORKBENCH_PARAM_COUNT,
  computeRequiredLinkMbps,
  createDefaultWorkbenchConfig,
  packWorkbenchParams,
  unpackMetricsSnapshot,
  type DualVisionTelemetrySnapshot,
} from '../../shared/workbench.ts';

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

const __dirname = dirname(fileURLToPath(import.meta.url));
const wasmPath = resolve(__dirname, '../build/serdes_pipeline.wasm');

async function loadPipelineWasm(): Promise<PipelineWasmExports> {
  const bytes = readFileSync(wasmPath);
  const { instance } = await WebAssembly.instantiate(bytes, {
    env: {
      abort: () => {
        throw new Error('WASM abort triggered');
      },
    },
  });
  return instance.exports as unknown as PipelineWasmExports;
}

describe('serdes_pipeline.wasm binary ABI & dual-vision kernels', () => {
  it('exports static linear-memory arena pointers and causes zero memory growth across 50 frames', async () => {
    const wasm = await loadPipelineWasm();
    expect(wasm.getMaxWidth()).toBeGreaterThanOrEqual(480);
    expect(wasm.getMaxHeight()).toBeGreaterThanOrEqual(270);
    expect(wasm.getParamPtr()).toBeGreaterThan(0);
    expect(wasm.getMetricsPtr()).toBeGreaterThan(0);
    expect(wasm.getBayerRawPtr()).toBeGreaterThan(0);
    expect(wasm.getHumanOutPtr()).toBeGreaterThan(0);
    expect(wasm.getMachineOutPtr()).toBeGreaterThan(0);

    const initialBytes = wasm.memory.buffer.byteLength;
    const cfg = createDefaultWorkbenchConfig();
    const params = new Float32Array(
      wasm.memory.buffer,
      wasm.getParamPtr(),
      WORKBENCH_PARAM_COUNT
    );

    wasm.resetTemporalState();
    for (let seq = 0; seq < 400; seq += 1) {
      packWorkbenchParams(params, cfg, 160, 120);
      wasm.stepFrame(160, 120, seq, 0);
    }

    expect(wasm.memory.buffer.byteLength).toBe(initialBytes);
  });

  it('produces bit-identical output and telemetry for identical seed and config', async () => {
    const wasm = await loadPipelineWasm();
    const cfg = createDefaultWorkbenchConfig();
    const width = 160;
    const height = 120;

    const runOnce = () => {
      wasm.resetTemporalState();
      const params = new Float32Array(
        wasm.memory.buffer,
        wasm.getParamPtr(),
        WORKBENCH_PARAM_COUNT
      );
      packWorkbenchParams(params, cfg, width, height);
      wasm.stepFrame(width, height, 3, 0);
      const metrics = new Float32Array(
        wasm.memory.buffer,
        wasm.getMetricsPtr(),
        WORKBENCH_METRICS_COUNT
      );
      const human = new Uint8Array(
        wasm.memory.buffer,
        wasm.getHumanOutPtr(),
        width * height * 4
      ).slice();
      const machine = new Uint8Array(
        wasm.memory.buffer,
        wasm.getMachineOutPtr(),
        width * height * 4
      ).slice();
      return {
        snapshot: unpackMetricsSnapshot(metrics, 3, width, height, 4000),
        human,
        machine,
      };
    };

    const a = runOnce();
    const b = runOnce();
    expect(a.snapshot).toEqual(b.snapshot);
    expect(Array.from(a.human.subarray(0, 128))).toEqual(Array.from(b.human.subarray(0, 128)));
    expect(Array.from(a.machine.subarray(0, 128))).toEqual(Array.from(b.machine.subarray(0, 128)));
  });

  it('injects SerDes CRC/packet drops/lock-loss deterministically and impacts telemetry', async () => {
    const wasm = await loadPipelineWasm();
    wasm.resetTemporalState();
    const width = 160;
    const height = 120;

    const cfg = createDefaultWorkbenchConfig();
    cfg.serdes.berExponent = -3.2;
    cfg.serdes.burstErrorRate = 0.65;
    cfg.serdes.packetDropProb = 0.45;
    cfg.serdes.lockLossProb = 0.35;
    cfg.serdes.eccCapable = false;

    const params = new Float32Array(
      wasm.memory.buffer,
      wasm.getParamPtr(),
      WORKBENCH_PARAM_COUNT
    );

    let totalCrc = 0;
    let totalDrops = 0;
    let lockLossFrames = 0;
    for (let seq = 0; seq < 20; seq += 1) {
      packWorkbenchParams(params, cfg, width, height);
      wasm.stepFrame(width, height, seq, 0);
      const metrics = new Float32Array(
        wasm.memory.buffer,
        wasm.getMetricsPtr(),
        WORKBENCH_METRICS_COUNT
      );
      totalCrc += metrics[METRIC_IDX.CRC_ERROR_COUNT] ?? 0;
      totalDrops += metrics[METRIC_IDX.PACKET_DROPS_COUNT] ?? 0;
      if ((metrics[METRIC_IDX.LOCK_LOST_FLAG] ?? 0) >= 0.5) {
        lockLossFrames += 1;
      }
    }

    expect(totalCrc).toBeGreaterThan(0);
    expect(totalDrops).toBeGreaterThan(0);
    expect(lockLossFrames).toBeGreaterThan(0);
  });

  it('produces distinct Human Vision vs Machine Vision HDR and edge behavior under tunnel-exit glare', async () => {
    const wasm = await loadPipelineWasm();
    wasm.resetTemporalState();
    const width = 160;
    const height = 120;

    const cfg = createDefaultWorkbenchConfig();
    cfg.imager.sceneId = 'tunnel-exit-hdr';
    cfg.imager.exposureMs = 24;
    cfg.isp.ltmStrength = 0.15;
    cfg.isp.machineHdrPreserve = 0.95;
    cfg.isp.machineEdgeBoost = 0.7;

    const params = new Float32Array(
      wasm.memory.buffer,
      wasm.getParamPtr(),
      WORKBENCH_PARAM_COUNT
    );
    packWorkbenchParams(params, cfg, width, height);
    wasm.stepFrame(width, height, 1, 0);

    const metrics = new Float32Array(
      wasm.memory.buffer,
      wasm.getMetricsPtr(),
      WORKBENCH_METRICS_COUNT
    );
    const snapshot = unpackMetricsSnapshot(metrics, 1, width, height, 4000);
    // Human output clips specular tunnel highlight more when LTM is weak; Machine Vision preserves highlight headroom
    expect(snapshot.humanHighlightClippingPct).toBeGreaterThan(snapshot.machineHighlightClippingPct);
    expect(snapshot.edgeMtf50).toBeGreaterThan(0.05);
    expect(snapshot.humanHist.reduce((acc, v) => acc + v, 0)).toBeCloseTo(100, 0);
    expect(snapshot.machineHist.reduce((acc, v) => acc + v, 0)).toBeCloseTo(100, 0);
  });

  it('evaluates deterministic Scenario Runner edge cases via compiled WASM binary', async () => {
    const wasm = await loadPipelineWasm();
    const width = 160;
    const height = 120;

    for (const sc of WORKBENCH_SCENARIOS) {
      wasm.resetTemporalState();
      const params = new Float32Array(
        wasm.memory.buffer,
        wasm.getParamPtr(),
        WORKBENCH_PARAM_COUNT
      );
      expect(params[PARAM_IDX.WIDTH]).toBeDefined();
      const snapshots: DualVisionTelemetrySnapshot[] = [];
      for (let seq = 0; seq < sc.frameCount; seq += 1) {
        packWorkbenchParams(params, sc.config, width, height);
        wasm.stepFrame(width, height, seq, 0);
        const metrics = new Float32Array(
          wasm.memory.buffer,
          wasm.getMetricsPtr(),
          WORKBENCH_METRICS_COUNT
        );
        snapshots.push(
          unpackMetricsSnapshot(
            metrics,
            seq,
            width,
            height,
            computeRequiredLinkMbps(sc.config.imager)
          )
        );
      }

      const result = evaluateScenarioAssertions(sc.id, sc.title, snapshots, sc.thresholds);
      expect(result.executedFrames).toBe(sc.frameCount);
      expect(result.assertions.length).toBeGreaterThanOrEqual(8);
      if (sc.id === 'serdes-burst-crc-drop') {
        expect(result.totalCrcErrors).toBeGreaterThan(0);
        expect(result.passed).toBe(false);
      }
      if (sc.id === 'tunnel-exit-hdr-glare') {
        expect(result.avgHumanClipPct).toBeGreaterThan(result.avgMachineClipPct);
        expect(result.passed).toBe(false);
      }
    }

    // Verify tuning Tunnel Exit HDR LTM recovers Human clipping cleanly
    const tunnelBaseline = WORKBENCH_SCENARIOS.find((s) => s.id === 'tunnel-exit-hdr-glare')!;
    const tunedConfig = structuredClone(tunnelBaseline.config);
    tunedConfig.imager.exposureMs = 11.2;
    tunedConfig.isp.ltmStrength = 0.85;
    tunedConfig.isp.highlightKnee = 0.85;

    wasm.resetTemporalState();
    const tunedFrames: DualVisionTelemetrySnapshot[] = [];
    for (let seq = 0; seq < 8; seq += 1) {
      const params = new Float32Array(
        wasm.memory.buffer,
        wasm.getParamPtr(),
        WORKBENCH_PARAM_COUNT
      );
      packWorkbenchParams(params, tunedConfig, width, height);
      wasm.stepFrame(width, height, seq, 0);
      const metrics = new Float32Array(
        wasm.memory.buffer,
        wasm.getMetricsPtr(),
        WORKBENCH_METRICS_COUNT
      );
      tunedFrames.push(unpackMetricsSnapshot(metrics, seq, width, height, 4000));
    }
    const tunedResult = evaluateScenarioAssertions(
      'tunnel-tuned',
      'Tuned',
      tunedFrames,
      tunnelBaseline.thresholds
    );
    expect(tunedResult.avgHumanClipPct).toBeLessThan(tunnelBaseline.thresholds.maxHumanClipPct);
    expect(tunedResult.assertions.filter((a) => !a.passed)).toEqual([]);
    expect(tunedResult.passed).toBe(true);
  });

  it('preserves raw Bayer brightness across holdLastOnDrop recovery without compounding AWB gains', async () => {
    const wasm = await loadPipelineWasm();
    const width = 160;
    const height = 120;
    const meanRgb = (buf: Uint8Array): number => {
      let sum = 0;
      for (let i = 0; i < buf.length; i += 4) {
        sum += buf[i]! + buf[i + 1]! + buf[i + 2]!;
      }
      return sum / ((buf.length / 4) * 3);
    };

    wasm.resetTemporalState();
    const cfgHealthy = createDefaultWorkbenchConfig();
    cfgHealthy.isp.awbRGain = 2.0;
    cfgHealthy.isp.awbBGain = 2.0;
    cfgHealthy.serdes.packetDropProb = 0;
    cfgHealthy.serdes.holdLastOnDrop = true;
    const params = new Float32Array(
      wasm.memory.buffer,
      wasm.getParamPtr(),
      WORKBENCH_PARAM_COUNT
    );
    packWorkbenchParams(params, cfgHealthy, width, height);
    wasm.stepFrame(width, height, 0, 0);
    const baselineHuman = new Uint8Array(
      wasm.memory.buffer,
      wasm.getHumanOutPtr(),
      width * height * 4
    ).slice();
    const baselineMean = meanRgb(baselineHuman);

    const cfgDrop = createDefaultWorkbenchConfig();
    cfgDrop.isp.awbRGain = 2.0;
    cfgDrop.isp.awbBGain = 2.0;
    cfgDrop.serdes.packetDropProb = 0.8;
    cfgDrop.serdes.holdLastOnDrop = true;
    for (let seq = 1; seq <= 15; seq += 1) {
      packWorkbenchParams(params, cfgDrop, width, height);
      wasm.stepFrame(width, height, seq, 0);
    }
    const droppedHuman = new Uint8Array(
      wasm.memory.buffer,
      wasm.getHumanOutPtr(),
      width * height * 4
    ).slice();
    const droppedMean = meanRgb(droppedHuman);

    expect(Math.abs(droppedMean - baselineMean)).toBeLessThan(15);
  });
});
