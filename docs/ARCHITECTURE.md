# Architecture & Design Principles

`serdes-isp-lab` combines a zero-dependency **Python 3.11+ deterministic diagnostic engine** (`core/serdes_isp/`) with **SerDesLens**, a 100% static browser-based automotive camera engineering workstation (`web/`). Both runtimes enforce identical engineering rules across the physical SerDes link, Linux media pipeline, and ISP image quality (IQ) stack.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Fixtures["Canonical Telemetry & Config Bundles"]
        F1["fixtures/<br/>(CLI & pytest bundles)"]
        F2["web/src/fixtures/<br/>(Browser-bundled fixtures)"]
        F3["Custom JSON Upload / Paste<br/>(serdes_config, linux_trace, isp_params)"]
    end

    subgraph PythonCore["Python Deterministic Core (core/serdes_isp/)"]
        PY_S["serdes_validator.py<br/>GMSL2/3, FPD-Link III/IV, ASA-ML,<br/>CSI-2 & I2C Bring-Up"]
        PY_T["trace_analyzer.py<br/>V4L2, DMA-BUF, IRQ/Sched,<br/>Perfetto/FTrace & PCAP/CSI-2"]
        PY_I["iq_evaluator.py<br/>HDR Clip, Shadow Noise,<br/>AWB Delta-E, MTF50"]
        PY_CLI["cli.py<br/>JSON Report & Markdown<br/>Supplier Escalation Brief"]
    end

    subgraph WebCore["SerDesLens Browser Analyzers (web/src/analyzers/)"]
        TS_S["serdesValidator.ts"]
        TS_T["traceAnalyzer.ts"]
        TS_I["iqEvaluator.ts"]
        TS_E["escalationBrief.ts<br/>Deterministic Synthesis +<br/>Supplier Brief Generator"]
    end

    subgraph WebUI["SerDesLens Static UI (GitHub Pages: base './')"]
        T1["Tab 1: SerDes & CSI-2 Link Auditor"]
        T2["Tab 2: Linux Media Trace & Cadence Profiler"]
        T3["Tab 3: ISP IQ Regression Gate"]
        T4["Tab 4: AI Triage & Supplier Escalation Copilot"]
    end

    subgraph AI["Optional BYOK Boundary"]
        BYOK["User-Supplied OpenAI-Compatible / NVIDIA NIM Endpoint<br/>(Receives ONLY verified deterministic findings)"]
        FALLBACK["Graceful Offline Fallback<br/>(Deterministic triage_synthesis)"]
    end

    F1 --> PY_S & PY_T & PY_I --> PY_CLI
    F2 & F3 --> TS_S & TS_T & TS_I --> TS_E
    TS_S --> T1
    TS_T --> T2
    TS_I --> T3
    TS_E --> T4
    TS_E -->|"Optional user-triggered request"| BYOK
    TS_E -->|"No API key / offline / error"| FALLBACK
    BYOK & FALLBACK --> T4
