# Code review guidelines for camera pre-processing code

1. Buffer ownership: one owner at a time; DMA-BUF fds closed on every path; no use after queue-back.
2. Real-time behaviour: no allocation, no blocking IO and no unbounded loops in the frame path; document worst-case time.
3. Timestamps: state the clock (monotonic, sensor, PTP) at every hand-over; never mix domains.
4. Error handling: every I2C, ioctl and DMA call checked; failures reach the diagnostics path, not only a log line.
5. Numerics: define bit depth and range at each stage; explain every clamp.
6. Safety: no silent fallback that hides a fault; debounce parameters justified.
7. Style: MISRA C++ / AUTOSAR C++14 rules as applicable (no exceptions in the hot path, fixed-width types, no implicit narrowing).
8. Tests: every bug fix adds a test; IQ-affecting changes attach before/after metrics.
9. Tracing: new stages emit named trace spans.
10. Tone: ask questions, give reasons, link evidence. Mentoring happens in reviews.
