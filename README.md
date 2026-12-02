# serdes-isp-lab

**Deterministic Automotive Camera Bring-Up, Linux Media Trace & ISP IQ Regression Lab**

> **Live Web Workstation (`SerDesLens`)**: https://shahpratik1.github.io/serdes-isp-lab/

`serdes-isp-lab` is a dual-runtime diagnostic suite for automotive ADAS and surround-view camera pipelines. It pairs a zero-dependency **Python 3.11+ deterministic rule engine** (`core/serdes_isp/`) with **SerDesLens** (`web/`), a 100% static dark-mode engineering workstation hosted on GitHub Pages.

## Who This Is For & How Teams Use It

When an automotive camera stream drops frames, fails bring-up, or regresses image quality, finger-pointing across **Sensor**, **SerDes**, **Tier-1 Harness**, **SoC/Linux BSP**, and **ISP Tuning** teams slows down root-cause resolution. `serdes-isp-lab` isolates the failing layer deterministically first:

1. **Validate Physical Bring-Up (`serdes_config.json`)** — Catch SerDes link margin collapse, thermal/AEQ instability, MIPI CSI-2 lane/virtual-channel collisions, metadata byte-offset mismatches, and I2C/power-rail timing violations.
2. **Profile Embedded Linux Capture (`linux_trace.json`)** — Pinpoint `vb2` DMA-BUF ring starvation, CPU IRQ/scheduler contention spikes, VSync jitter, and CSI-2 CRC/ECC bursts.
3. **Gate ISP Image Quality (`isp_params.json`)** — Quantify baseline vs. candidate regressions across HDR highlight clipping, shadow noise floor, AWB ColorChecker Delta-E, and edge MTF50.
4. **Export a Supplier Escalation Brief** — Generate a reproducible Markdown bug brief routed to the exact owning supplier/team, or plug in a new supplier's JSON config directly in the browser or CLI.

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
│       ├── iq_evaluator.py                # ISP IQ regression gate evaluator
│       ├── matrix.py                      # Component catalog, attribution & Imager x SerDes matrix
│       ├── serdes_validator.py            # SerDes, CSI-2 & I2C bring-up rules
│       ├── trace_analyzer.py              # V4L2/DMA-BUF/IRQ/Perfetto/FTrace/PCAP analyzer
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

# Evaluate all scenarios together as a batch matrix report (or --view components)
python3 -m serdes_isp.cli analyze-all \
  --fixtures-dir fixtures \
  --format both \
  --output-dir ./artifacts

# Evaluate a single scenario across Imager x SerDes hardware combinations
python3 -m serdes_isp.cli matrix \
  --bundle fixtures/scenario_2_v4l2_dma_starvation \
  --imagers IMX728,AR0823AT,IMX623 \
  --serdes-pairs MAX96717_GMSL2,DS90UB953_FPD3,DS90UB971_FPD4 \
  --format both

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

`SerDesLens` is an eye-soothing **Hybrid Daylight** (with 1-click **Dark Bench** toggle) automotive instrumentation UI built with Vite, React, TypeScript, and Tailwind CSS. It ships with all seven canonical scenarios bundled in `web/src/fixtures/` and supports swapping Imagers, Serializers, Deserializers, SoCs, and ISP profiles or live-editing custom JSON payloads directly in the browser.

### Five Workstation Views
0. **Matrix & What-If Lab** — Scenario × 6-Stage Component Attribution Matrix (`Imager`, `Serializer`, `Link`, `Deserializer`, `SoC/V4L2`, `ISP`), clickable component test inspection, 5-camera Jetson Orin comparison (`S6` vs `S7`), and a **Same-Scenario Hardware Swapper** (`5 Imagers × 6 SerDes Pairs` matrix) whose swapped configurations can be loaded straight into Tabs 1–4.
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

## Customizing for a New Supplier, Hardware Chain, or Scenario

