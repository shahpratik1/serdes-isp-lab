# SerDesLens Twin — Supplier Escalation Brief

> **SIMULATED DATA** — All values in this report are output from the SerDesLens Twin
> virtual camera ECU simulator. No measurements come from real hardware or any employer.

## Simulation Metadata
- Scenario: fault_link_margin
- Illuminant: D65
- Brightness: 0.7
- Analogue gain: 1x
- ISP tuning: baseline
- Temperature: 96.5 C
- Frames: 120 (0 dropped)
- Generated: 2026-12-04T17:45:53.550Z
- Simulated: true

## Overall Status
- Status: **FAIL**

## Diagnostic Trouble Codes (DTC)
- C1A001
- C1A002
- C1A010

## Link Health
- Link margin: 2.1 dB
- Temperature: 96.5 C
- AEQ locked: false
- AEQ oscillation: true
- AEQ retrain count: 14
- Link locked: true
- CRC errors: 14
- ECC errors: 47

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
- Link margin: 2.1 dB
- Temperature: 96.5 C
- AEQ locked: false
- AEQ oscillation: true
- AEQ retrain count: 14
- Link locked: true
- CRC errors: 14
- ECC errors: 47

## Frame Timeline
- Total frames: 120
- Dropped frames: 0
- Drop rate: 0.00%

## Latency Budget
- Sensor capture: 17.01 ms / 8 ms budget (FAIL)
- SerDes link: 6 ms / 4 ms budget (FAIL)
- V4L2 / DMA-BUF: 17.49 ms / 6 ms budget (FAIL)
- ISP pipeline: 4 ms / 6 ms budget (OK)

## Recommendations
- [WARNING] SerDes link margin below threshold — Link margin at 2.1 dB is below 5 dB.
  Rule: C1A001 | Stage: serdes | Action: Check cable length, temperature, and AEQ settings; reduce link rate if needed.
- [CRITICAL] Thermal soak detected — Sensor temperature at 96.5°C exceeds 95°C threshold.
  Rule: C1A010 | Stage: imager | Action: Improve cooling or reduce frame rate / resolution to lower power dissipation.

---
SIMULATED DATA — All values below are output from the SerDesLens Twin virtual camera ECU simulator. No measurements come from real hardware or any employer.