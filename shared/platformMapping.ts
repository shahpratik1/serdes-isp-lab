import type {
  DualVisionTelemetrySnapshot,
  ImagerControlConfig,
  SerdesFaultConfig,
} from './workbench.ts';

export type OsStackTarget =
  | 'linux_v4l2'
  | 'autosar_adaptive'
  | 'android_automotive'
  | 'qnx_neutrino';

export interface OsStackProfile {
  target: OsStackTarget;
  autosar: {
    transport: 'shm_zero_copy' | 'someip_udp';
    samplePoolDepth: number;
    phmDeadlineMs: number;
    phmAliveTolerance: number;
    execRestartPenaltyMs: number;
  };
  android: {
    consumerPath: 'surface_zero_copy' | 'ndk_imagereader_nnapi';
    grallocCpuReadOften: boolean;
    maxImagesPool: number;
    evsFastbootBypass: boolean;
  };
  qnx: {
    apsBudgetPct: number;
    rtPriority: number;
    ipcMode: 'pulse_shm_zero_copy' | 'msgsend_copy' | 'virtio_ivi_guest';
    asilLevel: 'ASIL-D' | 'ASIL-B' | 'QM';
    shmBlocks: number;
  };
}

export interface PlatformStageMappingRow {
  stageKey:
    | 'imager'
    | 'serdes_csi2'
    | 'capture_ingress'
    | 'isp_pipeline'
    | 'human_vision'
    | 'machine_vision'
    | 'safety_fault_hook';
  stageLabel: string;
  apiComponent: string;
  bufferMechanism: string;
  timingBudgetMs: number;
  liveLatencyMs: number;
  status: 'PASS' | 'WARN' | 'FAIL';
  isolationBoundary: string;
  faultReactionHook: string;
}

export interface PlatformTriggeredHook {
  id: string;
  severity: 'CRITICAL' | 'WARNING';
  sourceCondition: string;
  osAction: string;
  recoveryCostMs: number;
}

export interface OsStackMappingReport {
  target: OsStackTarget;
  targetLabel: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  asilOrSafetyClass: string;
  frameBudgetMs: number;
  liveTotalLatencyMs: number;
  headroomMs: number;
  bufferPoolFrames: number;
  bufferHeadroomFrames: number;
  zeroCopyEndToEnd: boolean;
  triggeredHooks: PlatformTriggeredHook[];
  stages: PlatformStageMappingRow[];
}

export function createDefaultOsStackProfile(
  target: OsStackTarget = 'autosar_adaptive'
): OsStackProfile {
  return {
    target,
    autosar: {
      transport: 'shm_zero_copy',
      samplePoolDepth: 8,
      phmDeadlineMs: 28,
      phmAliveTolerance: 1,
      execRestartPenaltyMs: 24,
    },
    android: {
      consumerPath: 'surface_zero_copy',
      grallocCpuReadOften: false,
      maxImagesPool: 6,
      evsFastbootBypass: true,
    },
    qnx: {
      apsBudgetPct: 35,
      rtPriority: 52,
      ipcMode: 'pulse_shm_zero_copy',
      asilLevel: 'ASIL-D',
      shmBlocks: 8,
    },
  };
}

function stageStatus(liveMs: number, budgetMs: number, faulted: boolean): 'PASS' | 'WARN' | 'FAIL' {
  if (faulted || liveMs > budgetMs * 1.15) return 'FAIL';
  if (liveMs > budgetMs * 0.9) return 'WARN';
  return 'PASS';
}

