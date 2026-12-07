# Camera Twin

The Camera Twin is a deterministic software model of a camera path: sensor, SerDes link with CRC, V4L2 buffer queue, reference ISP and an ECU-style diagnostic manager. It does not replace captured data. It generates telemetry in the exact schema of this repository, so the same Python and Worker engines can analyse simulated runs, which makes fault injection and regression tests possible without a bench.

All values are simulation output. They are not measurements from real hardware.

## Data flow

```text
twin/src (sensor, serdes, isp, diag, pipeline)
   -> exportBundle()  ->  serdes_config.json + linux_trace.json + isp_params.json (+ twin_report.json)
        -> Python engine   (core/serdes_isp, pytest: tests/test_twin_fixtures.py)
        -> Worker engine   (worker, vitest: worker/test/twin.test.ts)
        -> SerDesLens UI   (web: Camera Twin tab -> Live Check)
```

## How simulation maps to telemetry

| Twin event | Exported field | Engine rule that reacts |
| --- | --- | --- |
| Bit errors on serialised lines (CRC-16/CCITT mismatch) | `pcap_csi_summary.csi_crc_errors`, `csi_ecc_errors`, frames with `drop_reason: csi2_crc_error` | `csi_crc_errors_detected`, `csi_ecc_error_burst`, `v4l2_frame_drops` |
| Frame counter gap | frame `dropped: true`, reason `frame_counter_gap` | `v4l2_frame_drops` |
| Link lock loss | `link_health.aeq_retrain_count`, `link_locked`, dropped frames | `aeq_lock_instability`, `link_margin_*` |
| Sensor over-temperature | `link_health.temperature_c`, margin derating | `thermal_soak_warning`, `link_margin_critical` |
| Consumer stall (system fault) | `dmabuf_free_count` drains to 0, `dmabuf_starvation` drops, latency spikes | `dmabuf_queue_starvation`, `pipeline_latency_spike_*` |
| IRQ storm (system fault) | `irq_handler_entry` events, VSync jitter | `irq_delay_contention`, `scheduler_wakeup_contention`, `vsync_jitter_*` |
| ISP settings or scene change | measured clipping, shadow noise, neutral-patch Delta-E, slanted-edge MTF50, tonal curve, histogram, 24 patches | `hdr_highlight_clipping_*`, `shadow_noise_floor_*`, `awb_delta_e_*`, `edge_mtf50_*` |

The ISP baseline is the golden tuned pipeline under nominal D65 conditions. The candidate is the configuration under test in the chosen scene. ISP parameters the twin does not model (HDR ratio, sharpening) are held constant.

## Frozen image caveat

A frozen image delivers valid frames at the right cadence, so the trace and SerDes engines see nothing wrong. The twin raises DTC C1A010 through its image-health checks and lists it in `twin_report.json`. This is intentional and shows why image-content diagnostics are needed next to link and queue checks.

## Commands

```bash
node twin/bin/twin.mjs generate-all --out fixtures_twin       # regenerate committed fixtures
node twin/bin/twin.mjs generate --scenario twin_4_dma_starvation --out /tmp/run
python3 -m serdes_isp.cli analyze --bundle /tmp/run --format both
cd twin && npm test
```

Node 20 or newer runs the twin. The Worker tests need Node 22.18 or newer, as before.

## Related material

- C++17 reference core for CRC, defect pixel correction, debounce and frame difference: `core/cpp` (sanitizer build in CI).
- Supplier onboarding checklist, code-review guidelines, interview map and hardware extension notes: `docs/camlab/`.
