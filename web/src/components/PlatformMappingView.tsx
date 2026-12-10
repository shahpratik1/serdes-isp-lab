import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Layers, ShieldAlert } from 'lucide-react';
import {
  createDefaultOsStackProfile,
  evaluateOsStackMapping,
  type OsStackProfile,
  type OsStackTarget,
} from '../../../shared/platformMapping';
import {
  computeRequiredLinkMbps,
  type DualVisionTelemetrySnapshot,
  type WorkbenchPipelineConfig,
} from '../../../shared/workbench';

interface PlatformMappingViewProps {
  config: WorkbenchPipelineConfig;
  liveTelemetry: DualVisionTelemetrySnapshot | null;
}

const TARGET_TABS: { id: OsStackTarget; label: string; badge: string }[] = [
  { id: 'autosar_adaptive', label: 'AUTOSAR Adaptive', badge: 'ara::com · ara::phm' },
  { id: 'android_automotive', label: 'Android Automotive (AAOS)', badge: 'AIDL HAL · AHardwareBuffer' },
  { id: 'qnx_neutrino', label: 'QNX Neutrino / Hypervisor', badge: 'APS · shm_open · ASIL-D' },
  { id: 'linux_v4l2', label: 'Embedded Linux V4L2', badge: 'vb2 · DMA-BUF' },
];

function synthesizeTelemetryFromConfig(config: WorkbenchPipelineConfig): DualVisionTelemetrySnapshot {
  const reqMbps = computeRequiredLinkMbps(config.imager);
  const overrun = reqMbps > config.serdes.capacityMbps;
  const lockLost = config.serdes.lockLossProb >= 0.2;
  const jitter = config.serdes.timingJitterMs;
  const crc = config.serdes.burstErrorRate > 0.3 ? 5 : 0;
  const serdesMs = 1.2 + crc * 0.25 + (lockLost ? 14 : 0);
  const dmaMs = 1.4 + jitter + (config.serdes.dmaQueueDepth <= 3 ? 6.5 : 0);
  const ispMs = 4.2 + config.isp.denoiseSpatial * 2.0;
  const dualMs = 1.8;
  const imagerMs = 6.2;
  const total = Math.round((imagerMs + serdesMs + dmaMs + ispMs + dualMs) * 100) / 100;

  return {
    seq: 1,
    width: 480,
    height: 270,
    engineMode: 'wasm-worker',
    humanHist: Array(32).fill(3.125),
    machineHist: Array(32).fill(3.125),
    humanHighlightClippingPct: 1.2,
    machineHighlightClippingPct: 0.4,
    shadowNoiseFloorDb: -40.5,
    edgeMtf50: 0.34,
    awbDeltaE: 1.9,
    linkEffectiveMbps: reqMbps,
    linkCapacityMbps: config.serdes.capacityMbps,
    requiredLinkMbps: reqMbps,
    bandwidthUtilizationPct: Math.round((reqMbps / config.serdes.capacityMbps) * 1000) / 10,
    bandwidthOverrun: overrun,
    crcErrors: crc,
    eccCorrected: 0,
    packetDrops: lockLost ? 4 : 0,
    lockLost,
    lockRecoveryFrames: lockLost ? 2 : 0,
    frameDropped: lockLost,
    vsyncJitterMs: jitter,
    dmaFreeDepth: Math.max(0, config.serdes.dmaQueueDepth - (jitter > 4 ? 5 : 2)),
    stageLatenciesMs: {
      imager: imagerMs,
      serdes: serdesMs,
      dma: dmaMs,
      isp: ispMs,
      dualVision: dualMs,
      total,
    },
    machineConfidenceAvg: lockLost ? 0.1 : 0.89,
    machineBoxStabilityPct: lockLost ? 20 : Math.max(40, 96 - jitter * 3),
    rois: [],
  };
}

