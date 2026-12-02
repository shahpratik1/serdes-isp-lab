"""Deterministic analyzer for Linux V4L2/DMA-BUF/IRQ/Perfetto/FTrace logs and CSI-2 PCAP summaries."""

from __future__ import annotations

from statistics import fmean
from typing import Any

from .common import make_finding, normalize_status, percentile, round_num, sort_findings

_OWNER_KERNEL = "Embedded Linux BSP / V4L2 Media & RT Kernel Team"
_OWNER_SERDES = "SerDes / Physical Link & CSI-2 Receiver Team"


def _compute_frame_drops(trace: dict[str, Any], frames: list[dict[str, Any]]) -> tuple[int, int, float, list[int]]:
    """Compute total frames, dropped frames count, drop rate %, and dropped frame IDs."""
    explicit_dropped_ids: list[int] = []
    present_ids: list[int] = []

    for idx, frame in enumerate(frames):
        fid = int(frame.get("frame_id", frame.get("seq", idx)))
        present_ids.append(fid)
        if frame.get("dropped") is True or str(frame.get("status", "")).lower() == "dropped":
            explicit_dropped_ids.append(fid)

    gap_count = 0
    if not explicit_dropped_ids and len(present_ids) >= 2 and all(
        "frame_id" in f or "seq" in f for f in frames
    ):
        ordered_ids = sorted(present_ids)
        expected_span = ordered_ids[-1] - ordered_ids[0] + 1
        gap_count = max(0, expected_span - len(set(ordered_ids)))

    explicit_total = trace.get("total_frames")
    if explicit_total is not None:
        total_frames = int(explicit_total)
        dropped_frames = max(len(explicit_dropped_ids), max(0, total_frames - len(frames)))
    elif gap_count > 0:
        total_frames = len(frames) + gap_count
        dropped_frames = gap_count
    else:
        total_frames = len(frames)
        dropped_frames = len(explicit_dropped_ids)

    drop_rate_pct = round_num((dropped_frames / total_frames) * 100.0, 2) if total_frames > 0 else 0.0
    return total_frames, dropped_frames, drop_rate_pct, explicit_dropped_ids


def _compute_vsync_jitter(
    frames: list[dict[str, Any]], target_fps: float
) -> tuple[float, float]:
    """Compute VSync jitter p95 and max (ms) from explicit jitter fields or frame timestamps."""
    explicit_jitters = [
        abs(float(f["vsync_jitter_ms"]))
        for f in frames
        if f.get("vsync_jitter_ms") is not None and f.get("dropped") is not True
    ]
    if explicit_jitters:
        return round_num(percentile(explicit_jitters, 95), 2), round_num(max(explicit_jitters), 2)

    nominal_period_ms = 1000.0 / target_fps if target_fps > 0 else 33.3333
    ts_frames = [
        (int(f.get("frame_id", idx)), float(f["ts_ms"]))
        for idx, f in enumerate(frames)
        if f.get("ts_ms") is not None and f.get("dropped") is not True
    ]
    derived_jitters: list[float] = []
    for i in range(1, len(ts_frames)):
        prev_id, prev_ts = ts_frames[i - 1]
        curr_id, curr_ts = ts_frames[i]
        step = max(1, curr_id - prev_id)
        expected_delta = nominal_period_ms * step
        derived_jitters.append(abs((curr_ts - prev_ts) - expected_delta))

    if not derived_jitters:
        return 0.0, 0.0
    return round_num(percentile(derived_jitters, 95), 2), round_num(max(derived_jitters), 2)


def _extract_latencies(frames: list[dict[str, Any]]) -> list[float]:
    """Extract per-frame pipeline/ISP latencies (ms) from non-dropped frames."""
    latencies: list[float] = []
    for f in frames:
        if f.get("dropped") is True or str(f.get("status", "")).lower() == "dropped":
            continue
        for key in ("latency_ms", "isp_latency_ms", "pipeline_latency_ms"):
            if f.get(key) is not None:
                latencies.append(float(f[key]))
                break
    return latencies


