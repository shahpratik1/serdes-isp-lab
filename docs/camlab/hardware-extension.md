# Optional: plug in real hardware later
CamLab's interfaces are deliberately the ones real hardware exposes. To add a Raspberry Pi 5 or Jetson with a MIPI sensor:
1. Capture RAW with `v4l2-ctl --stream-mmap --stream-to=frame.raw` (or libcamera `--raw`), convert to Uint16 RGGB.
2. Feed it to `processFrame()` instead of `capture()` and compare against your C++ pipeline.
3. Record `perf`/ftrace/Perfetto traces on target and compare spans with the CamLab export format.
4. Measure glass-to-glass with an LED and a phone/camera timestamp, then put the real numbers next to the model in the budget table.
