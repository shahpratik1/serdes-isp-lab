# Supplier onboarding checklist (sensor, SerDes, SoC)

## Before kick-off
- [ ] Interface control document: CSI-2 lanes and rate, virtual channels, data types, embedded-data layout
- [ ] Register map and bring-up sequence with timing constraints; I2C addresses and address-translation plan
- [ ] Safety manual and FMEDA, claimed ASIL, diagnostic coverage per mechanism
- [ ] ASPICE evidence level agreed (SWE.1 to SWE.6), tooling and traceability format
- [ ] Cybersecurity: ISO/SAE 21434 interface agreement, secure boot of sensor/serializer firmware

## Technical deliverables
- [ ] ISP documentation: block diagram, bit depths, latency per block, tuning parameter files and tools
- [ ] Reference tuning on a golden sample: ColorChecker, slanted edge, noise and low-light charts
- [ ] HDR/LED-flicker mitigation behaviour, flicker-frequency test results
- [ ] Link budget: cable length, connector, EMC test reports, error-rate targets
- [ ] Diagnostic features: built-in test pattern, temperature, link lock and error counters, frame-counter in embedded data
- [ ] Sample plan, errata list, change-notification process

## Integration gates
1. Bring-up: link locks, test pattern received bit-exact
2. Streaming: no CRC errors over 24 h soak
3. Image quality: metrics inside agreed limits (ΔE, MTF50, SNR, dynamic range)
4. Diagnostics: injected faults produce the expected DTCs
5. Regression: tuning files versioned, CI runs the IQ gate on every change
