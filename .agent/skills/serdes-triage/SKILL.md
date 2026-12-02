---
name: serdes-triage
description: Deterministic-first automotive camera triage skill for SerDes (GMSL2/3, FPD-Link III/IV, ASA-ML), MIPI CSI-2, I2C bring-up, Linux V4L2/DMA-BUF/IRQ/Perfetto/FTrace pipeline traces, and ISP Image Quality (IQ) regression gates, generating structured Supplier Escalation Briefs.
---

# Automotive SerDes, Linux Media Trace & ISP IQ Triage Protocol (`serdes-triage`)

## Purpose & Core Rule: Deterministic-First Triage

This skill governs end-to-end root-cause triage for automotive ADAS and surround-view camera pipelines. Every triage investigation **MUST execute deterministic rule-based validation before any LLM synthesis or supplier narrative formatting**:

1. **Never fabricate metrics, register values, or error counts.** All quantitative evidence must come directly from `core/serdes_isp/` deterministic JSON outputs or raw bundle telemetry (`serdes_config.json`, `linux_trace.json`, `isp_params.json`).
2. **Isolate faults bottom-up across the physical-to-pixel stack**:
   - **Layer 1 — Physical SerDes, MIPI CSI-2 & I2C Bring-Up** (`core/serdes_isp/serdes_validator.py`)
   - **Layer 2 — Embedded Linux V4L2, DMA-BUF, IRQ/Scheduler & CSI-2 Packet Trace** (`core/serdes_isp/trace_analyzer.py`)
   - **Layer 3 — Automotive ISP IQ Regression Gate** (`core/serdes_isp/iq_evaluator.py`)
3. **Preserve attribution discipline.** Downstream frame drops or ISP degradation are frequently symptoms of upstream SerDes CRC/ECC bursts or V4L2 DMA-BUF starvation. Always identify the earliest failing layer as `primary_domain` (`serdes`, `media_trace`, `isp_iq`, or `none`).

---

## Deterministic Diagnostic Domains & Thresholds

### 1. SerDes, MIPI CSI-2 & I2C Bring-Up (`core/serdes_isp/serdes_validator.py`)

Supports **GMSL2**, **GMSL3**, **FPD-Link III**, **FPD-Link IV**, and **ASA-ML** serializer-deserializer topologies feeding SoC MIPI CSI-2 receivers:

- **Link Margin & Physical Channel Health**:
  - `link_margin_db < 3.0 dB` → **CRITICAL (`FAIL`, P0)**: Insufficient eye margin; high risk of AEQ unlock, CRC/ECC bursts, and frame drops under temperature soak or harness stress.
  - `3.0 dB <= link_margin_db < 5.0 dB` → **WARNING**: Marginal link budget; check cable insertion loss, temperature derating, and equalizer/AEQ lock stability.
  - Inspect thermal soak condition, AEQ lock status / oscillation flags, and FEC/retransmission counters.
- **MIPI CSI-2 Lane, Bandwidth & Virtual Channel (VC) Integrity**:
  - Verify `tx_lanes == rx_lanes` and `tx_lane_rate_mbps == rx_lane_rate_mbps`.
  - Verify aggregate CSI-2 bandwidth (`lanes * lane_rate_mbps`) exceeds sensor pixel rate plus CSI-2 protocol/blanking/embedded-line overhead.
  - Detect Virtual Channel (`vc_id`) mapping mismatches or multi-sensor VC collisions on shared deserializer aggregator ports.
- **Embedded Metadata & Frame Geometry**:
  - Compare `embedded_lines_top`, `embedded_lines_bottom`, and `metadata_offset_bytes` (`expected` vs. `configured`). Offset mismatches corrupt embedded AE/AWB stats and cause ISP parser misalignments.
- **I2C Init Sequence & Power-Rail Bring-Up**:
  - Boot timing: flag `reset_to_i2c_ms < min_boot_delay_ms` (I2C transactions issued before serializer/sensor exits reset).
  - Bus speed: flag `i2c_freq_khz > max_i2c_freq_khz`.
  - Soft-reset settle: flag missing post-soft-reset `sleep_ms` before subsequent register writes.
  - Power-rail sequencing: validate rail ramp order and inter-rail delay gaps.
  - Register readback: diff expected vs. readback register values across sensor, serializer, and deserializer.

