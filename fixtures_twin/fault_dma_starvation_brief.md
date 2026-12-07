# SerDesLens Twin — Supplier Escalation Brief

> **SIMULATED DATA** — All values in this report are output from the SerDesLens Twin
> virtual camera ECU simulator. No measurements come from real hardware or any employer.

## Simulation Metadata
- Scenario: fault_dma_starvation
- Illuminant: D65
- Brightness: 0.7
- Analogue gain: 1x
- ISP tuning: baseline
- Temperature: 55 C
- Frames: 120 (11 dropped)
- Generated: 2026-12-04T17:45:53.548Z
- Simulated: true

## Overall Status
- Status: **FAIL**

## Diagnostic Trouble Codes (DTC)
- C1A005

## Link Health
- Link margin: 6 dB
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
- ISP payload bytes/frame: 10533059
- ISP latency: 4 ms

## SerDes Link Health
- Required bandwidth: 2527.9 Mbps
- Bandwidth utilization: 42.1%
- Link margin: 6 dB
- Temperature: 55 C
- AEQ locked: true
- AEQ oscillation: false
- AEQ retrain count: 0
- Link locked: true
- CRC errors: 0
- ECC errors: 0

## Frame Timeline
- Total frames: 120
- Dropped frames: 11
- Drop rate: 9.17%

## Latency Budget
- Sensor capture: 19.01 ms / 8 ms budget (FAIL)
- SerDes link: 2 ms / 4 ms budget (OK)
- V4L2 / DMA-BUF: 19.49 ms / 6 ms budget (FAIL)
- ISP pipeline: 4 ms / 6 ms budget (OK)

## Recommendations
- None — all checks passed.

---
SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. No measurements come from real hardware or any employer.