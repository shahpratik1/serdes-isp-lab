import { describe, expect, it } from 'vitest';
import {
  buildConfig,
  applyAllTwinRecommendations,
  applyTwinRecommendation,
  exportBundle,
  exportMarkdownBrief,
  exportPerfettoTrace,
  getPreset,
  getPresets,
  simulate,
  twinResultToLatencyBudget,
  twinResultToPerfetto,
} from '../src/index';

describe('Twin presets', () => {
  it('returns all six built-in presets', () => {
    const presets = getPresets();
    expect(presets).toHaveLength(6);
    expect(presets.map((p) => p.id)).toEqual([
      'healthy_d65',
      'fault_crc_drop',
      'fault_dma_starvation',
      'fault_awb_regression',
      'fault_link_margin',
      'fault_vc_collision',
    ]);
  });

  it('finds a preset by id', () => {
    const p = getPreset('healthy_d65');
    expect(p?.id).toBe('healthy_d65');
    expect(p?.fault).toBe('none');
    expect(getPreset('does_not_exist')).toBeUndefined();
  });
});

describe('Twin simulation', () => {
  it('healthy preset passes with no DTCs', () => {
    const config = buildConfig(getPreset('healthy_d65')!, { scenarioId: 'healthy_d65' });
    const result = simulate(config);
    expect(result.overallStatus).toBe('PASS');
    expect(result.dtc).toEqual([]);
    expect(result.frames).toHaveLength(120);
    expect(result.linkHealth.linkLocked).toBe(true);
    expect(twinResultToLatencyBudget(result).map((entry) => entry.status)).toEqual([
      'OK',
      'OK',
      'OK',
      'OK',
    ]);
  });

  it('crc_drop preset fails with C1A001 and C1A002', () => {
    const config = buildConfig(getPreset('fault_crc_drop')!, { scenarioId: 'fault_crc_drop' });
    const result = simulate(config);
    expect(result.overallStatus).toBe('FAIL');
    expect(result.dtc).toContain('C1A001');
    expect(result.dtc).toContain('C1A002');
    expect(result.linkHealth.crcErrors).toBeGreaterThan(0);
  });

  it('dma_starvation preset fails with C1A005', () => {
    const config = buildConfig(getPreset('fault_dma_starvation')!, {
      scenarioId: 'fault_dma_starvation',
    });
    const result = simulate(config);
    expect(result.overallStatus).toBe('FAIL');
    expect(result.dtc).toContain('C1A005');
    const dropped = result.frames.filter((f) => f.dropped);
    expect(dropped.length).toBeGreaterThan(0);
  });

  it('awb_regression preset fails with C1A008', () => {
    const config = buildConfig(getPreset('fault_awb_regression')!, {
      scenarioId: 'fault_awb_regression',
    });
    const result = simulate(config);
    expect(result.overallStatus).toBe('FAIL');
    expect(result.dtc).toContain('C1A008');
    expect(result.isp.awbDeltaE).toBeGreaterThan(4.0);
  });

  it('link_margin preset fails with C1A001', () => {
    const config = buildConfig(getPreset('fault_link_margin')!, {
      scenarioId: 'fault_link_margin',
    });
    const result = simulate(config);
    expect(result.overallStatus).toBe('FAIL');
    expect(result.dtc).toContain('C1A001');
    expect(result.linkHealth.linkMarginDb).toBeLessThan(5.0);
  });

  it('vc_collision preset fails with C1A003', () => {
    const config = buildConfig(getPreset('fault_vc_collision')!, {
      scenarioId: 'fault_vc_collision',
    });
    const result = simulate(config);
    expect(result.overallStatus).toBe('FAIL');
    expect(result.dtc).toContain('C1A003');
  });

  it('is deterministic — same config yields same result', () => {
    const config = buildConfig(getPreset('fault_crc_drop')!, { scenarioId: 'det' });
    const a = simulate(config);
    const b = simulate(config);
    expect(a).toEqual(b);
  });

  it('buildConfig applies overrides', () => {
    const preset = getPreset('healthy_d65')!;
    const config = buildConfig(preset, {
      scenarioId: 'custom',
      illuminant: 'A',
      analogueGain: 4.0,
      frameCount: 60,
    });
    expect(config.scenarioId).toBe('custom');
    expect(config.illuminant).toBe('A');
    expect(config.analogueGain).toBe(4.0);
    expect(config.frameCount).toBe(60);
    expect(config.fps).toBe(30);
  });
});