def analyze_trace(trace: dict[str, Any]) -> dict[str, Any]:
    """Analyze Linux V4L2/DMA-BUF/IRQ/FTrace/Perfetto logs and PCAP CSI-2 summary."""
    findings: list[dict[str, Any]] = []

    target_fps = float(trace.get("target_fps", 30.0))
    frames = [f for f in trace.get("frames", []) if isinstance(f, dict)]
    events = [e for e in trace.get("events", []) if isinstance(e, dict)]
    pcap = trace.get("pcap_csi_summary") if isinstance(trace.get("pcap_csi_summary"), dict) else {}

    v4l2_meta = trace.get("v4l2") if isinstance(trace.get("v4l2"), dict) else {}
    allocator = str(v4l2_meta.get("allocator", trace.get("v4l2_allocator", "vb2-dma-contig")))
    dmabuf_ring_size = int(v4l2_meta.get("dmabuf_ring_size", trace.get("dmabuf_ring_size", 4)))

    # 1. Frame drops
    total_frames, dropped_frames, drop_rate_pct, dropped_ids = _compute_frame_drops(trace, frames)
    if dropped_frames > 0:
        findings.append(
            make_finding(
                finding_id="TRACE-DROP-001",
                domain="media_trace",
                severity="CRITICAL",
                rule="v4l2_frame_drops",
                title="Pipeline frame drops detected",
                message=(
                    f"Dropped {dropped_frames} of {total_frames} frames ({drop_rate_pct:.2f}% loss) "
                    f"at {target_fps:.1f} fps target cadence."
                ),
                expected="0 dropped frames (0.00%)",
                actual=f"{dropped_frames}/{total_frames} ({drop_rate_pct:.2f}%)",
                recommendation=(
                    "Correlate drop timestamps with CSI-2 CRC bursts vs DMA-BUF exhaustion / CPU IRQ stalls "
                    "to isolate physical link vs kernel buffer starvation."
                ),
                owner=_OWNER_KERNEL,
            )
        )

    # 2. VSync jitter
    vsync_jitter_p95, vsync_jitter_max = _compute_vsync_jitter(frames, target_fps)
    if vsync_jitter_p95 > 3.0 or vsync_jitter_max > 6.0:
        findings.append(
            make_finding(
                finding_id="TRACE-JITTER-001",
                domain="media_trace",
                severity="CRITICAL",
                rule="vsync_jitter_critical",
                title="Excessive VSync / frame cadence jitter",
                message=(
                    f"VSync jitter reached p95={vsync_jitter_p95:.2f} ms (max={vsync_jitter_max:.2f} ms), "
                    f"exceeding 3.0 ms p95 / 6.0 ms max real-time cadence limits."
                ),
                expected="p95 <= 3.0 ms, max <= 6.0 ms",
                actual={"p95_ms": vsync_jitter_p95, "max_ms": vsync_jitter_max},
                recommendation="Pin V4L2/ISP IRQ and RT worker threads off contended CPU cores and verify SOF timer.",
                owner=_OWNER_KERNEL,
            )
        )
    elif vsync_jitter_p95 > 1.5 or vsync_jitter_max > 3.5:
        findings.append(
            make_finding(
                finding_id="TRACE-JITTER-002",
                domain="media_trace",
                severity="WARNING",
                rule="vsync_jitter_warning",
                title="Elevated VSync jitter warning",
                message=f"VSync jitter p95={vsync_jitter_p95:.2f} ms (max={vsync_jitter_max:.2f} ms) exceeds nominal tolerance.",
                expected="p95 <= 1.5 ms, max <= 3.5 ms",
                actual={"p95_ms": vsync_jitter_p95, "max_ms": vsync_jitter_max},
                recommendation="Inspect scheduler wakeup latency and CSI-2 SOF interrupt coalescing.",
                owner=_OWNER_KERNEL,
            )
        )

    # 3. DMA-BUF queue starvation
    free_counts = [int(f["dmabuf_free_count"]) for f in frames if f.get("dmabuf_free_count") is not None]
    free_counts.extend(
        int(e["dmabuf_free_count"]) for e in events if e.get("dmabuf_free_count") is not None
    )
    min_dmabuf_free_count = (
        min(free_counts)
        if free_counts
        else int(trace.get("min_dmabuf_free_count", dmabuf_ring_size))
    )

    explicit_starvation = [
        e for e in events if str(e.get("type") or e.get("event_type") or "").lower() == "dmabuf_starvation"
    ]
    if explicit_starvation:
        dmabuf_starvation_events = len(explicit_starvation)
    elif trace.get("dmabuf_starvation_events") is not None:
        dmabuf_starvation_events = int(trace["dmabuf_starvation_events"])
    else:
        dmabuf_starvation_events = sum(1 for c in free_counts if c == 0)

    if min_dmabuf_free_count == 0 or dmabuf_starvation_events > 0:
        findings.append(
            make_finding(
                finding_id="TRACE-DMABUF-001",
                domain="media_trace",
                severity="CRITICAL",
                rule="dmabuf_queue_starvation",
                title="V4L2 DMA-BUF ring buffer starvation",
                message=(
                    f"{allocator} {dmabuf_ring_size}-buffer ring hit min_dmabuf_free_count={min_dmabuf_free_count} "
                    f"(<= 1 threshold) across {dmabuf_starvation_events} starvation events."
                ),
                expected="min_dmabuf_free_count >= 2, 0 starvation events",
                actual={
                    "min_dmabuf_free_count": min_dmabuf_free_count,
                    "dmabuf_starvation_events": dmabuf_starvation_events,
                },
                recommendation=(
                    "Increase V4L2 vb2-dma-contig ring depth (e.g. 4 -> 6/8 buffers) and eliminate downstream "
                    "vb2_dqbuf consumer stalls."
                ),
                owner=_OWNER_KERNEL,
            )
        )
    elif min_dmabuf_free_count <= 1:
        findings.append(
            make_finding(
                finding_id="TRACE-DMABUF-002",
                domain="media_trace",
                severity="WARNING",
                rule="dmabuf_low_headroom",
                title="V4L2 DMA-BUF queue near starvation",
                message=f"DMA-BUF free buffer count dropped to {min_dmabuf_free_count} (<= 1 threshold).",
                expected="min_dmabuf_free_count >= 2",
                actual=min_dmabuf_free_count,
                recommendation="Monitor consumer dequeue cadence and expand DMA-BUF ring size if jitter persists.",
                owner=_OWNER_KERNEL,
            )
        )

    # 4. ISP / Pipeline latency spikes
    latencies = _extract_latencies(frames)
    if latencies:
        latency_avg = round_num(fmean(latencies), 2)
        latency_p95 = round_num(percentile(latencies, 95), 2)
        latency_max = round_num(max(latencies), 2)
        baseline_latency = float(
            trace.get("nominal_latency_ms")
            or trace.get("baseline_latency_ms")
            or round_num(percentile(latencies, 50), 2)
        )
    else:
        latency_avg = float(trace.get("latency_ms_avg", 0.0))
        latency_p95 = float(trace.get("latency_ms_p95", 0.0))
        latency_max = float(trace.get("latency_ms_max", 0.0))
        baseline_latency = float(trace.get("nominal_latency_ms", trace.get("baseline_latency_ms", latency_avg)))

    max_spike = round_num(latency_max - baseline_latency, 2)
    if max_spike >= 15.0 or latency_max > 25.0:
        findings.append(
            make_finding(
                finding_id="TRACE-LAT-001",
                domain="media_trace",
                severity="CRITICAL",
                rule="pipeline_latency_spike_critical",
                title="Critical ISP / V4L2 pipeline latency spike",
                message=(
                    f"Pipeline latency spiked to {latency_max:.1f} ms (+{max_spike:.1f} ms over "
                    f"{baseline_latency:.1f} ms nominal), violating >=15 ms spike / >25 ms total thresholds."
                ),
                expected="< 25.0 ms max and < +15.0 ms spike over nominal",
                actual={
                    "latency_ms_max": latency_max,
                    "baseline_latency_ms": round_num(baseline_latency, 2),
                    "spike_ms": max_spike,
                },
                recommendation="Eliminate RT preemption stalls in vb2_dqbuf / ISP tasklets and verify memory bus QoS.",
                owner=_OWNER_KERNEL,
            )
        )
    elif max_spike >= 8.0 or latency_p95 > 18.0:
        findings.append(
            make_finding(
                finding_id="TRACE-LAT-002",
                domain="media_trace",
                severity="WARNING",
                rule="pipeline_latency_spike_warning",
                title="Elevated ISP / V4L2 pipeline latency",
                message=(
                    f"Pipeline latency p95={latency_p95:.1f} ms, max={latency_max:.1f} ms "
                    f"(+{max_spike:.1f} ms above nominal)."
                ),
                expected="p95 <= 18.0 ms, spike < +8.0 ms",
                actual={"latency_ms_p95": latency_p95, "latency_ms_max": latency_max},
                recommendation="Profile Perfetto/FTrace slices for ISP worker queue delays.",
                owner=_OWNER_KERNEL,
            )
        )

    # 5. IRQ / Scheduler contention
    irq_events = [e for e in events if e.get("irq_delay_ms") is not None]
    irq_delays = [float(e["irq_delay_ms"]) for e in irq_events]
    irq_delays.extend(float(f["irq_delay_ms"]) for f in frames if f.get("irq_delay_ms") is not None)
    max_irq_delay = round_num(max(irq_delays, default=0.0), 2)

    sched_events = [e for e in events if e.get("sched_latency_ms") is not None]
    sched_latencies = [float(e["sched_latency_ms"]) for e in sched_events]
    sched_latencies.extend(float(f["sched_latency_ms"]) for f in frames if f.get("sched_latency_ms") is not None)
    max_sched_latency = round_num(max(sched_latencies, default=0.0), 2)

    contended_cpus = sorted(
        {
            f"CPU{e['cpu']}"
            for e in events
            if e.get("cpu") is not None
            and (float(e.get("irq_delay_ms", 0.0)) > 3.0 or float(e.get("sched_latency_ms", 0.0)) > 5.0)
        }
    )

    if max_irq_delay > 3.0:
        findings.append(
            make_finding(
                finding_id="TRACE-IRQ-001",
                domain="media_trace",
                severity="CRITICAL",
                rule="irq_delay_contention",
                title="Excessive IRQ handler delay contention",
                message=(
                    f"Peak IRQ latency reached {max_irq_delay:.2f} ms (> 3.0 ms threshold)"
                    f"{' on ' + ', '.join(contended_cpus) if contended_cpus else ''}."
                ),
                expected="<= 3.0 ms",
                actual=f"{max_irq_delay:.2f} ms",
                recommendation="Re-route non-camera interrupts via /proc/irq SMP affinity away from camera CPU cores.",
                owner=_OWNER_KERNEL,
            )
        )

    if max_sched_latency > 5.0:
        findings.append(
            make_finding(
                finding_id="TRACE-SCHED-001",
                domain="media_trace",
                severity="CRITICAL",
                rule="scheduler_wakeup_contention",
                title="Scheduler wakeup latency contention stalling pipeline",
                message=(
                    f"Peak scheduler wakeup latency reached {max_sched_latency:.2f} ms (> 5.0 ms threshold)"
                    f"{' on ' + ', '.join(contended_cpus) if contended_cpus else ''}."
                ),
                expected="<= 5.0 ms",
                actual=f"{max_sched_latency:.2f} ms",
                recommendation="Assign SCHED_FIFO priority and isolated CPU affinity to V4L2/ISP capture threads.",
                owner=_OWNER_KERNEL,
            )
        )

    # 6. CSI-2 CRC / ECC errors from PCAP summary
    csi_crc_errors = int(pcap.get("csi_crc_errors", trace.get("csi_crc_errors", 0)))
    csi_ecc_errors = int(pcap.get("csi_ecc_errors", trace.get("csi_ecc_errors", 0)))

    if csi_crc_errors > 0:
        findings.append(
            make_finding(
                finding_id="TRACE-CSI-001",
                domain="media_trace",
                severity="CRITICAL",
                rule="csi_crc_errors_detected",
                title="MIPI CSI-2 payload CRC errors detected",
                message=(
                    f"PCAP/CSI-2 capture logged {csi_crc_errors} CRC payload errors (and {csi_ecc_errors} ECC errors), "
                    f"causing corrupted packet rejection and frame truncation."
                ),
                expected="0 CSI-2 CRC errors",
                actual=csi_crc_errors,
                recommendation="Inspect physical SerDes link margin, AEQ stability, and CSI-2 D-PHY signal integrity.",
                owner=_OWNER_SERDES,
            )
        )

    if csi_ecc_errors > 10:
        findings.append(
            make_finding(
                finding_id="TRACE-CSI-002",
                domain="media_trace",
                severity="CRITICAL",
                rule="csi_ecc_error_burst",
                title="High MIPI CSI-2 packet-header ECC error burst",
                message=f"CSI-2 receiver logged {csi_ecc_errors} single-bit ECC corrections (> 10 burst threshold).",
                expected="<= 10 ECC errors (ideally 0)",
                actual=csi_ecc_errors,
                recommendation="Resolve physical SerDes eye closure or cable/connector degradation before uncorrectable CRC loss.",
                owner=_OWNER_SERDES,
            )
        )
    elif csi_ecc_errors > 0:
        findings.append(
            make_finding(
                finding_id="TRACE-CSI-003",
                domain="media_trace",
                severity="WARNING",
                rule="csi_ecc_errors_present",
                title="Minor MIPI CSI-2 ECC errors observed",
                message=f"CSI-2 receiver logged {csi_ecc_errors} corrected ECC header errors.",
                expected="0 ECC errors",
                actual=csi_ecc_errors,
                recommendation="Monitor SerDes eye margin across thermal corners.",
                owner=_OWNER_SERDES,
            )
        )

    sorted_findings = sort_findings(findings)
    status = normalize_status(sorted_findings)
    severity = "P0" if status == "FAIL" else ("P2" if status == "WARN" else "NONE")

    metrics = {
        "target_fps": round_num(target_fps, 2),
        "v4l2_allocator": allocator,
        "dmabuf_ring_size": dmabuf_ring_size,
        "total_frames": total_frames,
        "dropped_frames": dropped_frames,
        "dropped_frame_ids": dropped_ids,
        "drop_rate_pct": drop_rate_pct,
        "vsync_jitter_ms_p95": vsync_jitter_p95,
        "vsync_jitter_ms_max": vsync_jitter_max,
        "min_dmabuf_free_count": min_dmabuf_free_count,
        "dmabuf_starvation_events": dmabuf_starvation_events,
        "baseline_latency_ms": round_num(baseline_latency, 2),
        "latency_ms_avg": round_num(latency_avg, 2),
        "latency_ms_p95": round_num(latency_p95, 2),
        "latency_ms_max": round_num(latency_max, 2),
        "max_spike_over_baseline_ms": max_spike,
        "max_irq_delay_ms": max_irq_delay,
        "max_sched_latency_ms": max_sched_latency,
        "contended_cpus": contended_cpus,
        "csi_crc_errors": csi_crc_errors,
        "csi_ecc_errors": csi_ecc_errors,
    }

    if status == "PASS":
        summary = (
            f"Media trace passed at {target_fps:.1f} fps ({total_frames} frames, 0 drops, "
            f"max latency {latency_max:.1f} ms, 0 CRC/ECC errors)."
        )
    else:
        summary = (
            f"Media trace {status}: {dropped_frames}/{total_frames} drops ({drop_rate_pct:.2f}%), "
            f"max latency {latency_max:.1f} ms, min DMA-BUF free={min_dmabuf_free_count}, "
            f"CSI CRC={csi_crc_errors}/ECC={csi_ecc_errors}."
        )

    return {
        "domain": "media_trace",
        "status": status,
        "severity": severity,
        "metrics": metrics,
        "findings": sorted_findings,
        "summary": summary,
    }
