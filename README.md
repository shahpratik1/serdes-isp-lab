# serdes-isp-lab

**Deterministic Automotive Camera Bring-Up, Linux Media Trace & ISP IQ Regression Lab**

`serdes-isp-lab` is a dual-runtime diagnostic suite for automotive ADAS and surround-view camera pipelines. It pairs a zero-dependency **Python 3.11+ deterministic rule engine** (`core/serdes_isp/`) with **SerDesLens** (`web/`), a static dark-mode engineering workstation deployable to GitHub Pages.

---

## Covered Automotive Camera Stack

- **High-Speed Automotive SerDes**: `GMSL2`, `GMSL3`, `FPD-Link III`, `FPD-Link IV`, and `ASA-ML` link margin (`< 3.0 dB` CRITICAL, `< 5.0 dB` WARNING), thermal soak derating, and AEQ lock/oscillation checks.
- **MIPI CSI-2 & Embedded Metadata**: TX/RX lane count and lane-rate symmetry, aggregate bandwidth vs. pixel clock + protocol overhead, Virtual Channel (`vc_id`) mapping/collisions, and `embedded_lines_top` / `embedded_lines_bottom` / `metadata_offset_bytes` validation.
- **I2C & Power-Rail Bring-Up**: `reset_to_i2c_ms < min_boot_delay_ms` boot-delay violations, `i2c_freq_khz > max_i2c_freq_khz`, missing post-soft-reset `sleep_ms`, power-rail sequencing/gap checks, and register readback diffs.
- **Embedded Linux Media Pipeline (`V4L2` / `DMA-BUF` / `Perfetto` / `FTrace` / `PCAP CSI-2`)**: Frame drops, VSync jitter (`p95`/`max`), `vb2` DMA-BUF ring starvation (`min_dmabuf_free_count <= 1`), pipeline latency spikes (`>= 15 ms` over baseline or `> 25 ms` max), CPU IRQ/scheduler contention (`irq_delay_ms > 3.0 ms`, `sched_latency_ms > 5.0 ms`), and CSI-2 CRC/ECC transport errors.
- **Automotive ISP IQ Regression Gates**: `baseline` vs. `candidate` comparison for HDR highlight clipping (`%`), shadow noise floor (`dB`), AWB ColorChecker Delta-E (`ΔE`), edge MTF50 (`%` change), and `param_diffs`.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Inputs["Telemetry & Config Bundles"]
        SC["serdes_config.json<br/>(SerDes / CSI-2 / I2C)"]
        LT["linux_trace.json<br/>(V4L2 / DMA-BUF / FTrace / PCAP)"]
        ISP["isp_params.json<br/>(Baseline vs Candidate IQ)"]
    end

    subgraph Engine["Deterministic Rule Engines (Python & TypeScript Parity)"]
        SV["SerDes & I2C Validator<br/>core/serdes_isp/serdes_validator.py<br/>web/src/analyzers/serdesValidator.ts"]
        TA["Linux Media Trace Analyzer<br/>core/serdes_isp/trace_analyzer.py<br/>web/src/analyzers/traceAnalyzer.ts"]
        IQ["ISP IQ Gate Evaluator<br/>core/serdes_isp/iq_evaluator.py<br/>web/src/analyzers/iqEvaluator.ts"]
    end

    subgraph Outputs["Reproducible Artifacts & Triage Copilot"]
        CLI["Python CLI (core/serdes_isp/cli.py)<br/>JSON Report + Markdown Supplier Brief"]
        WEB["SerDesLens Static Web UI (web/)<br/>4 Instrumentation Tabs + Custom JSON"]
        BYOK["Optional BYOK OpenAI / NVIDIA NIM<br/>(Offline Deterministic Fallback)"]
    end

    SC --> SV
    LT --> TA
    ISP --> IQ
    SV & TA & IQ --> CLI
    SV & TA & IQ --> WEB
    WEB -. "Verified findings only" .-> BYOK