### 2. Embedded Linux Media Trace & PCAP/CSI-2 Analysis (`core/serdes_isp/trace_analyzer.py`)

Parses Linux V4L2/DMA-BUF/IRQ/Perfetto/FTrace logs (`target_fps`, `frames[]`, `events[]`) and `pcap_csi_summary`:

- **Frame Drops & Cadence Stability**:
  - Track `dropped_frames` and `drop_rate_pct` against expected frame interval (`1000.0 / target_fps` ms).
  - Track `vsync_jitter_ms_p95` and `vsync_jitter_ms_max`.
- **DMA-BUF Queue Starvation (`vb2`)**:
  - Flag `min_dmabuf_free_count <= 1` or `dmabuf_starvation_events > 0` (`vb2_dqbuf` / `vb2_qbuf` ring exhaustion).
- **ISP & Pipeline Latency Spikes**:
  - Track `latency_ms_avg`, `latency_ms_p95`, and `latency_ms_max`.
  - Flag spikes `>= 15.0 ms` over nominal baseline or total frame pipeline latency `> 25.0 ms`.
- **IRQ & Scheduler Contention**:
  - Flag `irq_delay_ms > 3.0 ms` and `sched_latency_ms > 5.0 ms` (e.g., CPU0 IRQ affinity pinning or RT scheduling starvation blocking CSI-2/V4L2 workers).
- **CSI-2 Transport Errors**:
  - Correlate `csi_crc_errors` and `csi_ecc_errors` in `pcap_csi_summary` with dropped frames to distinguish physical SerDes corruption from host Linux scheduling stalls.

### 3. Automotive ISP IQ Regression Gate (`core/serdes_isp/iq_evaluator.py`)

Evaluates `baseline` vs. `candidate` ISP tuning profiles (`param_diffs`) and measured IQ telemetry:

| Metric | Gate Threshold | Failure Mode |
| --- | --- | --- |
| HDR Highlight Clipping (`%`) | `candidate > 2.5%` or `delta > +1.5%` | **CRITICAL** — Over-aggressive tone-mapping knee / LTM gain / compressed HDR ratio blowing out specular highlights |
| Shadow Noise Floor (`dB`) | `delta > +2.0 dB` or `candidate > -34.0 dB` | **FAIL** — Elevated low-light luminance/chroma noise floor degradation |
| AWB Delta-E (`ΔE`) | `candidate > 4.0` or `shift > +2.0` | **FAIL** — White-balance gain shift skewing Macbeth ColorChecker patches |
| Edge MTF50 Delta (`%`) | `delta_pct < -10.0%` or `delta_pct > +20.0%` | **FAIL** — Excessive 3D temporal/spatial denoise blurring edges (`< -10%`) or oversharpening halo (`> +20%`) |

---

## CLI Execution Workflow

Run the deterministic diagnostic engine from the repository root (`PYTHONPATH=core` when running uninstalled, or `serdes-isp` after `pip install -e ./core`):

```bash
python3 -m serdes_isp.cli analyze --bundle fixtures/scenario_1_gmsl_crc_drop --format both
```

Additional supported CLI invocations:

```bash
# Analyze individual config/trace/ISP artifacts explicitly
python3 -m serdes_isp.cli analyze \
  --serdes fixtures/scenario_1_gmsl_crc_drop/serdes_config.json \
  --trace fixtures/scenario_1_gmsl_crc_drop/linux_trace.json \
  --isp fixtures/scenario_1_gmsl_crc_drop/isp_params.json \
  --format both \
  --output-dir ./triage_output

# Evaluate all scenario bundles together into a matrix report
python3 -m serdes_isp.cli analyze-all --fixtures-dir fixtures --format both

# Emit JSON only or Markdown Supplier Escalation Brief only (add --strict to exit 1 on FAIL)
python3 -m serdes_isp.cli analyze --bundle fixtures/scenario_2_v4l2_dma_starvation --format json
python3 -m serdes_isp.cli analyze --bundle fixtures/scenario_3_hdr_awb_regression --format markdown --strict
```

