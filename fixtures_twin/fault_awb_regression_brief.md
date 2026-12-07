# SerDesLens Twin — Supplier Escalation Brief

> **SIMULATED DATA** — All values in this report are output from the SerDesLens Twin
> virtual camera ECU simulator. No measurements come from real hardware or any employer.

## Simulation Metadata
- Scenario: fault_awb_regression
- Illuminant: A
- Brightness: 0.4
- Analogue gain: 4x
- ISP tuning: tuned
- Temperature: 55 C
- Frames: 120 (0 dropped)
- Generated: 2026-12-04T17:45:53.549Z
- Simulated: true

## Overall Status
- Status: **FAIL**

## Diagnostic Trouble Codes (DTC)
- C1A008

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
- Highlight clipping: 3.2%
- Shadow noise floor: -33 dB
- AWB Delta-E: 7.7
- Edge MTF50: 0.32 cy/px
- ISP payload bytes/frame: 7651584
- ISP latency: 6 ms

## SerDes Link Health
- Required bandwidth: 1836.4 Mbps
- Bandwidth utilization: 30.6%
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
- Dropped frames: 0
- Drop rate: 0.00%

## Latency Budget
- Sensor capture: 16.01 ms / 8 ms budget (FAIL)
- SerDes link: 2 ms / 4 ms budget (OK)
- V4L2 / DMA-BUF: 16.49 ms / 6 ms budget (FAIL)
- ISP pipeline: 6 ms / 6 ms budget (WARN)

## Recommendations
- [WARNING] ISP AWB Delta-E exceeds threshold — AWB Delta-E at 7.7 exceeds 4.0 under A.
  Rule: C1A008 | Stage: isp | Action: Recalibrate AWB matrix for current illuminant; consider tuned ISP profile.
- [WARNING] ISP highlight clipping elevated — Highlight clipping at 3.2% exceeds 2.5%.
  Rule: ISP-CLIP | Stage: isp | Action: Reduce analogue gain or adjust exposure; check tone-mapping knee.

---
SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. No measurements come from real hardware or any employer.