```

For deeper details on the deterministic-first vs. BYOK AI boundary and Python/TypeScript ruleset parity, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Repository Layout

```text
serdes-isp-lab/
├── .agent/skills/serdes-triage/SKILL.md   # Deterministic-first agent triage skill
├── .github/workflows/ci-and-pages.yml     # CI pytest + Vite build + GitHub Pages deploy
├── core/
│   ├── pyproject.toml                     # Zero-dependency Python 3.11+ package
│   └── serdes_isp/
│       ├── __init__.py
│       ├── cli.py                         # CLI entrypoint (serdes-isp / python3 -m serdes_isp.cli)
│       ├── common.py                      # Shared deterministic helpers & finding builders
│       ├── serdes_validator.py            # SerDes, CSI-2 & I2C bring-up rules
│       ├── trace_analyzer.py              # V4L2/DMA-BUF/IRQ/Perfetto/FTrace/PCAP analyzer
│       ├── iq_evaluator.py                # ISP IQ regression gate evaluator
│       └── triage.py                      # Cross-domain synthesis & Supplier Escalation Brief
├── docs/
│   └── ARCHITECTURE.md                    # Deterministic/BYOK boundary & static architecture
├── fixtures/
│   ├── scenario_1_gmsl_crc_drop/          # GMSL2 thermal soak + I2C + metadata fault
│   ├── scenario_2_v4l2_dma_starvation/    # FPD-Link III nominal + Linux V4L2/DMA-BUF stall
│   ├── scenario_3_hdr_awb_regression/     # ASA-ML/Trace nominal + ISP v2.4-rc3 IQ regression
│   ├── scenario_4_fpdlink_vc_bringup/     # Dual AR0823AT FPD-Link III VC collision & lane mismatch
│   ├── scenario_5_fpdlink4_margin_warn/   # AR0823AT FPD-Link IV 96.5C marginal eye warning
│   ├── scenario_6_orin_multicam_healthy/  # 5-Cam Jetson Orin Multi-SerDes healthy baseline
│   └── scenario_7_orin_multicam_stress/   # 5-Cam Jetson Orin Multi-SerDes stress & contention
├── tests/
│   ├── conftest.py
│   └── test_engine.py                     # Pytest suite covering scenarios, CLI & edge cases
└── web/                                   # SerDesLens static Vite + React + TS + Tailwind app
    ├── vite.config.ts                     # base: './' for portable GitHub Pages builds
    └── src/
        ├── analyzers/                     # Client-side TypeScript analyzers matching core/
        ├── components/                    # 4 instrumentation tabs + JSON customizer drawer
        ├── fixtures/                      # Bundled JSON + SVG fixtures for standalone browser run
        └── types/diagnostics.ts           # FullAnalysisReport & domain TypeScript interfaces
```

---

## Quick Start: Python CLI (`core/serdes_isp/cli.py`)

### Install & Run Tests

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install pytest
pip install -e ./core

pytest -v tests/
```

### Run Deterministic Triage on a Scenario Bundle

You can invoke the CLI either via module path (`PYTHONPATH=core python3 -m serdes_isp.cli`) or via the installed console script (`serdes-isp`):

```bash
# Generate both deterministic JSON report and Markdown Supplier Escalation Brief
python3 -m serdes_isp.cli analyze \
  --bundle fixtures/scenario_1_gmsl_crc_drop \
  --format both

# Evaluate all scenarios together as a batch matrix report
python3 -m serdes_isp.cli analyze-all \
  --fixtures-dir fixtures \
  --format both \
  --output-dir ./artifacts

# Specify individual files and an output directory
python3 -m serdes_isp.cli analyze \
  --serdes fixtures/scenario_2_v4l2_dma_starvation/serdes_config.json \
  --trace fixtures/scenario_2_v4l2_dma_starvation/linux_trace.json \
  --isp fixtures/scenario_2_v4l2_dma_starvation/isp_params.json \
  --format both \
  --output-dir ./artifacts
```

Supported `--format` values: `json`, `markdown`, `both`.

---

## Canonical Failure Scenarios (`fixtures/`)