---

## Canonical Failure Scenarios Reference

| Scenario Bundle | Camera / SerDes / Host Pipeline | Primary Failing Domain | Severity & Verdict | Key Deterministic Signatures |
| --- | --- | --- | --- | --- |
| `fixtures/scenario_1_gmsl_crc_drop` | Sony IMX728 + MAX96717 GMSL2 + MAX96724 → Orin CSI-2 (4-lane @ 1500 Mbps) | `serdes` | `FAIL` (`P0`) | 105°C soak drops `link_margin_db` to `2.1 dB`, AEQ oscillation, `csi_crc_errors: 14`, `csi_ecc_errors: 47`, `4/120` dropped frames (`3.33%`), `reset_to_i2c_ms: 2.0 < 5.0 ms`, metadata offset mismatch (`expected: 128`, `configured: 64`); IQ `PASS` |
| `fixtures/scenario_2_v4l2_dma_starvation` | Onsemi AR0823AT + TI DS90UB953 FPD-Link III + DS90UB960 → Linux V4L2 (`vb2-dma-contig`, 4-buffer ring, 30 fps) | `media_trace` | `FAIL` (`P0`) | SerDes `PASS` (`8.4 dB`); CPU0 IRQ/scheduler contention stalls `vb2_dqbuf`/ISP (`latency_ms_max: 28.5 ms` vs. `~10.2 ms` nominal), `min_dmabuf_free_count: 0`, `5` starvation events, `3/120` dropped frames, VSync jitter p95 `4.2 ms`; IQ `PASS` |
| `fixtures/scenario_3_hdr_awb_regression` | OmniVision OX08B40 + ASA-ML link → Automotive ISP (`v2.4-rc3`) | `isp_iq` | `FAIL` (`P1`) | SerDes `PASS` (`7.9 dB`); Trace `PASS` (`0` drops, `33.33 ms` cadence, max `10.6 ms`); candidate `v2.4-rc3` causes highlight clipping `0.9% -> 8.6%` (`+7.7%`), shadow noise `-41.2 dB -> -32.8 dB`, AWB Delta-E `1.8 -> 6.4`, edge MTF50 `0.38 -> 0.31` (`-18.4%`) |
| `fixtures/scenario_4_fpdlink_vc_bringup` | Dual Onsemi AR0823AT + TI DS90UB953/960 (FPD-Link III) → Linux V4L2 | `serdes` | `FAIL` (`P0`) | Dual-stream `CSI0 VC0` collision, TX/RX lane count mismatch (`4` vs `2`), `i2c_freq_khz: 1000 > 400`, missing soft-reset sleep, power-rail order violations, register readback diffs |
| `fixtures/scenario_5_fpdlink4_margin_warn` | Onsemi AR0823AT + TI DS90UB971/9702 (FPD-Link IV) → Linux V4L2 | `serdes` | `WARN` (`P2`) | 96.5°C soak degrades margin to `4.1 dB`, AEQ instability, and `5` CSI-2 ECC errors with `0` frame drops |
| `fixtures/scenario_6_orin_multicam_healthy` | 5-Cam Suite (`IMX728` GMSL2, `AR0823AT` FPD-Link III, `OX08B40` GMSL3, `IMX623` FPD-Link IV, `AR0233AT` GMSL2) → Jetson Orin CSI-2 | `none` | `PASS` (`NONE`) | All 5 camera links pass concurrently (`7.4–9.1 dB` margin, `65.8%` CSI-2 util, `0` drops, `0` CRC/ECC, IQ `PASS`) |
| `fixtures/scenario_7_orin_multicam_stress` | 5-Cam Suite (`IMX728` GMSL2, `AR0823AT` FPD-Link III, `OX08B40` GMSL3, `IMX623` FPD-Link IV, `AR0233AT` GMSL2) → Jetson Orin CSI-2 | `serdes` | `FAIL` (`P0`) | Multi-camera contention: `CSI0 VC0` collision, `IMX728` `2.3 dB` @ `102°C`, `AR0823AT` I2C boot delay (`2.5 ms`), `IMX623` VC/reg mismatch, `AR0233AT` `4.1 dB` warn + DMA-BUF starvation (`6/120` drops) + IQ highlight/AWB regression |