```

---

## Deterministic-First vs. AI-Assisted (BYOK) Triage Boundary

Automotive camera bring-up and regression gating demand **reproducibility, auditability, and zero hallucinated measurements**. A fabricated register readback, misquoted CRC count, or invented latency percentile compromises supplier escalations and safety sign-off.

To prevent this, `serdes-isp-lab` enforces a strict architectural separation between **deterministic verification** and **optional AI-assisted synthesis**:

### 1. Deterministic Rule Engine (Mandatory Source of Truth)
- **Executes first, always offline-capable**: Every bundle passes through deterministic validators before any narrative generation.
- **Zero-hallucination telemetry**: All verdicts (`PASS`, `WARN`, `FAIL`), incident severities (`NONE`, `P2`, `P1`, `P0`), primary domain attribution (`serdes`, `media_trace`, `isp_iq`, `none`), metrics, rule findings, and parameter diffs are computed algebraically from the input JSON files.
- **Reproducible CI gating**: Running `python3 -m serdes_isp.cli analyze` (with optional `--strict` to exit `1` on `FAIL`) or `pytest` produces deterministic JSON (`schema_version: "1.0.0"`) and structured Markdown output suitable for regression comparisons across commits and hardware-in-the-loop (HIL) runs.

### 2. Optional BYOK AI Copilot Layer (Formatting & Contextualization Only)
- **Strict input boundary**: When an engineer enters a Bring-Your-Own-Key (BYOK) **OpenAI-compatible**, **NVIDIA NIM**, or local **Ollama / vLLM** (`/v1/chat/completions`) endpoint, model name, and optional API key in Tab 4 (*AI Triage & Supplier Escalation Copilot*), the browser sends only the already-computed deterministic `FullAnalysisReport` summary and findings—never asking the LLM to compute raw metrics or invent thresholds.
- **Zero credential persistence / zero proxy**: Credentials remain strictly in client memory for the active browser session; `serdes-isp-lab` operates no backend server or proxy.
- **Graceful offline fallback**: When no API key is configured, when running on an isolated automotive lab network, or if the BYOK endpoint returns an error, `escalationBrief.ts` cleanly falls back to `DETERMINISTIC_FALLBACK` (`triage_synthesis`) and still produces the complete five-section **Supplier Escalation Brief** (copyable and downloadable as `.md`).

---

## Shared Ruleset Parity (`core/serdes_isp/` ↔ `web/src/analyzers/`)

Both the Python CLI (`core/serdes_isp/`) and the browser TypeScript workstation (`web/src/analyzers/`) implement matching domain evaluators, report schemas (`schema_version: "1.0.0"`), and diagnostic thresholds:

| Diagnostic Domain | Python Module (`core/serdes_isp/`) | TypeScript Module (`web/src/analyzers/`) | Shared Rules & Thresholds |
| --- | --- | --- | --- |
| **SerDes, CSI-2 & I2C Bring-Up** | `serdes_validator.py` | `serdesValidator.ts` | Protocols: `GMSL2`, `GMSL3`, `FPD-Link III`, `FPD-Link IV`, `ASA-ML`; Link margin `< 3.0 dB` (`CRITICAL`), `< 5.0 dB` (`WARNING`); AEQ lock/oscillation & thermal soak checks; CSI-2 `tx_lanes` vs `rx_lanes`, lane rate symmetry, aggregate bandwidth vs pixel rate + overhead; `vc_id` collisions/mapping; `embedded_lines_top`/`bottom` & `metadata_offset_bytes` mismatch; I2C `reset_to_i2c_ms < min_boot_delay_ms`, `i2c_freq_khz > max_i2c_freq_khz`, missing post-soft-reset `sleep_ms`, power-rail order/gap violations, register readback diffs |
| **Linux Media Trace & PCAP/CSI-2** | `trace_analyzer.py` | `traceAnalyzer.ts` | Frame drops (`dropped_frames`, `drop_rate_pct`); VSync jitter (`vsync_jitter_ms_p95`, `vsync_jitter_ms_max`); DMA-BUF starvation (`min_dmabuf_free_count <= 1`, `dmabuf_starvation_events > 0`); pipeline latency spikes (`>= 15.0 ms` over nominal baseline or `latency_ms_max > 25.0 ms`); IRQ/scheduler contention (`irq_delay_ms > 3.0 ms`, `sched_latency_ms > 5.0 ms`); `pcap_csi_summary` CRC/ECC error correlation |
| **ISP IQ Regression Gate** | `iq_evaluator.py` | `iqEvaluator.ts` | Highlight clipping (`candidate > 2.5%` or `delta > +1.5%` → `CRITICAL`); shadow noise floor (`delta > +2.0 dB` or `candidate > -34.0 dB`); AWB Delta-E (`candidate > 4.0` or `shift > +2.0`); edge MTF50 delta (`< -10.0%` or `> +20.0%`); `baseline` vs `candidate` `param_diffs` |
| **Synthesis, Validation & Escalation Brief** | `triage.py`, `common.py`, `cli.py` | `escalationBrief.ts`, `jsonValidation.ts`, `index.ts` | `FullAnalysisReport` (`schema_version: "1.0.0"`), primary-domain attribution, escalation ownership routing, deterministic 5-section Markdown `# Supplier Escalation Brief`, custom JSON schema validation |

### Fixture Bundle Parity
- CLI & pytest consume canonical JSON + SVG bundles from `fixtures/`:
  - `fixtures/scenario_1_gmsl_crc_drop/`
  - `fixtures/scenario_2_v4l2_dma_starvation/`
  - `fixtures/scenario_3_hdr_awb_regression/`
- `web/src/fixtures/` bundles matching scenario payloads directly into the Vite TypeScript graph so the static web application runs standalone without filesystem access or a backend API.

---

## 100% Static GitHub Pages Architecture (`base: './'`)

`SerDesLens` is designed to run anywhere static HTML/JS/CSS can be served—GitHub Pages project subpaths (`https://<owner>.github.io/<repo>/`), custom domains (`/`), local `vite preview`, or offline lab file servers:

1. **Relative Asset Resolution (`base: './'`)**:
   - `web/vite.config.ts` sets `base: './'` and `build.outDir: 'dist'`.
   - Vite emits relative `./assets/...` references in `web/dist/index.html`, eliminating hardcoded `/repo-name/` path assumptions and avoiding broken scripts or stylesheets across deployment environments.
2. **Client-Side Execution Model**:
   - All fixture data, TypeScript analyzers, interactive SVG telemetry visualizations, JSON editors/uploaders, and Markdown export buttons run 100% inside the browser.
   - No Node.js or Python backend is deployed; `.github/workflows/ci-and-pages.yml` builds `web/dist/` after running `pytest` on the Python core and publishes the static artifact via `actions/upload-pages-artifact@v3` and `actions/deploy-pages@v4`.
3. **Zero-Lockfile CI Compatibility**:
   - Because `web/package-lock.json` is optional, `.github/workflows/ci-and-pages.yml` deliberately configures `actions/setup-node@v4` without `cache: 'npm'` and runs `npm install && npm run build` inside `web/`.
