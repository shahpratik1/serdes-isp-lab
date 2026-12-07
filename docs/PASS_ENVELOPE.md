# SerDesLens Twin — PASS Envelope Table

All values below are simulation output from the SerDesLens Twin virtual camera ECU. No measurements come from real hardware or any employer.

## Sweep Parameters
- Illuminants: D65, A, CWF
- Brightness: 0.3, 0.7, 1
- Analogue gain: 1x, 2x, 4x, 8x
- ISP tuning: baseline, tuned
- Temperature: 45, 55, 75, 95, 105 °C
- Total sweep points: 2160

## Summary
- PASS: 300
- WARN: 60
- FAIL: 1800

## PASS Envelope (healthy baseline conditions)

| Parameter | PASS range | Notes |
| --- | --- | --- |
| Illuminant | D65, CWF; tuned profile for A | Illuminant A raises AWB Delta-E; tuned ISP compensates in the simulation |
| Brightness | 0.3 – 1.0 | Lower brightness reduces highlight clipping |
| Analogue gain | 1.0x – 2.0x | Gain >= 4x raises noise floor and clipping |
| ISP tuning | baseline or tuned | Tuned profile reduces modeled AWB Delta-E by 1.0 under non-fault conditions |
| Temperature | 45°C – 75°C | >= 95°C triggers C1A010 thermal soak and link margin loss |
| Fault | none | Fault presets fail until their matching simulated mitigation is applied |

## Fault Preset Behaviour

| Preset | Expected Status | Primary DTCs |
| --- | --- | --- |
| healthy_d65 | PASS | none |
| fault_crc_drop | FAIL | C1A001, C1A002 |
| fault_dma_starvation | FAIL | C1A005 |
| fault_awb_regression | FAIL | C1A008 |
| fault_link_margin | FAIL | C1A001 |
| fault_vc_collision | FAIL | C1A003 |

## Notes
- A frozen image is invisible to the trace and SerDes engines. Only the Twin image-health check (C1A010) sees it.
- Applying a recommendation updates the simulated configuration and reruns the Twin. For injected faults, the matching injection is disabled as a simulation action; this is not a physical repair.
- Latency stages use separate modeled quantities: sensor readout P95, SerDes transfer, V4L2 drop state, and ISP processing latency.
- If the golden baseline is unfair for non-D65 scenes, use a per-illuminant golden option (documented in docs/PASS_ENVELOPE.md).
- All sweep results are in sweep_results.csv.