---

## Escalation Ownership Matrix

Route verified failures strictly according to `primary_domain` and root-cause evidence (`core/serdes_isp/triage.py`):

| Primary Domain | Failure Signature | Severity | Primary Owner | Supporting Owners | Immediate Containment / Action |
| --- | --- | --- | --- | --- | --- |
| `serdes` | Link margin `< 3.0 dB`, AEQ unlock/oscillation, CSI-2 CRC/ECC bursts under thermal soak | `P0` | **SerDes / Camera Module Hardware & Link Bring-up Team** | SerDes Silicon Vendor (ADI/TI/ASA), Thermal Systems | Capture high-temp eye diagram/AEQ registers; inspect coax/STP insertion loss, POC network, and AEQ lock window |
| `serdes` | `reset_to_i2c_ms` violation, missing soft-reset delay, power-rail gap, VC/lane or metadata offset mismatch | `P0` / `P1` | **Camera Driver / Device-Tree & CSI-2 Bring-up Team** | SoC CSI-2 Receiver Team | Enforce datasheet boot delay (`>= min_boot_delay_ms`), align DT/register `metadata_offset_bytes`, verify VC ID map |
| `media_trace` | `min_dmabuf_free_count <= 1`, `vb2` ring starvation, CPU0 IRQ/scheduler stalls (`irq_delay_ms > 3.0`, `sched_latency_ms > 5.0`), latency spikes `>= 15 ms` | `P0` | **Embedded Linux BSP / V4L2 Media & RT Kernel Team** | SoC ISP / Real-Time Systems Team | Pin camera/CSI IRQs away from busy CPU0, move ISP/V4L2 threads to isolated RT cores, expand `vb2` DMA-BUF pool (`>= 6–8` buffers) |
| `isp_iq` | Highlight clipping `> 2.5%`, shadow noise `> -34.0 dB`, AWB Delta-E `> 4.0`, edge MTF50 drop `> 10%` | `P1` | **ISP Tuning & Imaging Pipeline Team** | Sensor Module / IQ Lab Team | Block candidate promotion (`v2.4-rc3`), diff `param_diffs` against golden baseline, restore `tone_mapping_knee` / `ltm_gain` / AWB & 3DNR calibration |

---

## Required Supplier Escalation Brief Structure

When generating or reviewing a Markdown Supplier Escalation Brief (via `core/serdes_isp/cli.py`, `core/serdes_isp/triage.py`, or `SerDesLens` Tab 4), **preserve these exact five sections under `# Supplier Escalation Brief`**:

1. **`Executive Summary & Triage Verdict`** — `scenario_id`, `overall_status`, `severity` (`P0`/`P1`/`P2`/`NONE`), `primary_domain`, primary owner, and concise 1-paragraph verified root cause.
2. **`Hardware & Pipeline Configuration`** — Sensor model, SerDes protocol/chipset (serializer + deserializer), CSI-2 lane count & rate, virtual channel ID, target FPS, V4L2/DMA-BUF configuration, and ISP profile baseline vs. candidate versions.
3. **`Deterministic Diagnostic Findings`** — Itemized rule-engine findings grouped by domain (`SerDes / CSI-2 / I2C`, `Linux Media Trace`, `ISP IQ Gate`) with severity badges, rule IDs, and exact observed vs. threshold values.
4. **`Key Telemetry & Quantitative Evidence`** — Markdown tables summarizing link margin, CRC/ECC counts, frame drop rate, VSync jitter, DMA-BUF min free buffers, pipeline latency (`avg`/`p95`/`max`), IQ deltas (`highlight_clipping_pct`, `shadow_noise_floor_db`, `awb_delta_e`, `edge_mtf50_delta_pct`), and ISP `param_diffs`.
5. **`Reproduction Steps & Requested Supplier Actions`** — Exact CLI command to reproduce the deterministic report, environmental/workload trigger conditions, and numbered owner-specific engineering asks.