export function PlatformMappingView({ config, liveTelemetry }: PlatformMappingViewProps) {
  const [profile, setProfile] = useState<OsStackProfile>(() =>
    createDefaultOsStackProfile('autosar_adaptive')
  );

  const telemetry = useMemo(
    () => liveTelemetry ?? synthesizeTelemetryFromConfig(config),
    [liveTelemetry, config]
  );

  const report = useMemo(
    () => evaluateOsStackMapping(profile, telemetry, config.serdes, config.imager),
    [profile, telemetry, config]
  );

  const comparisonReports = useMemo(
    () =>
      (['autosar_adaptive', 'android_automotive', 'qnx_neutrino'] as OsStackTarget[]).map((t) =>
        evaluateOsStackMapping(
          { ...profile, target: t },
          telemetry,
          config.serdes,
          config.imager
        )
      ),
    [profile, telemetry, config]
  );

  const handleExportMappingJson = () => {
    const blob = new Blob([JSON.stringify({ profile, report, comparisonReports }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `serdeslens_platform_mapping_${profile.target}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <section className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 shadow-sm">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
            <Layers className="h-4 w-4 text-sky-500" />
            AUTOSAR Adaptive · Android Automotive · QNX Neutrino Alignment
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Dynamically maps the live camera chain timing budget, buffer pools, zero-copy domains,
            and fault-reaction hooks to production automotive OS stacks.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportMappingJson}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium hover:bg-[var(--bg-subtle)]"
        >
          <Download className="h-3.5 w-3.5" />
          Export Platform JSON
        </button>
      </section>

      {/* Target Switcher */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {TARGET_TABS.map((t) => {
          const active = profile.target === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setProfile((prev) => ({ ...prev, target: t.id }))}
              className={`rounded-2xl border p-3 text-left transition ${
                active
                  ? 'border-sky-500 bg-sky-500/10 shadow-sm'
                  : 'surface-card hover:border-sky-500/40'
              }`}
            >
              <div className="text-xs font-bold text-[var(--text-primary)]">{t.label}</div>
              <div className="mt-1 font-mono text-[10px] text-[var(--text-secondary)]">{t.badge}</div>
            </button>
          );
        })}
      </div>

      {/* Platform Controls + Health Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="surface-card space-y-3 rounded-2xl p-4 shadow-sm lg:col-span-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Target Configuration Knobs
          </h3>

          {profile.target === 'autosar_adaptive' && (
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">ara::com Transport Binding</span>
                <select
                  value={profile.autosar.transport}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      autosar: {
                        ...p.autosar,
                        transport: e.target.value as 'shm_zero_copy' | 'someip_udp',
                      },
                    }))
                  }
                  className="theme-input w-full rounded-xl px-3 py-2 text-xs"
                >
                  <option value="shm_zero_copy">iceoryx / SHM Zero-Copy (Recommended)</option>
                  <option value="someip_udp">SOME/IP UDP Serialization (High Copy Cost)</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  ara::phm Deadline (ms): {profile.autosar.phmDeadlineMs} ms
                </span>
                <input
                  type="range"
                  min={12}
                  max={40}
                  step={1}
                  value={profile.autosar.phmDeadlineMs}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      autosar: { ...p.autosar, phmDeadlineMs: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-sky-600"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Sample Pool Depth: {profile.autosar.samplePoolDepth}
                </span>
                <input
                  type="range"
                  min={3}
                  max={16}
                  step={1}
                  value={profile.autosar.samplePoolDepth}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      autosar: { ...p.autosar, samplePoolDepth: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-sky-600"
                />
              </label>
            </div>
          )}

          {profile.target === 'android_automotive' && (
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">HAL Consumer Path</span>
                <select
                  value={profile.android.consumerPath}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      android: {
                        ...p.android,
                        consumerPath: e.target.value as 'surface_zero_copy' | 'ndk_imagereader_nnapi',
                      },
                    }))
                  }
                  className="theme-input w-full rounded-xl px-3 py-2 text-xs"
                >
                  <option value="surface_zero_copy">SurfaceTexture / HWC Zero-Copy</option>
                  <option value="ndk_imagereader_nnapi">NDK ImageReader -&gt; NNAPI ML</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  AHardwareBuffer maxImages Pool: {profile.android.maxImagesPool}
                </span>
                <input
                  type="range"
                  min={2}
                  max={12}
                  step={1}
                  value={profile.android.maxImagesPool}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      android: { ...p.android, maxImagesPool: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-sky-600"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={profile.android.grallocCpuReadOften}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      android: { ...p.android, grallocCpuReadOften: e.target.checked },
                    }))
                  }
                />
                GRALLOC_USAGE_SW_READ_OFTEN (Forces CPU cache flush)
              </label>
            </div>
          )}

          {profile.target === 'qnx_neutrino' && (
            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">IPC & VM Memory Boundary</span>
                <select
                  value={profile.qnx.ipcMode}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      qnx: {
                        ...p.qnx,
                        ipcMode: e.target.value as
                          | 'pulse_shm_zero_copy'
                          | 'msgsend_copy'
                          | 'virtio_ivi_guest',
                      },
                    }))
                  }
                  className="theme-input w-full rounded-xl px-3 py-2 text-xs"
                >
                  <option value="pulse_shm_zero_copy">Pulse + shm_open Zero-Copy (ASIL-D)</option>
                  <option value="msgsend_copy">Synchronous MsgSend Copy</option>
                  <option value="virtio_ivi_guest">Virtio IVI Guest Bridge</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  APS Partition CPU Budget: {profile.qnx.apsBudgetPct}%
                </span>
                <input
                  type="range"
                  min={10}
                  max={60}
                  step={5}
                  value={profile.qnx.apsBudgetPct}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      qnx: { ...p.qnx, apsBudgetPct: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-sky-600"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  Target ASIL Partition
                </span>
                <select
                  value={profile.qnx.asilLevel}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      qnx: { ...p.qnx, asilLevel: e.target.value as 'ASIL-D' | 'ASIL-B' | 'QM' },
                    }))
                  }
                  className="theme-input w-full rounded-xl px-3 py-2 text-xs"
                >
                  <option value="ASIL-D">ASIL-D (Safety Perception)</option>
                  <option value="ASIL-B">ASIL-B (Surround View)</option>
                  <option value="QM">QM (IVI Cluster)</option>
                </select>
              </label>
            </div>
          )}

          {profile.target === 'linux_v4l2' && (
            <p className="text-xs text-[var(--text-secondary)]">
              Uses `vb2-dma-contig` ring depth ({config.serdes.dmaQueueDepth} buffers) and VSync
              timing jitter ({telemetry.vsyncJitterMs.toFixed(2)} ms) directly from the active SerDes
              Workbench configuration.
            </p>
          )}
        </div>

        {/* Target Evaluation & Triggered Fault Hooks */}
        <div className="surface-card space-y-3 rounded-2xl p-4 shadow-sm lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-[var(--text-primary)]">{report.targetLabel}</div>
              <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                {report.asilOrSafetyClass}
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-xs font-bold ${
                report.status === 'PASS'
                  ? 'pill-ok'
                  : report.status === 'WARN'
                    ? 'pill-warn'
                    : 'pill-crit'
              }`}
            >
              {report.status === 'PASS' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {report.status} · Headroom {report.headroomMs} ms
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[10px] text-[var(--text-secondary)]">Live / Budget</div>
              <div className="font-mono text-sm font-bold">
                {report.liveTotalLatencyMs} / {report.frameBudgetMs} ms
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[10px] text-[var(--text-secondary)]">Buffer Headroom</div>
              <div className="font-mono text-sm font-bold">
                {report.bufferHeadroomFrames} / {report.bufferPoolFrames} frames
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[10px] text-[var(--text-secondary)]">End-to-End Zero Copy</div>
              <div className="font-mono text-sm font-bold">
                {report.zeroCopyEndToEnd ? 'YES' : 'NO (Copy Penalty)'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-subtle)] p-2.5">
              <div className="text-[10px] text-[var(--text-secondary)]">Triggered OS Hooks</div>
              <div className="font-mono text-sm font-bold">{report.triggeredHooks.length}</div>
            </div>
          </div>

          {report.triggeredHooks.length > 0 && (
            <div className="space-y-1.5">
              {report.triggeredHooks.map((hook) => (
                <div
                  key={hook.id}
                  className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
                    hook.severity === 'CRITICAL' ? 'pill-crit' : 'pill-warn'
                  }`}
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <span className="font-mono font-bold">{hook.id}</span> — {hook.sourceCondition}{' '}
                    <span className="font-medium">Action: {hook.osAction}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 7-Stage Pipeline Alignment Table */}
          <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-2.5 py-2">Stage</th>
                  <th className="px-2.5 py-2">OS API / Component</th>
                  <th className="px-2.5 py-2">Buffer / Memory Pool</th>
                  <th className="px-2.5 py-2">Live / Budget</th>
                  <th className="px-2.5 py-2">Fault Reaction Hook</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {report.stages.map((st) => (
                  <tr key={st.stageKey}>
                    <td className="px-2.5 py-2 font-semibold">{st.stageLabel}</td>
                    <td className="px-2.5 py-2 font-mono">{st.apiComponent}</td>
                    <td className="px-2.5 py-2">{st.bufferMechanism}</td>
                    <td className="px-2.5 py-2 font-mono">
                      <span
                        className={
                          st.status === 'FAIL'
                            ? 'font-bold text-rose-500'
                            : st.status === 'WARN'
                              ? 'font-bold text-amber-500'
                              : 'text-emerald-500'
                        }
                      >
                        {st.liveLatencyMs} / {st.timingBudgetMs} ms ({st.status})
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-[var(--text-secondary)]">
                      {st.faultReactionHook}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Side-by-Side 3-Target Executive Summary */}
      <section className="surface-card rounded-2xl p-4 shadow-sm">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
          Side-by-Side Target Stack Readiness Under Current Telemetry
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {comparisonReports.map((c) => (
            <div
              key={c.target}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold">{c.targetLabel}</span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                    c.status === 'PASS' ? 'pill-ok' : c.status === 'WARN' ? 'pill-warn' : 'pill-crit'
                  }`}
                >
                  {c.status}
                </span>
              </div>
              <div className="mt-1 font-mono text-[10px] text-[var(--text-secondary)]">
                Latency: {c.liveTotalLatencyMs} ms (Headroom {c.headroomMs} ms) · Zero-Copy:{' '}
                {c.zeroCopyEndToEnd ? 'Yes' : 'No'} · Hooks: {c.triggeredHooks.length}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
