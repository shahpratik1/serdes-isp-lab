import type {
  DiagnosticFinding,
  IncidentSeverity,
  LinuxTraceLog,
  TraceReport,
  VerdictStatus,
} from '../diagnostics';

const OWNER_KERNEL = 'Embedded Linux BSP / V4L2 Media & RT Kernel Team';
const OWNER_SERDES = 'SerDes / Physical Link & CSI-2 Receiver Team';

function maxArray(values: number[]): number {
  let maxVal = -Infinity;
  for (const v of values) {
    if (v > maxVal) maxVal = v;
  }
  return maxVal;
}

function minArray(values: number[]): number {
  let minVal = Infinity;
  for (const v of values) {
    if (v < minVal) minVal = v;
  }
  return minVal;
}

function roundNum(val: number, digits = 2): number {
  const factor = 10 ** digits;
  const r = Math.round(val * factor) / factor;
  return r === 0 ? 0 : r;
}

function percentile(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  if (ordered.length === 1) return ordered[0];
  const rank = (ordered.length - 1) * (pct / 100);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  if (low === high) return ordered[low];
  const weight = rank - low;
  return ordered[low] * (1 - weight) + ordered[high] * weight;
}

export function analyzeLinuxTrace(trace: LinuxTraceLog): TraceReport {
  const findings: DiagnosticFinding[] = [];
  const targetFps = trace.target_fps || 30;
  const cadenceMs = roundNum(1000 / targetFps, 2);
  const frames = trace.frames ?? [];
  const events = trace.events ?? [];
  const pcap = trace.pcap_csi_summary ?? { csi_crc_errors: 0, csi_ecc_errors: 0 };
  const allocator = trace.v4l2?.allocator ?? 'vb2-dma-contig';
  const dmabufRingSize = trace.v4l2?.dmabuf_ring_size ?? 4;

  // 1. Frame Drops
  const droppedIds: number[] = [];
  const presentIds: number[] = [];
  frames.forEach((f, idx) => {
    const fid = f.frame_id ?? idx;
    presentIds.push(fid);
    if (f.dropped === true) {
      droppedIds.push(fid);
    }
  });
  let gapCount = 0;
  if (
    droppedIds.length === 0 &&
    presentIds.length >= 2 &&
    frames.every((f) => f.frame_id !== undefined)
  ) {
    const orderedIds = [...presentIds].sort((a, b) => a - b);
    const expectedSpan = orderedIds[orderedIds.length - 1] - orderedIds[0] + 1;
    gapCount = Math.max(0, expectedSpan - new Set(orderedIds).size);
  }

  let totalFrames: number;
  let droppedFrames: number;
  if (trace.total_frames !== undefined) {
    totalFrames = trace.total_frames;
    droppedFrames = Math.max(droppedIds.length, Math.max(0, totalFrames - frames.length));
  } else if (gapCount > 0) {
    totalFrames = frames.length + gapCount;
    droppedFrames = gapCount;
  } else {
    totalFrames = frames.length;
    droppedFrames = droppedIds.length;
  }
  const dropRatePct = totalFrames > 0 ? roundNum((droppedFrames / totalFrames) * 100, 2) : 0;

  if (droppedFrames > 0) {
    findings.push({
      id: 'TRACE-DROP-001',
      domain: 'media_trace',
      severity: 'CRITICAL',
      rule: 'v4l2_frame_drops',
      title: 'Pipeline frame drops detected',
      message: `Dropped ${droppedFrames} of ${totalFrames} frames (${dropRatePct.toFixed(2)}% loss) at ${targetFps.toFixed(1)} fps target cadence.`,
      expected: '0 dropped frames (0.00%)',
      actual: `${droppedFrames}/${totalFrames} (${dropRatePct.toFixed(2)}%)`,
      recommendation: 'Correlate drop timestamps with CSI-2 CRC bursts vs DMA-BUF exhaustion / CPU IRQ stalls.',
      owner: OWNER_KERNEL,
    });
  }

  // 2. VSync Jitter (computed on non-dropped frames with linear-interpolated p95)
  const validJitters = frames
    .filter((f) => f.dropped !== true && f.vsync_jitter_ms !== undefined)
    .map((f) => Math.abs(f.vsync_jitter_ms));
  const vsyncJitterP95 = roundNum(percentile(validJitters, 95), 2);
  const vsyncJitterMax = roundNum(validJitters.length > 0 ? maxArray(validJitters) : 0, 2);

  if (vsyncJitterP95 > 3.0 || vsyncJitterMax > 6.0) {
    findings.push({
      id: 'TRACE-JITTER-001',
      domain: 'media_trace',
      severity: 'CRITICAL',
      rule: 'vsync_jitter_critical',
      title: 'Excessive VSync / frame cadence jitter',
      message: `VSync jitter reached p95=${vsyncJitterP95.toFixed(2)} ms (max=${vsyncJitterMax.toFixed(2)} ms), exceeding 3.0 ms p95 / 6.0 ms max real-time cadence limits.`,
      expected: 'p95 <= 3.0 ms, max <= 6.0 ms',
      actual: `p95=${vsyncJitterP95.toFixed(2)} ms, max=${vsyncJitterMax.toFixed(2)} ms`,
      recommendation: 'Pin V4L2/ISP IRQ and RT worker threads off contended CPU cores and verify SOF timer.',
      owner: OWNER_KERNEL,
    });
  } else if (vsyncJitterP95 > 1.5 || vsyncJitterMax > 3.5) {
    findings.push({
      id: 'TRACE-JITTER-002',
      domain: 'media_trace',
      severity: 'WARNING',
      rule: 'vsync_jitter_warning',
      title: 'Elevated VSync jitter warning',
      message: `VSync jitter p95=${vsyncJitterP95.toFixed(2)} ms (max=${vsyncJitterMax.toFixed(2)} ms) exceeds nominal tolerance.`,
      expected: 'p95 <= 1.5 ms, max <= 3.5 ms',
      actual: `p95=${vsyncJitterP95.toFixed(2)} ms, max=${vsyncJitterMax.toFixed(2)} ms`,
      recommendation: 'Inspect scheduler wakeup latency and CSI-2 SOF interrupt coalescing.',
      owner: OWNER_KERNEL,
    });
  }

  // 3. DMA-BUF Queue Starvation
  const freeCounts = [
    ...frames.filter((f) => f.dmabuf_free_count !== undefined).map((f) => f.dmabuf_free_count),
    ...events.filter((e) => e.dmabuf_free_count !== undefined).map((e) => e.dmabuf_free_count as number),
  ];
  const minDmabufFree =
    freeCounts.length > 0
      ? minArray(freeCounts)
      : (trace.min_dmabuf_free_count ?? dmabufRingSize);
  const explicitStarvations = events.filter(
    (e) => e.type?.toLowerCase() === 'dmabuf_starvation'
  );
  const dmabufStarvationEvents =
    explicitStarvations.length > 0
      ? explicitStarvations.length
      : trace.dmabuf_starvation_events !== undefined
        ? trace.dmabuf_starvation_events
        : freeCounts.filter((c) => c === 0).length;

  if (minDmabufFree === 0 || dmabufStarvationEvents > 0) {
    findings.push({
      id: 'TRACE-DMABUF-001',
      domain: 'media_trace',
      severity: 'CRITICAL',
      rule: 'dmabuf_queue_starvation',
      title: 'V4L2 DMA-BUF ring buffer starvation',
      message: `${allocator} ${dmabufRingSize}-buffer ring hit min_dmabuf_free_count=${minDmabufFree} (<= 1 threshold) across ${dmabufStarvationEvents} starvation events.`,
      expected: 'min_dmabuf_free_count >= 2, 0 starvation events',
      actual: `min_free=${minDmabufFree}, events=${dmabufStarvationEvents}`,
      recommendation: 'Increase V4L2 vb2-dma-contig ring depth (e.g. 4 -> 6/8 buffers) and eliminate downstream vb2_dqbuf consumer stalls.',
      owner: OWNER_KERNEL,
    });
  } else if (minDmabufFree <= 1) {
    findings.push({
      id: 'TRACE-DMABUF-002',
      domain: 'media_trace',
      severity: 'WARNING',
      rule: 'dmabuf_low_headroom',
      title: 'V4L2 DMA-BUF queue near starvation',
      message: `DMA-BUF free buffer count dropped to ${minDmabufFree} (<= 1 threshold).`,
      expected: 'min_dmabuf_free_count >= 2',
      actual: minDmabufFree,
      recommendation: 'Monitor consumer dequeue cadence and expand DMA-BUF ring size if jitter persists.',
      owner: OWNER_KERNEL,
    });
  }

  // 4. ISP / Pipeline Latency Spikes
  const validLatencies = frames
    .filter((f) => f.dropped !== true && f.latency_ms !== undefined)
    .map((f) => f.latency_ms);
  const latencyAvg =
    validLatencies.length > 0
      ? roundNum(validLatencies.reduce((a, b) => a + b, 0) / validLatencies.length, 2)
      : 0;
  const latencyP95 = roundNum(percentile(validLatencies, 95), 2);
  const latencyMax = roundNum(validLatencies.length > 0 ? maxArray(validLatencies) : 0, 2);
  const baselineLatency =
    trace.nominal_latency_ms ?? trace.baseline_latency_ms ?? roundNum(percentile(validLatencies, 50), 2);
  const maxSpike = roundNum(latencyMax - baselineLatency, 2);

  if (maxSpike >= 15.0 || latencyMax > 25.0) {
    findings.push({
      id: 'TRACE-LAT-001',
      domain: 'media_trace',
      severity: 'CRITICAL',
      rule: 'pipeline_latency_spike_critical',
      title: 'Critical ISP / V4L2 pipeline latency spike',
      message: `Pipeline latency spiked to ${latencyMax.toFixed(1)} ms (+${maxSpike.toFixed(1)} ms over ${baselineLatency.toFixed(1)} ms nominal), violating >=15 ms spike / >25 ms total thresholds.`,
      expected: '< 25.0 ms max and < +15.0 ms spike over nominal',
      actual: `${latencyMax.toFixed(1)} ms (+${maxSpike.toFixed(1)} ms)`,
      recommendation: 'Eliminate RT preemption stalls in vb2_dqbuf / ISP tasklets and verify memory bus QoS.',
      owner: OWNER_KERNEL,
    });
  } else if (maxSpike >= 8.0 || latencyP95 > 18.0) {
    findings.push({
      id: 'TRACE-LAT-002',
      domain: 'media_trace',
      severity: 'WARNING',
      rule: 'pipeline_latency_spike_warning',
      title: 'Elevated ISP / V4L2 pipeline latency',
      message: `Pipeline latency p95=${latencyP95.toFixed(1)} ms, max=${latencyMax.toFixed(1)} ms (+${maxSpike.toFixed(1)} ms above nominal).`,
      expected: 'p95 <= 18.0 ms, spike < +8.0 ms',
      actual: `p95=${latencyP95.toFixed(1)} ms, max=${latencyMax.toFixed(1)} ms`,
      recommendation: 'Profile Perfetto/FTrace slices for ISP worker queue delays.',
      owner: OWNER_KERNEL,
    });
  }

  // 5. IRQ / Scheduler Contention
  const irqDelays = [
    ...events.filter((e) => e.irq_delay_ms !== undefined).map((e) => e.irq_delay_ms as number),
    ...frames.filter((f) => f.irq_delay_ms !== undefined).map((f) => f.irq_delay_ms as number),
  ];
  const schedLatencies = [
    ...events.filter((e) => e.sched_latency_ms !== undefined).map((e) => e.sched_latency_ms as number),
    ...frames.filter((f) => f.sched_latency_ms !== undefined).map((f) => f.sched_latency_ms as number),
  ];
  const maxIrqDelay = roundNum(irqDelays.length > 0 ? maxArray(irqDelays) : 0, 2);
  const maxSchedLatency = roundNum(schedLatencies.length > 0 ? maxArray(schedLatencies) : 0, 2);

  const contendedCpus = Array.from(
    new Set(
      events
        .filter(
          (e) =>
            e.cpu !== undefined &&
            ((e.irq_delay_ms ?? 0) > 3.0 || (e.sched_latency_ms ?? 0) > 5.0)
        )
        .map((e) => `CPU${e.cpu}`)
    )
  ).sort();

  if (maxIrqDelay > 3.0) {
    findings.push({
      id: 'TRACE-IRQ-001',
      domain: 'media_trace',
      severity: 'CRITICAL',
      rule: 'irq_delay_contention',
      title: 'Excessive IRQ handler delay contention',
      message: `Peak IRQ latency reached ${maxIrqDelay.toFixed(2)} ms (> 3.0 ms threshold)${contendedCpus.length ? ` on ${contendedCpus.join(', ')}` : ''}.`,
      expected: '<= 3.0 ms',
      actual: `${maxIrqDelay.toFixed(2)} ms`,
      recommendation: 'Re-route non-camera interrupts via /proc/irq SMP affinity away from camera CPU cores.',
      owner: OWNER_KERNEL,
    });
  }

  if (maxSchedLatency > 5.0) {
    findings.push({
      id: 'TRACE-SCHED-001',
      domain: 'media_trace',
      severity: 'CRITICAL',
      rule: 'scheduler_wakeup_contention',
      title: 'Scheduler wakeup latency contention stalling pipeline',
      message: `Peak scheduler wakeup latency reached ${maxSchedLatency.toFixed(2)} ms (> 5.0 ms threshold)${contendedCpus.length ? ` on ${contendedCpus.join(', ')}` : ''}.`,
      expected: '<= 5.0 ms',
      actual: `${maxSchedLatency.toFixed(2)} ms`,
      recommendation: 'Assign SCHED_FIFO priority and isolated CPU affinity to V4L2/ISP capture threads.',
      owner: OWNER_KERNEL,
    });
  }

  // 6. CSI-2 CRC & ECC Errors
  const csiCrcErrors = pcap.csi_crc_errors ?? 0;
  const csiEccErrors = pcap.csi_ecc_errors ?? 0;

  if (csiCrcErrors > 0) {
    findings.push({
      id: 'TRACE-CSI-001',
      domain: 'media_trace',
      severity: 'CRITICAL',
      rule: 'csi_crc_errors_detected',
      title: 'MIPI CSI-2 payload CRC errors detected',
      message: `PCAP/CSI-2 capture logged ${csiCrcErrors} CRC payload errors (and ${csiEccErrors} ECC errors), causing corrupted packet rejection and frame truncation.`,
      expected: '0 CSI-2 CRC errors',
      actual: csiCrcErrors,
      recommendation: 'Inspect physical SerDes link margin, AEQ stability, and CSI-2 D-PHY signal integrity.',
      owner: OWNER_SERDES,
    });
  }

  if (csiEccErrors > 10) {
    findings.push({
      id: 'TRACE-CSI-002',
      domain: 'media_trace',
      severity: 'CRITICAL',
      rule: 'csi_ecc_error_burst',
      title: 'High MIPI CSI-2 packet-header ECC error burst',
      message: `CSI-2 receiver logged ${csiEccErrors} single-bit ECC corrections (> 10 burst threshold).`,
      expected: '<= 10 ECC errors (ideally 0)',
      actual: csiEccErrors,
      recommendation: 'Resolve physical SerDes eye closure or cable/connector degradation before uncorrectable CRC loss.',
      owner: OWNER_SERDES,
    });
  } else if (csiEccErrors > 0) {
    findings.push({
      id: 'TRACE-CSI-003',
      domain: 'media_trace',
      severity: 'WARNING',
      rule: 'csi_ecc_errors_present',
      title: 'Minor MIPI CSI-2 ECC errors observed',
      message: `CSI-2 receiver logged ${csiEccErrors} corrected ECC header errors.`,
      expected: '0 ECC errors',
      actual: csiEccErrors,
      recommendation: 'Monitor SerDes eye margin across thermal corners.',
      owner: OWNER_SERDES,
    });
  }

  const sevOrder = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  findings.sort((a, b) => sevOrder[a.severity] - sevOrder[b.severity] || a.id.localeCompare(b.id));

  let status: VerdictStatus = 'PASS';
  if (findings.some((f) => f.severity === 'CRITICAL')) status = 'FAIL';
  else if (findings.some((f) => f.severity === 'WARNING')) status = 'WARN';

  const severity: IncidentSeverity = status === 'FAIL' ? 'P0' : status === 'WARN' ? 'P2' : 'NONE';
  const summary =
    status === 'PASS'
      ? `Media trace passed at ${targetFps.toFixed(1)} fps (${totalFrames} frames, 0 drops, max latency ${latencyMax.toFixed(1)} ms, 0 CRC/ECC errors).`
      : `Media trace ${status}: ${droppedFrames}/${totalFrames} drops (${dropRatePct.toFixed(2)}%), max latency ${latencyMax.toFixed(1)} ms, min DMA-BUF free=${minDmabufFree}, CSI CRC=${csiCrcErrors}/ECC=${csiEccErrors}.`;

  return {
    domain: 'media_trace',
    status,
    severity,
    metrics: {
      target_fps: roundNum(targetFps, 2),
      cadence_ms: cadenceMs,
      v4l2_allocator: allocator,
      dmabuf_ring_size: dmabufRingSize,
      total_frames: totalFrames,
      dropped_frames: droppedFrames,
      dropped_frame_ids: droppedIds,
      drop_rate_pct: dropRatePct,
      vsync_jitter_ms_p95: vsyncJitterP95,
      vsync_jitter_ms_max: vsyncJitterMax,
      min_dmabuf_free_count: minDmabufFree,
      dmabuf_starvation_events: dmabufStarvationEvents,
      baseline_latency_ms: roundNum(baselineLatency, 2),
      latency_ms_avg: latencyAvg,
      latency_ms_p95: latencyP95,
      latency_ms_max: latencyMax,
      max_spike_over_baseline_ms: maxSpike,
      max_irq_delay_ms: maxIrqDelay,
      max_sched_latency_ms: maxSchedLatency,
      contended_cpus: contendedCpus,
      csi_crc_errors: csiCrcErrors,
      csi_ecc_errors: csiEccErrors,
    },
    findings,
    summary,
  };
}