Each bundle under `fixtures/` contains `serdes_config.json`, `linux_trace.json`, `isp_params.json`, and `telemetry_chart.svg`:

| Scenario Bundle | Pipeline Configuration | Primary Domain | Verdict & Severity | Key Diagnostic Highlights |
| --- | --- | --- | --- | --- |
| `fixtures/scenario_1_gmsl_crc_drop` | Sony IMX728 + MAX96717 GMSL2 + MAX96724 → Orin CSI-2 (4-lane @ 1500 Mbps) | `serdes` | `FAIL` (`P0`) | 105°C soak drops `link_margin_db` to `2.1 dB`, AEQ oscillation, `14` CSI-2 CRC & `47` ECC errors, `4/120` dropped frames (`3.33%`), `reset_to_i2c_ms: 2.0` (`< 5.0 ms`), metadata offset mismatch (`expected: 128`, `configured: 64`); IQ `PASS` |
| `fixtures/scenario_2_v4l2_dma_starvation` | Onsemi AR0823AT + TI DS90UB953 FPD-Link III + DS90UB960 → Linux V4L2 (`vb2-dma-contig`, 4-buffer ring, 30 fps) | `media_trace` | `FAIL` (`P0`) | SerDes `PASS` (`8.4 dB`); CPU0 IRQ/scheduler contention causes latency spikes up to `28.5 ms` (vs. `~10.2 ms` nominal), `min_dmabuf_free_count: 0`, `5` starvation events, `3/120` dropped frames, VSync jitter p95 `4.2 ms`; IQ `PASS` |
| `fixtures/scenario_3_hdr_awb_regression` | OmniVision OX08B40 + ASA-ML → Automotive ISP (`v2.4-rc3`) | `isp_iq` | `FAIL` (`P1`) | SerDes `PASS` (`7.9 dB`); Trace `PASS` (`0` drops, `33.33 ms` cadence, max `10.6 ms`); candidate `v2.4-rc3` regresses highlight clipping (`0.9% -> 8.6%`), shadow noise (`-41.2 dB -> -32.8 dB`), AWB Delta-E (`1.8 -> 6.4`), and edge MTF50 (`-18.4%`) |
| `fixtures/scenario_4_fpdlink_vc_bringup` | Dual Onsemi AR0823AT + TI DS90UB953/960 (FPD-Link III) → Linux V4L2 | `serdes` | `FAIL` (`P0`) | Dual-stream `CSI0 VC0` collision, TX/RX lane count mismatch (`4` vs `2`), I2C bus clock exceeded (`1000 > 400 kHz`), missing soft-reset sleep, power-rail order violations, and register readback diffs |
| `fixtures/scenario_5_fpdlink4_margin_warn` | Onsemi AR0823AT + TI DS90UB971/9702 (FPD-Link IV) → Linux V4L2 | `serdes` | `WARN` (`P2`) | 96.5°C soak degrades margin to `4.1 dB` (`< 5.0 dB` WARN), AEQ retrain instability, and `5` CSI-2 ECC errors without frame drops (`0/120`); IQ `PASS` |
| `fixtures/scenario_6_orin_multicam_healthy` | 5-Cam Suite (`IMX728` GMSL2, `AR0823AT` FPD-Link III, `OX08B40` GMSL3, `IMX623` FPD-Link IV, `AR0233AT` GMSL2) → Jetson Orin CSI-2 (8L @ 2500 Mbps) | `none` | `PASS` (`NONE`) | All 5 camera links pass together (`7.4–9.1 dB` margin, `65.8%` CSI-2 utilization, `0` drops, `0` CRC/ECC, `16`-slot DMA-BUF healthy, ISP IQ within gate) |
| `fixtures/scenario_7_orin_multicam_stress` | 5-Cam Suite (`IMX728` GMSL2, `AR0823AT` FPD-Link III, `OX08B40` GMSL3, `IMX623` FPD-Link IV, `AR0233AT` GMSL2) → Jetson Orin CSI-2 (8L @ 2500 Mbps) | `serdes` | `FAIL` (`P0`) | Multi-domain stress: `CSI0 VC0` collision (`IMX728`/`OX08B40`), `IMX728` `2.3 dB` @ `102°C`, `AR0823AT` I2C boot delay (`2.5 ms`), `IMX623` VC map & reg diff, `AR0233AT` `4.1 dB` warn + DMA-BUF starvation (`6/120` drops) + IQ highlight/AWB regression |

