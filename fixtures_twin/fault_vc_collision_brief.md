# SerDesLens Twin — Supplier Escalation Brief

> **SIMULATED DATA** — All values in this report are output from the SerDesLens Twin
> virtual camera ECU simulator. No measurements come from real hardware or any employer.

## Simulation Metadata
- Scenario: fault_vc_collision
- Illuminant: D65
- Brightness: 0.7
- Analogue gain: 1x
- ISP tuning: baseline
- Temperature: 55 C
- Frames: 120 (10 dropped)
- Generated: 2026-12-04T17:45:53.551Z
- Simulated: true

## Overall Status
- Status: **FAIL**

## Diagnostic Trouble Codes (DTC)
- C1A003

## Link Health
- Link margin: 5.5 dB
- Temperature: 55 C
- AEQ locked: true
- AEQ oscillation: false
- AEQ retrain count: 0
- Link locked: true
- CRC errors: 0
- ECC errors: 0

## ISP Metrics
- Highlight clipping: 0.8%
- Shadow noise floor: -41.5 dB
- AWB Delta-E: 1.6
- Edge MTF50: 0.4 cy/px
- ISP payload bytes/frame: 2194387
- ISP latency: 4 ms

## SerDes Link Health
- Required bandwidth: 1053.3 Mbps
- Bandwidth utilization: 17.6%
- Link margin: 5.5 dB
- Temperature: 55 C
- AEQ locked: true
- AEQ oscillation: false
- AEQ retrain count: 0
- Link locked: true
- CRC errors: 0
- ECC errors: 0

## Frame Timeline
- Total frames: 120
- Dropped frames: 10
- Drop rate: 8.33%

## Latency Budget
- Sensor capture: 14.01 ms / 8 ms budget (FAIL)
- SerDes link: 2 ms / 4 ms budget (OK)
- V4L2 / DMA-BUF: 14.49 ms / 6 ms budget (FAIL)
- ISP pipeline: 4 ms / 6 ms budget (OK)

## Recommendations
- None — all checks passed.

---
SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. No measurements come from real hardware or any employer.