export function evaluateOsStackMapping(
  profile: OsStackProfile,
  telemetry: DualVisionTelemetrySnapshot,
  serdes: SerdesFaultConfig,
  imager: ImagerControlConfig
): OsStackMappingReport {
  const frameBudgetMs = Math.round((1000 / Math.max(1, imager.targetFps)) * 100) / 100;
  const hooks: PlatformTriggeredHook[] = [];
  const hasSerdesFault =
    telemetry.lockLost || telemetry.bandwidthOverrun || telemetry.crcErrors > 2 || telemetry.frameDropped;

  let extraIngressMs = 0;
  let extraDualMs = 0;
  let bufferPoolFrames = serdes.dmaQueueDepth;
  let zeroCopyEndToEnd = true;
  let asilOrSafetyClass = 'Linux BSP (Non-SafetyHost)';

  if (profile.target === 'autosar_adaptive') {
    asilOrSafetyClass = 'AUTOSAR Adaptive · ASIL-B / ASIL-D (ara::phm)';
    bufferPoolFrames = profile.autosar.samplePoolDepth;
    if (profile.autosar.transport === 'someip_udp') {
      zeroCopyEndToEnd = false;
      const payloadPenalty = (telemetry.requiredLinkMbps / 1200) * 3.8;
      extraIngressMs += payloadPenalty;
      if (telemetry.requiredLinkMbps > 1000) {
        hooks.push({
          id: 'SOMEIP_BW_OVERSUBSCRIPTION',
          severity: 'CRITICAL',
          sourceCondition: `${telemetry.requiredLinkMbps.toFixed(0)} Mbps RAW stream routed over SOME/IP UDP`,
          osAction: 'Switch ara::com binding to iceoryx / SHM zero-copy Skeleton-Proxy transport',
          recoveryCostMs: Math.round(payloadPenalty * 10) / 10,
        });
      }
    }

    if (telemetry.stageLatenciesMs.total + extraIngressMs > profile.autosar.phmDeadlineMs) {
      hooks.push({
        id: 'PHM_DEADLINE_EXPIRED',
        severity: 'CRITICAL',
        sourceCondition: `Live latency ${(telemetry.stageLatenciesMs.total + extraIngressMs).toFixed(1)} ms > PHM deadline ${profile.autosar.phmDeadlineMs} ms`,
        osAction: 'ara::phm SupervisedEntity reports DeadlineViolation -> ara::exec triggers FunctionGroup safe recovery',
        recoveryCostMs: profile.autosar.execRestartPenaltyMs,
      });
    }

    if (telemetry.lockLost || telemetry.frameDropped) {
      hooks.push({
        id: 'PHM_ALIVE_MISSED',
        severity: telemetry.lockLost ? 'CRITICAL' : 'WARNING',
        sourceCondition: telemetry.lockLost
          ? 'SerDes AEQ/PLL lock lost — CameraFrameEvent stopped'
          : 'Dropped frame missed ara::phm alive checkpoint window',
        osAction: 'Hold last valid safety frame in Perception Skeleton & command SerDes retrain',
        recoveryCostMs: telemetry.lockLost ? profile.autosar.execRestartPenaltyMs : 0,
      });
    }
  } else if (profile.target === 'android_automotive') {
    asilOrSafetyClass = profile.android.evsFastbootBypass
      ? 'AAOS EVS Early-Camera + AIDL HAL (QM)'
      : 'AAOS Camera2 Service / SurfaceFlinger (QM)';
    bufferPoolFrames = profile.android.maxImagesPool;

    if (profile.android.consumerPath === 'ndk_imagereader_nnapi') {
      extraDualMs += profile.android.grallocCpuReadOften ? 5.4 : 2.1;
      if (profile.android.grallocCpuReadOften) {
        zeroCopyEndToEnd = false;
      }
    }
    if (profile.android.maxImagesPool <= 4 && telemetry.vsyncJitterMs > 2.5) {
      hooks.push({
        id: 'CAMERA_BUFFER_STARVATION',
        severity: 'CRITICAL',
        sourceCondition: `maxImages=${profile.android.maxImagesPool} with ${telemetry.vsyncJitterMs.toFixed(2)} ms VSync jitter`,
        osAction: 'AIDL ICameraDeviceCallback drops BufferQueue slot -> expand AHardwareBuffer ring >= 6',
        recoveryCostMs: 6.5,
      });
    }
    if (telemetry.lockLost || telemetry.crcErrors > 3) {
      hooks.push({
        id: 'CAMERA_ERROR_DEVICE',
        severity: telemetry.lockLost ? 'CRITICAL' : 'WARNING',
        sourceCondition: telemetry.lockLost
          ? 'CSI-2/SerDes carrier lost on HAL physical link'
          : `${telemetry.crcErrors} CSI-2 CRC packet errors in HAL capture thread`,
        osAction: 'Notify CarEvsManager::EVS_SERVICE_ERROR and blank surround HMI tile to safe state',
        recoveryCostMs: 12.0,
      });
    }
  } else if (profile.target === 'qnx_neutrino') {
    asilOrSafetyClass = `QNX Neutrino Hypervisor · ${profile.qnx.asilLevel} Partition`;
    bufferPoolFrames = profile.qnx.shmBlocks;

    if (profile.qnx.ipcMode === 'msgsend_copy') {
      zeroCopyEndToEnd = false;
      extraDualMs += 4.2;
      hooks.push({
        id: 'QNX_MSGSEND_COPY_OVERHEAD',
        severity: 'WARNING',
        sourceCondition: 'Full image payload passed via synchronous MsgSend copy instead of shm_open',
        osAction: 'Pass handle/offset descriptor via MsgSend pulse over typed_mem zero-copy pool',
        recoveryCostMs: 4.2,
      });
    } else if (profile.qnx.ipcMode === 'virtio_ivi_guest') {
      zeroCopyEndToEnd = false;
      extraDualMs += 7.8;
      if (profile.qnx.asilLevel === 'ASIL-D') {
        hooks.push({
          id: 'QNX_FFI_ISOLATION_VIOLATION',
          severity: 'CRITICAL',
          sourceCondition: 'ASIL-D perception consumer routed through QM virtio IVI guest bridge',
          osAction: 'Pin Machine Vision consumer inside ASIL-D QNX safety VM using SMMU stage-2 isolation; keep IVI guest on Human HMI only',
          recoveryCostMs: 7.8,
        });
      }
    }
    if (profile.qnx.apsBudgetPct < 20) {
      hooks.push({
        id: 'QNX_APS_WINDOW_THROTTLE',
        severity: 'WARNING',
        sourceCondition: `APS critical partition CPU budget ${profile.qnx.apsBudgetPct}% under multi-cam load`,
        osAction: 'Increase Adaptive Partitioning Scheduler guaranteed CPU budget >= 30% for ISP/capture workers',
        recoveryCostMs: 3.5,
      });
    }
    if (hasSerdesFault) {
      hooks.push({
        id: 'QNX_SAFETY_PULSE_FAULT',
        severity: telemetry.lockLost ? 'CRITICAL' : 'WARNING',
        sourceCondition: 'SerDes/CSI-2 hardware fault detected in capture resource manager',
        osAction: 'Emit high-priority _PULSE_CODE_COIDDEATH / fault pulse to Safety Monitor daemon',
        recoveryCostMs: telemetry.lockLost ? 14.0 : 2.0,
      });
    }
  } else {
    asilOrSafetyClass = 'Embedded Linux V4L2 / Media Controller (Non-ASIL)';
    bufferPoolFrames = serdes.dmaQueueDepth;
    if (telemetry.dmaFreeDepth <= 1) {
      hooks.push({
        id: 'V4L2_VB2_STARVATION',
        severity: 'CRITICAL',
        sourceCondition: `vb2 free DMA buffers exhausted (free=${telemetry.dmaFreeDepth})`,
        osAction: 'Move CSI-2 IRQ off CPU0 & raise vb2-dma-contig ring depth >= 8',
        recoveryCostMs: 6.5,
      });
    }
  }

  const liveTotalLatencyMs =
    Math.round((telemetry.stageLatenciesMs.total + extraIngressMs + extraDualMs) * 100) / 100;
  const headroomMs = Math.round((frameBudgetMs - liveTotalLatencyMs) * 100) / 100;
  const bufferHeadroomFrames = Math.max(
    0,
    Math.min(bufferPoolFrames, telemetry.dmaFreeDepth + (bufferPoolFrames - serdes.dmaQueueDepth))
  );

  const stages = buildPlatformStages(
    profile,
    telemetry,
    serdes,
    imager,
    extraIngressMs,
    extraDualMs,
    frameBudgetMs
  );

  const hasCritHook = hooks.some((h) => h.severity === 'CRITICAL') || headroomMs < 0;
  const hasWarnHook = hooks.some((h) => h.severity === 'WARNING') || headroomMs < frameBudgetMs * 0.15;

  return {
    target: profile.target,
    targetLabel:
      profile.target === 'autosar_adaptive'
        ? 'AUTOSAR Adaptive'
        : profile.target === 'android_automotive'
          ? 'Android Automotive (AAOS)'
          : profile.target === 'qnx_neutrino'
            ? 'QNX Neutrino / Hypervisor'
            : 'Embedded Linux V4L2',
    status: hasCritHook ? 'FAIL' : hasWarnHook ? 'WARN' : 'PASS',
    asilOrSafetyClass,
    frameBudgetMs,
    liveTotalLatencyMs,
    headroomMs,
    bufferPoolFrames,
    bufferHeadroomFrames,
    zeroCopyEndToEnd,
    triggeredHooks: hooks,
    stages,
  };
}