describe('Twin exports', () => {
  const config = buildConfig(getPreset('fault_crc_drop')!, { scenarioId: 'export_test' });
  const result = simulate(config);

  it('exportBundle is valid JSON marked simulated', () => {
    const json = exportBundle(result);
    const parsed = JSON.parse(json);
    expect(parsed.twin_metadata.simulated).toBe(true);
    expect(parsed.twin_metadata.source).toContain('Twin');
    expect(parsed.id).toBe('export_test');
    expect(parsed.serdes.scenario_id).toBe('export_test');
    expect(parsed.trace.scenario_id).toBe('export_test');
    expect(parsed.isp.scenario_id).toBe('export_test');
  });

  describe('Twin recommendation application', () => {
    it.each([
      'fault_crc_drop',
      'fault_dma_starvation',
      'fault_awb_regression',
      'fault_link_margin',
      'fault_vc_collision',
    ])('reruns %s with all recommended mitigations applied', (presetId) => {
      const preset = getPreset(presetId)!;
      const original = simulate(buildConfig(preset, { scenarioId: presetId }));
      const revised = applyAllTwinRecommendations(original);

      expect(revised.overallStatus).toBe('PASS');
      expect(revised.dtc).toEqual([]);
      expect(revised.config.fault).toBe('none');
      expect(twinResultToLatencyBudget(revised).every((entry) => entry.status !== 'FAIL')).toBe(true);
    });

    it('applies one recommendation and reruns the revised configuration', () => {
      const original = simulate(buildConfig(getPreset('fault_awb_regression')!));
      const revised = applyTwinRecommendation(original, 'REC-ISP-001');

      expect(revised.config.ispTuning).toBe('tuned');
      expect(revised.config.fault).toBe('none');
      expect(revised.isp.awbDeltaE).toBeLessThan(4);
      expect(revised.overallStatus).toBe('PASS');
    });

    it('cooling recommendation resolves the modeled thermal CRC fault', () => {
      const original = simulate(buildConfig(getPreset('fault_crc_drop')!));
      const revised = applyTwinRecommendation(original, 'REC-THERMAL-001');

      expect(revised.config.temperatureC).toBe(85);
      expect(revised.config.fault).toBe('none');
      expect(revised.overallStatus).toBe('PASS');
    });

    it('rejects recommendation IDs not present in the result', () => {
      const original = simulate(buildConfig(getPreset('healthy_d65')!));
      expect(() => applyTwinRecommendation(original, 'missing')).toThrow(
        'Recommendation missing is not present in this result',
      );
    });

    it('raises SerDes rate enough to bring bandwidth below the warning threshold', () => {
      const config = buildConfig(getPreset('healthy_d65')!, {
        serdesLinkRateMbps: 2500,
      });
      const original = simulate(config);
      expect(original.recommendations.map((rec) => rec.rule)).toContain('C1A011');

      const revised = applyTwinRecommendation(original, 'REC-SERDES-001');
      expect(revised.linkHealth.bandwidthUtilizationPct).toBeLessThanOrEqual(80);
      expect(revised.overallStatus).toBe('PASS');
    });
  });

  it('exportMarkdownBrief contains simulated notice', () => {
    const md = exportMarkdownBrief(result);
    expect(md).toContain('SIMULATED DATA');
    expect(md).toContain('No measurements come from real hardware');
    expect(md).toContain('C1A001');
    expect(md).toContain('## Overall Status');
  });

  it('exportPerfettoTrace is valid JSON marked simulated', () => {
    const json = exportPerfettoTrace(result);
    const parsed = JSON.parse(json);
    expect(Array.isArray(parsed)).toBe(true);
    const notice = parsed[0];
    expect(notice.cat).toBe('twin.metadata');
    expect(notice.args.simulated).toBe(true);
    expect(notice.args.notice).toContain('SIMULATED DATA');
  });

  it('twinResultToPerfetto returns frame events', () => {
    const events = twinResultToPerfetto(result);
    const frameEvents = events.filter((e) => e.name === 'frame_capture');
    expect(frameEvents).toHaveLength(120);
    const serdesEvents = events.filter((e) => e.name === 'link_transfer');
    expect(serdesEvents).toHaveLength(120);
  });

  it('twinResultToLatencyBudget returns four stages', () => {
    const budget = twinResultToLatencyBudget(result);
    expect(budget).toHaveLength(4);
    const stages = budget.map((b) => b.stage);
    expect(stages).toEqual([
      'Sensor capture',
      'SerDes link',
      'V4L2 / DMA-BUF',
      'ISP pipeline',
    ]);
    for (const entry of budget) {
      expect(['OK', 'WARN', 'FAIL']).toContain(entry.status);
      expect(entry.headroomMs).toBeCloseTo(entry.budgetMs - entry.measuredMs, 2);
    }
  });
});