---

## SerDesLens Web Workstation (`web/`)

`SerDesLens` is a dark-mode automotive instrumentation UI built with Vite, React, TypeScript, and Tailwind CSS. It ships with all seven canonical scenarios bundled in `web/src/fixtures/` and supports uploading, pasting, or live-editing custom `serdes_config.json`, `linux_trace.json`, and `isp_params.json` payloads directly in the browser.

### Five Workstation Views
0. **All Scenarios Check (Matrix)** — Simultaneous pass/warn/fail batch check across all 7 scenarios, side-by-side 5-camera Jetson Orin link comparison (`S6` vs `S7`), 1-click drill-down, and Markdown Matrix export.
1. **SerDes & CSI-2 Link Auditor** — Interactive lane/virtual-channel topology SVG, multi-camera `links[]` aggregation table, I2C timing and power-rail checks, and register/metadata diff viewer.
2. **Linux Media Trace & Cadence Profiler** — Frame-to-frame latency and VSync jitter chart, V4L2 DMA-BUF queue depth timeline, and IRQ/scheduler/CRC callouts.
3. **ISP IQ Regression Gate** — Side-by-side HDR tonal curve and Macbeth color/low-light comparisons, MTF50/SNR/Highlight/Delta-E gate badges, and `param_diffs` table.
4. **AI Triage & Supplier Escalation Copilot** — Deterministic root-cause synthesis, 1-click Copy and `.md` Download for the five-section **Supplier Escalation Brief**, plus optional BYOK OpenAI-compatible / NVIDIA NIM enrichment with automatic offline deterministic fallback.

### Local Web Development

```bash
cd web
npm install
npm run dev       # Start local dev server
npm run build     # Runs tsc --noEmit && vite build -> web/dist/
npm run preview   # Preview static production bundle locally
```

---

## Agent Triage Skill

AI coding agents operating in this repository follow [.agent/skills/serdes-triage/SKILL.md](.agent/skills/serdes-triage/SKILL.md), which codifies:
- Deterministic-first validation order (`serdes` → `media_trace` → `isp_iq`)
- Threshold tables across SerDes, CSI-2, I2C, Linux V4L2/DMA-BUF, and ISP IQ
- Escalation ownership routing matrix
- Exact `# Supplier Escalation Brief` Markdown structure

---

## GitHub Pages Deployment & CI/CD

Automated testing and static deployment are configured in [.github/workflows/ci-and-pages.yml](.github/workflows/ci-and-pages.yml):

1. **Path-Portable Static Build (`base: './'`)**: `web/vite.config.ts` sets `base: './'`, generating relative asset URLs in `web/dist/` so the app works identically on project subpaths (`https://<user>.github.io/<repo>/`), custom domains, or local static servers.
2. **Continuous Integration (`test-and-build`)**: Runs on every `push` and `pull_request` to `main` (and `workflow_dispatch`):
   - Sets up Python 3.11, installs `pytest` and `-e ./core`, and runs `pytest -v tests/`.
   - Sets up Node.js 20, runs `cd web && npm install && npm run build` (safe without `web/package-lock.json`).
   - Uploads `web/dist` via `actions/upload-pages-artifact@v3` on pushes to `main`.
3. **Automated GitHub Pages Publish (`deploy-pages`)**: On `push` to `main`, configures Pages via `actions/configure-pages@v5` and publishes the verified `web/dist` artifact via `actions/deploy-pages@v4`.

To enable deployment in your GitHub repository:
1. Open **Settings → Pages → Build and deployment**.
2. Set **Source** to **GitHub Actions**.
3. Push to `main` (or manually trigger **CI & Deploy SerDesLens Pages** via `workflow_dispatch`).