function buildPlatformStages(
  profile: OsStackProfile,
  telemetry: DualVisionTelemetrySnapshot,
  serdes: SerdesFaultConfig,
  imager: ImagerControlConfig,
  extraIngressMs: number,
  extraDualMs: number,
  frameBudgetMs: number
): PlatformStageMappingRow[] {
  const ispMs = telemetry.stageLatenciesMs.isp;
  const serdesMs = telemetry.stageLatenciesMs.serdes;
  const dmaMs = Math.round((telemetry.stageLatenciesMs.dma + extraIngressMs) * 100) / 100;
  const dualMs = Math.round((telemetry.stageLatenciesMs.dualVision + extraDualMs) * 100) / 100;
  const imgMs = telemetry.stageLatenciesMs.imager;

  if (profile.target === 'autosar_adaptive') {
    return [
      {
        stageKey: 'imager',
        stageLabel: '01 · Image Sensor',
        apiComponent: `Sensor Driver Proxy (${imager.imagerId} RAW${imager.rawBitDepth})`,
        bufferMechanism: 'Sensor line-buffer / embedded registers',
        timingBudgetMs: Math.round(frameBudgetMs * 0.25 * 10) / 10,
        liveLatencyMs: imgMs,
        status: stageStatus(imgMs, frameBudgetMs * 0.3, false),
        isolationBoundary: 'Camera Sensor MCU / PMIC rail domain',
        faultReactionHook: 'I2C register watchdog & FSIN frame-sync check',
      },
      {
        stageKey: 'serdes_csi2',
        stageLabel: '02 · SerDes & CSI-2',
        apiComponent: `${serdes.protocol} Link Supervisor (${serdes.serdesPairId})`,
        bufferMechanism: `MIPI CSI-2 VC${serdes.virtualChannel} (${serdes.csiLanes}x${serdes.csiLaneRateMbps})`,
        timingBudgetMs: 3.0,
        liveLatencyMs: serdesMs,
        status: stageStatus(serdesMs, 3.0, telemetry.lockLost || telemetry.bandwidthOverrun || telemetry.crcErrors > 2),
        isolationBoundary: 'Hardware Coax/STP Channel',
        faultReactionHook: 'AEQ lock monitor -> ara::diag DTC + retrain event',
      },
      {
        stageKey: 'capture_ingress',
        stageLabel: '03 · Capture Ingress',
        apiComponent: `ara::com CameraSkeleton (${profile.autosar.transport})`,
        bufferMechanism:
          profile.autosar.transport === 'shm_zero_copy'
            ? `iceoryx / POSIX SHM pool (${profile.autosar.samplePoolDepth} samples)`
            : 'SOME/IP UDP serialized chunks (copy)',
        timingBudgetMs: 4.5,
        liveLatencyMs: dmaMs,
        status: stageStatus(dmaMs, 4.5, profile.autosar.transport === 'someip_udp' && telemetry.requiredLinkMbps > 1000),
        isolationBoundary: 'POSIX Process Memory / ara::core::Result guard',
        faultReactionHook: 'AllocateSample exhaustion -> DropSampleCounter + event log',
      },
      {
        stageKey: 'isp_pipeline',
        stageLabel: '04 · ISP Compute Node',
        apiComponent: 'ara::exec Supervised CameraIspApp',
        bufferMechanism: 'HW ISP / GPU zero-copy ping-pong descriptor',
        timingBudgetMs: 8.5,
        liveLatencyMs: ispMs,
        status: stageStatus(ispMs, 8.5, false),
        isolationBoundary: 'FunctionGroup CameraPipeline (RT FIFO)',
        faultReactionHook: 'ara::phm ReportCheckpoint (ISP_DONE)',
      },
      {
        stageKey: 'human_vision',
        stageLabel: '05A · Human HMI Fork',
        apiComponent: 'ara::com HmiDisplayProxy (LTM + sRGB)',
        bufferMechanism: 'Display compositor SHM surface (ASIL-QM)',
        timingBudgetMs: 3.5,
        liveLatencyMs: Math.round(dualMs * 0.55 * 100) / 100,
        status: stageStatus(dualMs * 0.55, 3.5, telemetry.humanHighlightClippingPct > 6),
        isolationBoundary: 'Infotainment Cluster Partition (QM)',
        faultReactionHook: 'Display stale-frame banner overlay on timeout',
      },
      {
        stageKey: 'machine_vision',
        stageLabel: '05B · Machine Perception Fork',
        apiComponent: 'ara::com PerceptionFrameProxy (Linear HDR)',
        bufferMechanism: 'Zero-copy tensor descriptor (ASIL-D)',
        timingBudgetMs: 4.0,
        liveLatencyMs: Math.round(dualMs * 0.65 * 100) / 100,
        status: stageStatus(dualMs * 0.65, 4.0, telemetry.machineBoxStabilityPct < 70),
        isolationBoundary: 'Safety Perception EM Process (ASIL-D)',
        faultReactionHook: 'Degraded confidence flag passed to AD Fusion',
      },
      {
        stageKey: 'safety_fault_hook',
        stageLabel: '06 · PHM Supervision & Safe State',
        apiComponent: `ara::phm (Deadline <= ${profile.autosar.phmDeadlineMs} ms) + ara::exec`,
        bufferMechanism: 'IPC health state machine (restart + safe-hold)',
        timingBudgetMs: profile.autosar.phmDeadlineMs,
        liveLatencyMs: Math.round((telemetry.stageLatenciesMs.total + extraIngressMs) * 100) / 100,
        status: stageStatus(
          telemetry.stageLatenciesMs.total + extraIngressMs,
          profile.autosar.phmDeadlineMs,
          telemetry.lockLost
        ),
        isolationBoundary: 'Platform Health Management Core Daemon',
        faultReactionHook: `GlobalSupervision -> SafeState / ProcessRestart (${profile.autosar.execRestartPenaltyMs} ms)`,
      },
    ];
  }

  if (profile.target === 'android_automotive') {
    return [
      {
        stageKey: 'imager',
        stageLabel: '01 · Image Sensor',
        apiComponent: `Kernel V4L2 Subdev (${imager.imagerId})`,
        bufferMechanism: 'Sensor exposure & AE/AWB metadata lines',
        timingBudgetMs: Math.round(frameBudgetMs * 0.25 * 10) / 10,
        liveLatencyMs: imgMs,
        status: stageStatus(imgMs, frameBudgetMs * 0.3, false),
        isolationBoundary: 'Linux Kernel Media Driver Space',
        faultReactionHook: 'Subdev I2C retry + notify CameraProvider HAL',
      },
      {
        stageKey: 'serdes_csi2',
        stageLabel: '02 · SerDes & CSI-2',
        apiComponent: `ICameraProvider / SerDes Bridge (${serdes.protocol})`,
        bufferMechanism: `CSI-2 VC${serdes.virtualChannel} (${serdes.csiLanes} lanes)`,
        timingBudgetMs: 3.0,
        liveLatencyMs: serdesMs,
        status: stageStatus(serdesMs, 3.0, telemetry.lockLost || telemetry.bandwidthOverrun),
        isolationBoundary: 'Vendor Camera HAL Process (SELinux isolated)',
        faultReactionHook: 'ICameraDeviceCallback::notify(ERROR_DEVICE)',
      },
      {
        stageKey: 'capture_ingress',
        stageLabel: '03 · AIDL HAL / BufferQueue',
        apiComponent: 'AIDL ICameraDeviceSession + Gralloc4',
        bufferMechanism: `AHardwareBuffer ring (maxImages=${profile.android.maxImagesPool})`,
        timingBudgetMs: 4.5,
        liveLatencyMs: dmaMs,
        status: stageStatus(dmaMs, 4.5, telemetry.dmaFreeDepth <= 1 && profile.android.maxImagesPool <= 4),
        isolationBoundary: 'Binder IPC FD Handle Transfer (zero-copy)',
        faultReactionHook: 'processCaptureResult buffer timeout -> skip request',
      },
      {
        stageKey: 'isp_pipeline',
        stageLabel: '04 · Camera3 / Vendor ISP',
        apiComponent: 'Vendor ISP Node / GPU Compute Shader',
        bufferMechanism: 'ION / DMA-BUF Heap backed AHardwareBuffer',
        timingBudgetMs: 8.5,
        liveLatencyMs: ispMs,
        status: stageStatus(ispMs, 8.5, false),
        isolationBoundary: 'AIDL HAL Native Threadpool',
        faultReactionHook: 'Fallback 3A calibration profile on metadata mismatch',
      },
      {
        stageKey: 'human_vision',
        stageLabel: '05A · Display Surface Fork',
        apiComponent: profile.android.evsFastbootBypass
          ? 'CarEvsService -> EvsDisplay (Early Boot)'
          : 'SurfaceTexture -> SurfaceFlinger HWC',
        bufferMechanism: 'AHARDWAREBUFFER_USAGE_GPU_SAMPLED_IMAGE',
        timingBudgetMs: 3.5,
        liveLatencyMs: Math.round(dualMs * 0.55 * 100) / 100,
        status: stageStatus(dualMs * 0.55, 3.5, false),
        isolationBoundary: 'Android Automotive Display Compositor',
        faultReactionHook: 'HWC blanks slot or renders rear-view caution banner',
      },
      {
        stageKey: 'machine_vision',
        stageLabel: '05B · NDK / NNAPI Consumer',
        apiComponent:
          profile.android.consumerPath === 'ndk_imagereader_nnapi'
            ? 'AImageReader_acquireLatestImage -> NNAPI'
            : 'GL/Vulkan External Texture Consumer',
        bufferMechanism: profile.android.grallocCpuReadOften
          ? 'GRALLOC_USAGE_SW_READ_OFTEN (CPU cache sync copy)'
          : 'Zero-copy HardwareBuffer NPU tensor import',
        timingBudgetMs: 5.0,
        liveLatencyMs: Math.round((dualMs + extraDualMs) * 100) / 100,
        status: stageStatus(dualMs + extraDualMs, 5.0, telemetry.machineBoxStabilityPct < 70),
        isolationBoundary: 'Native Perception / ML Delegate Process',
        faultReactionHook: 'Throttle inference cadence when BufferQueue < 2 free',
      },
      {
        stageKey: 'safety_fault_hook',
        stageLabel: '06 · EVS / Watchdog Supervisor',
        apiComponent: 'CarWatchdog + CarEvsService Health Monitor',
        bufferMechanism: 'Binder death recipient & frame cadence heartbeat',
        timingBudgetMs: frameBudgetMs,
        liveLatencyMs: Math.round((telemetry.stageLatenciesMs.total + extraDualMs) * 100) / 100,
        status: stageStatus(telemetry.stageLatenciesMs.total + extraDualMs, frameBudgetMs, telemetry.lockLost),
        isolationBoundary: 'Android System Server / Watchdog Daemon',
        faultReactionHook: 'Restart HAL session & signal telltale indicator',
      },
    ];
  }

  if (profile.target === 'qnx_neutrino') {
    return [
      {
        stageKey: 'imager',
        stageLabel: '01 · Image Sensor',
        apiComponent: `QNX Sensor Resource Manager (${imager.imagerId})`,
        bufferMechanism: 'MMAP I2C register bank + hardware FSIN pulse',
        timingBudgetMs: Math.round(frameBudgetMs * 0.25 * 10) / 10,
        liveLatencyMs: imgMs,
        status: stageStatus(imgMs, frameBudgetMs * 0.3, false),
        isolationBoundary: `QNX ${profile.qnx.asilLevel} Privileged Driver Domain`,
        faultReactionHook: 'InterruptAttachEvent sensor sync miss alarm',
      },
      {
        stageKey: 'serdes_csi2',
        stageLabel: '02 · SerDes & CSI-2',
        apiComponent: `devc-serdes / CSI-2 RX (${serdes.protocol})`,
        bufferMechanism: `IOMMU/SMMU pinned CSI-2 VC${serdes.virtualChannel}`,
        timingBudgetMs: 3.0,
        liveLatencyMs: serdesMs,
        status: stageStatus(serdesMs, 3.0, telemetry.lockLost || telemetry.bandwidthOverrun),
        isolationBoundary: 'SMMU Hardware DMA Aperture Isolation',
        faultReactionHook: 'ISR pulse -> SerDes link reset & CRC diagnostic latch',
      },
      {
        stageKey: 'capture_ingress',
        stageLabel: '03 · Zero-Copy SHM Pool',
        apiComponent: `QNX Capture Pool (${profile.qnx.ipcMode})`,
        bufferMechanism: `shm_open + POSIX_TYPED_MEM_ALLOCATE_CONTIG (${profile.qnx.shmBlocks} blocks)`,
        timingBudgetMs: 4.0,
        liveLatencyMs: dmaMs,
        status: stageStatus(dmaMs, 4.0, telemetry.dmaFreeDepth <= 1),
        isolationBoundary: 'Capability-checked RO/RW SHM descriptors',
        faultReactionHook: 'Block pool watermark -> pulse overrun event',
      },
      {
        stageKey: 'isp_pipeline',
        stageLabel: '04 · RT ISP Thread Pool',
        apiComponent: `SCHED_FIFO Prio=${profile.qnx.rtPriority} (APS ${profile.qnx.apsBudgetPct}%)`,
        bufferMechanism: 'Contiguous DMA physical pages',
        timingBudgetMs: 8.5,
        liveLatencyMs: ispMs,
        status: stageStatus(ispMs, 8.5, profile.qnx.apsBudgetPct < 20),
        isolationBoundary: 'QNX Adaptive Partitioning Scheduler (APS)',
        faultReactionHook: 'PPS / Channel watchdog switches to backup LUT',
      },
      {
        stageKey: 'human_vision',
        stageLabel: '05A · QNX Screen / IVI Guest',
        apiComponent:
          profile.qnx.ipcMode === 'virtio_ivi_guest'
            ? 'QNX Screen -> Virtio Guest Bridge'
            : 'QNX Screen Compositor (Display Window)',
        bufferMechanism: 'Read-only shared framebuffer handle',
        timingBudgetMs: 4.0,
        liveLatencyMs:
          Math.round((dualMs + (profile.qnx.ipcMode === 'virtio_ivi_guest' ? 4.0 : 0)) * 100) /
          100,
        status: stageStatus(
          dualMs + (profile.qnx.ipcMode === 'virtio_ivi_guest' ? 4.0 : 0),
          4.0,
          false
        ),
        isolationBoundary: 'Hypervisor Guest / Cluster Partition (QM)',
        faultReactionHook: 'Fallback hardware telltale / splash overlay',
      },
      {
        stageKey: 'machine_vision',
        stageLabel: '05B · ASIL-D Perception VM',
        apiComponent: `QNX Safety Consumer (${profile.qnx.asilLevel})`,
        bufferMechanism:
          profile.qnx.ipcMode === 'pulse_shm_zero_copy'
            ? 'MsgSendPulse + RO SHM zero-copy frame pointer'
            : profile.qnx.ipcMode,
        timingBudgetMs: 4.5,
        liveLatencyMs: Math.round((dualMs + extraDualMs) * 100) / 100,
        status: stageStatus(
          dualMs + extraDualMs,
          4.5,
          profile.qnx.ipcMode === 'virtio_ivi_guest' && profile.qnx.asilLevel === 'ASIL-D'
        ),
        isolationBoundary: `Microkernel MMU + SMMU ${profile.qnx.asilLevel} Boundary`,
        faultReactionHook: 'Hold perception validity bit low; prohibit QM write-back',
      },
      {
        stageKey: 'safety_fault_hook',
        stageLabel: '06 · Hypervisor Safety Monitor',
        apiComponent: 'HAM (High Availability Manager) + Microkernel Pulse',
        bufferMechanism: 'ClockPeriod tick + hardware watchdog ping',
        timingBudgetMs: frameBudgetMs,
        liveLatencyMs: Math.round((telemetry.stageLatenciesMs.total + extraDualMs) * 100) / 100,
        status: stageStatus(telemetry.stageLatenciesMs.total + extraDualMs, frameBudgetMs, telemetry.lockLost),
        isolationBoundary: 'QNX Safety Guardian Root Process',
        faultReactionHook: 'Isolate failing partition while keeping ASIL-D brake path up',
      },
    ];
  }

  // Embedded Linux V4L2 baseline mapping
  return [
    {
      stageKey: 'imager',
      stageLabel: '01 · Image Sensor',
      apiComponent: `v4l2_subdev (${imager.imagerId})`,
      bufferMechanism: 'I2C regmap + embedded metadata header',
      timingBudgetMs: Math.round(frameBudgetMs * 0.25 * 10) / 10,
      liveLatencyMs: imgMs,
      status: stageStatus(imgMs, frameBudgetMs * 0.3, false),
      isolationBoundary: 'Kernel media subdev',
      faultReactionHook: 'subdev error -> log dmesg & retry init',
    },
    {
      stageKey: 'serdes_csi2',
      stageLabel: '02 · SerDes & CSI-2',
      apiComponent: `Media Controller CSI-2 (${serdes.protocol})`,
      bufferMechanism: `VC${serdes.virtualChannel} (${serdes.csiLanes}x${serdes.csiLaneRateMbps})`,
      timingBudgetMs: 3.0,
      liveLatencyMs: serdesMs,
      status: stageStatus(serdesMs, 3.0, telemetry.lockLost || telemetry.bandwidthOverrun),
      isolationBoundary: 'Kernel IRQ handler',
      faultReactionHook: 'V4L2_EVENT_SOURCE_CHANGE / CRC counter increment',
    },
    {
      stageKey: 'capture_ingress',
      stageLabel: '03 · DMA-BUF / vb2',
      apiComponent: `videobuf2 (vb2-dma-contig, depth=${serdes.dmaQueueDepth})`,
      bufferMechanism: 'DMA-BUF file descriptor zero-copy ring',
      timingBudgetMs: 4.5,
      liveLatencyMs: dmaMs,
      status: stageStatus(dmaMs, 4.5, telemetry.dmaFreeDepth <= 1),
      isolationBoundary: 'Kernel-Userspace MMAP / DMABUF FD',
      faultReactionHook: 'vb2_dqbuf stall triggers queue starvation counter',
    },
    {
      stageKey: 'isp_pipeline',
      stageLabel: '04 · Userspace / HW ISP',
      apiComponent: 'libcamera / V4L2 M2M ISP Pipeline',
      bufferMechanism: 'DMABUF prime import',
      timingBudgetMs: 8.5,
      liveLatencyMs: ispMs,
      status: stageStatus(ispMs, 8.5, false),
      isolationBoundary: 'Userspace RT Thread (SCHED_RR)',
      faultReactionHook: 'Bypass failing LTM block cleanly',
    },
    {
      stageKey: 'human_vision',
      stageLabel: '05A · Human Display Fork',
      apiComponent: 'DRM/KMS Wayland Compositor',
      bufferMechanism: 'DMABUF KMS scanout plane',
      timingBudgetMs: 3.5,
      liveLatencyMs: Math.round(dualMs * 0.55 * 100) / 100,
      status: stageStatus(dualMs * 0.55, 3.5, false),
      isolationBoundary: 'Userspace Compositor Process',
      faultReactionHook: 'Hold previous KMS framebuffer on drop',
    },
    {
      stageKey: 'machine_vision',
      stageLabel: '05B · Machine Perception Fork',
      apiComponent: 'CUDA / Vulkan / TensorRT Inference Reader',
      bufferMechanism: 'DMABUF zero-copy GPU import',
      timingBudgetMs: 4.5,
      liveLatencyMs: Math.round(dualMs * 0.65 * 100) / 100,
      status: stageStatus(dualMs * 0.65, 4.5, telemetry.machineBoxStabilityPct < 70),
      isolationBoundary: 'Perception Daemon Process',
      faultReactionHook: 'Emit stale-frame warning to planner',
    },
    {
      stageKey: 'safety_fault_hook',
      stageLabel: '06 · Watchdog & Recovery',
      apiComponent: 'systemd / RT Health Monitor',
      bufferMechanism: 'FTrace / Perfetto trace marker hook',
      timingBudgetMs: frameBudgetMs,
      liveLatencyMs: telemetry.stageLatenciesMs.total,
      status: stageStatus(telemetry.stageLatenciesMs.total, frameBudgetMs, telemetry.lockLost),
      isolationBoundary: 'Single Linux Kernel Image',
      faultReactionHook: 'Reset V4L2 streamoff/streamon cycle',
    },
  ];
}
