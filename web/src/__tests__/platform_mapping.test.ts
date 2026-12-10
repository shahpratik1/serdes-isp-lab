import { describe, expect, it } from 'vitest';
import {
  createDefaultOsStackProfile,
  evaluateOsStackMapping,
} from '../../../shared/platformMapping';
import { createDefaultWorkbenchConfig, type DualVisionTelemetrySnapshot } from '../../../shared/workbench';

function mockTelemetry(overrides: Partial<DualVisionTelemetrySnapshot> = {}): DualVisionTelemetrySnapshot {
  return {
    seq: 10,
    width: 480,
    height: 270,
    engineMode: 'wasm-worker',
    humanHist: Array(32).fill(3.125),
    machineHist: Array(32).fill(3.125),
    humanHighlightClippingPct: 0.9,
    machineHighlightClippingPct: 0.2,
    shadowNoiseFloorDb: -41,
    edgeMtf50: 0.34,
    awbDeltaE: 1.7,
    linkEffectiveMbps: 3583,
    linkCapacityMbps: 6000,
    requiredLinkMbps: 3583,
    bandwidthUtilizationPct: 59.7,
    bandwidthOverrun: false,
    crcErrors: 0,
    eccCorrected: 0,
    packetDrops: 0,
    lockLost: false,
    lockRecoveryFrames: 0,
    frameDropped: false,
    vsyncJitterMs: 0.4,
    dmaFreeDepth: 6,
    stageLatenciesMs: {
      imager: 5.2,
      serdes: 1.2,
      dma: 1.8,
      isp: 4.1,
      dualVision: 1.6,
      total: 13.9,
    },
    machineConfidenceAvg: 0.92,
    machineBoxStabilityPct: 96.5,
    rois: [],
    ...overrides,
  };
}

describe('AUTOSAR Adaptive, Android Automotive & QNX Neutrino Platform Mapping', () => {
  it('maps nominal telemetry cleanly across AUTOSAR Adaptive, Android Automotive & QNX Neutrino', () => {
    const cfg = createDefaultWorkbenchConfig();
    const tele = mockTelemetry();

    for (const target of [
      'autosar_adaptive',
      'android_automotive',
      'qnx_neutrino',
      'linux_v4l2',
    ] as const) {
      const profile = createDefaultOsStackProfile(target);
      const report = evaluateOsStackMapping(profile, tele, cfg.serdes, cfg.imager);
      expect(report.status).toBe('PASS');
      expect(report.stages).toHaveLength(7);
      expect(report.triggeredHooks).toHaveLength(0);
      expect(report.zeroCopyEndToEnd).toBe(true);
    }
  });

  it('flags PHM_DEADLINE_EXPIRED and SOMEIP_BW_OVERSUBSCRIPTION on AUTOSAR Adaptive fault injection', () => {
    const cfg = createDefaultWorkbenchConfig();
    const profile = createDefaultOsStackProfile('autosar_adaptive');
    profile.autosar.transport = 'someip_udp';
    profile.autosar.phmDeadlineMs = 20;

    const tele = mockTelemetry({
      lockLost: true,
      stageLatenciesMs: { imager: 6, serdes: 15, dma: 4, isp: 5, dualVision: 2, total: 32 },
    });
    const report = evaluateOsStackMapping(profile, tele, cfg.serdes, cfg.imager);
    expect(report.status).toBe('FAIL');
    expect(report.zeroCopyEndToEnd).toBe(false);
    const ids = report.triggeredHooks.map((h) => h.id);
    expect(ids).toContain('SOMEIP_BW_OVERSUBSCRIPTION');
    expect(ids).toContain('PHM_DEADLINE_EXPIRED');
    expect(ids).toContain('PHM_ALIVE_MISSED');
  });

  it('flags Android Automotive CAMERA_BUFFER_STARVATION and QNX ASIL-D FFI isolation violations', () => {
    const cfg = createDefaultWorkbenchConfig();

    const androidProfile = createDefaultOsStackProfile('android_automotive');
    androidProfile.android.maxImagesPool = 3;
    androidProfile.android.consumerPath = 'ndk_imagereader_nnapi';
    androidProfile.android.grallocCpuReadOften = true;
    const androidReport = evaluateOsStackMapping(
      androidProfile,
      mockTelemetry({ vsyncJitterMs: 5.5, crcErrors: 6 }),
      cfg.serdes,
      cfg.imager
    );
    expect(androidReport.status).toBe('FAIL');
    expect(androidReport.zeroCopyEndToEnd).toBe(false);
    expect(androidReport.triggeredHooks.map((h) => h.id)).toContain('CAMERA_BUFFER_STARVATION');
    expect(androidReport.triggeredHooks.map((h) => h.id)).toContain('CAMERA_ERROR_DEVICE');

    const qnxProfile = createDefaultOsStackProfile('qnx_neutrino');
    qnxProfile.qnx.asilLevel = 'ASIL-D';
    qnxProfile.qnx.ipcMode = 'virtio_ivi_guest';
    qnxProfile.qnx.apsBudgetPct = 15;
    const qnxReport = evaluateOsStackMapping(qnxProfile, mockTelemetry(), cfg.serdes, cfg.imager);
    expect(qnxReport.status).toBe('FAIL');
    expect(qnxReport.triggeredHooks.map((h) => h.id)).toContain('QNX_FFI_ISOLATION_VIOLATION');
    expect(qnxReport.triggeredHooks.map((h) => h.id)).toContain('QNX_APS_WINDOW_THROTTLE');
  });
});