Whether you are onboarding a new camera vendor, switching SerDes/SoC platforms (e.g., Qualcomm, TI TDA4, Renesas R-Car, NVIDIA Orin, NXP), or adapting pass/fail gates for your program, you can customize `serdes-isp-lab` in three ways:

### 1. Instant Browser Tweak (Zero Code / No Install)

Open **SerDesLens** (`https://shahpratik1.github.io/serdes-isp-lab/` or `cd web && npm run dev`) and click **`Edit / Upload JSON`** in the top bar:
- Upload or paste your own `serdes_config.json`, `linux_trace.json`, or `isp_params.json`.
- Edit fields live (e.g., swap `"serializer"` / `"deserializer"`, change `"link_protocol"` to `"GMSL3"` / `"FPD-Link IV"` / `"ASA-ML"`, adjust `"link_margin_db"`, `"reset_to_i2c_ms"`, `"virtual_channels"`, or `frames[]` latencies) — the 5 workstation tabs recompute instantaneously and export an updated **Supplier Escalation Brief**.
- Click **`Reset`** anytime to revert to the selected scenario bundle.

### 2. Add a New Supplier Scenario Bundle (CLI & Optional Web Preset)

1. **Clone an existing fixture folder** as your starting template:
   ```bash
   cp -r fixtures/scenario_1_gmsl_crc_drop fixtures/scenario_8_custom_supplier
   ```
   *(Or copy `fixtures/scenario_6_orin_multicam_healthy` if your bench runs multiple cameras simultaneously via `links[]`.)*

2. **Customize the 3 JSON files** inside `fixtures/scenario_8_custom_supplier/`:

   - **`serdes_config.json`** — Sensor, SerDes pair, CSI-2 lanes/VCs, metadata offsets, I2C boot timing, power rails, and link health:
     ```json
     {
       "scenario_id": "scenario_8_custom_supplier",
       "link_protocol": "FPD-Link IV",
       "serdes_link_rate_mbps": 13500,
       "sensor": { "part": "Sony IMX623", "width": 1920, "height": 1536, "fps": 30, "bpp": 12, "format": "RAW12" },
       "serializer": { "part": "TI DS90UB971", "protocol": "FPD-Link IV", "i2c_addr": "0x1A" },
       "deserializer": { "part": "TI DS90UB9702", "protocol": "FPD-Link IV", "i2c_addr": "0x30" },
       "soc_receiver": { "part": "SoC CSI-2 RX", "interface": "csi0" },
       "csi2": {
         "phy_type": "D-PHY",
         "tx_lanes": 4,
         "rx_lanes": 4,
         "tx_lane_rate_mbps": 1500,
         "rx_lane_rate_mbps": 1500,
         "virtual_channels": [
           { "stream_id": "cam_rear", "csi_port": "CSI0", "tx_vc_id": 0, "rx_vc_id": 0, "data_type": "RAW12", "width": 1920, "height": 1536, "fps": 30, "bpp": 12 }
         ],
         "embedded_metadata": {
           "embedded_lines_top": { "expected": 2, "configured": 2 },
           "embedded_lines_bottom": { "expected": 0, "configured": 0 },
           "metadata_offset_bytes": { "expected": 128, "configured": 128 }
         }
       },
       "i2c": {
         "reset_to_i2c_ms": 8.0,
         "min_boot_delay_ms": 5.0,
         "i2c_freq_khz": 400,
         "max_i2c_freq_khz": 400,
         "init_sequence": [],
         "register_readbacks": []
       },
       "power_rails": [],
       "link_health": {
         "link_margin_db": 6.8,
         "temperature_c": 75.0,
         "aeq_locked": true,
         "aeq_oscillation": false,
         "aeq_retrain_count": 0,
         "link_locked": true
       }
     }
     ```
     > **Multi-camera setups:** Set `"link_protocol": "MULTI"` and add a `"links": [ ... ]` array (one object per camera chain with its own `link_id`, `link_protocol`, `serdes_link_rate_mbps`, `csi_port`, `tx_vc_id`/`rx_vc_id`, `sensor`, `serializer`, `deserializer`, `i2c`, and `link_health`) — see `fixtures/scenario_6_orin_multicam_healthy/serdes_config.json` for a complete 5-camera template.

   - **`linux_trace.json`** — `target_fps`, `nominal_latency_ms`, `v4l2` (`allocator`, `dmabuf_ring_size`), `pcap_csi_summary` (`csi_crc_errors`, `csi_ecc_errors`), `frames[]` (`frame_id`, `ts_ms`, `vsync_jitter_ms`, `latency_ms`, `dmabuf_free_count`, `dropped`), and `events[]` (`irq_delay_ms`, `sched_latency_ms`).
   - **`isp_params.json`** — `baseline` and `candidate` objects with `version`, `params` dictionary, and `metrics` (`highlight_clipping_pct`, `shadow_noise_floor_db`, `awb_delta_e`, `edge_mtf50`), plus optional `tonal_curve[]`, `histogram[]`, and `macbeth_patches[]`.

3. **Run the diagnostic engine immediately**:
   ```bash
   PYTHONPATH=core python3 -m serdes_isp.cli analyze \
     --bundle fixtures/scenario_8_custom_supplier \
     --format both

   # Or evaluate all bundles together in a single matrix report:
   PYTHONPATH=core python3 -m serdes_isp.cli analyze-all --fixtures-dir fixtures --format markdown
   ```

4. **Optional — Add as a built-in tab button in `SerDesLens`**:
   - Copy the new bundle folder into `web/src/fixtures/`.
   - Add the new scenario ID to `ScenarioId` in `web/src/types/diagnostics.ts` and register its imports in `web/src/fixtures/index.ts` (`SCENARIO_BUNDLES`, `SCENARIO_LIST`).

### 3. Tune Diagnostic Rules & Thresholds

Both runtimes enforce identical thresholds so CLI checks and browser checks never drift. When adapting thresholds for an OEM spec, update the matching pair:

| Diagnostic Domain | Python Engine (`core/serdes_isp/`) | TypeScript Web (`web/src/analyzers/`) | Typical Thresholds to Tune |
| --- | --- | --- | --- |
| SerDes, CSI-2 & I2C | `serdes_validator.py` | `serdesValidator.ts` | `PROTOCOL_SPECS` max Mbps/efficiency, `link_margin_db` (`< 3.0` CRIT, `< 5.0` WARN), `thermal_warn_c` (`95°C`), `utilization > 90%` |
| Linux Media Trace | `trace_analyzer.py` | `traceAnalyzer.ts` | `dmabuf_free_count` (`0` / `<= 1`), latency spikes (`>= 15 ms` delta or `> 25 ms`), `irq_delay_ms` (`> 3.0 ms`), `sched_latency_ms` (`> 5.0 ms`) |
| ISP IQ Gate | `iq_evaluator.py` | `iqEvaluator.ts` | `highlight_clipping_pct` (`> 2.5%` / `+1.5%`), `shadow_noise_floor_db` (`> -34 dB` / `+2 dB`), `awb_delta_e` (`> 4.0` / `+2.0`), `edge_mtf50` (`-10%..+20%`) |
| Synthesis & Brief | `triage.py` | `escalationBrief.ts` | Root-cause precedence, severity mapping (`P0`/`P1`/`P2`), escalation owner mapping, Markdown sections |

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

To deploy on your own fork or repository:
1. Open **Settings → Pages → Build and deployment**.
2. Set **Source** to **GitHub Actions**.
3. Push to `main` (or manually trigger **CI & Deploy SerDesLens Pages** via `workflow_dispatch`).
4. Access the deployed workstation at `https://<your-username>.github.io/<your-repo>/` (live deployment for this repository: https://shahpratik1.github.io/serdes-isp-lab/).
