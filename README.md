# serdes-isp-lab

**Automotive Camera SerDes Bring-Up, Embedded Linux Media Pipeline Diagnostics, and ISP Image Quality Regression Suite — powered by a Python CLI Core, a Cloudflare Worker Edge API, and the `SerDesLens` Web App.**

[![CI & Deploy SerDesLens](https://github.com/shahpratik1/serdes-isp-lab/actions/workflows/ci-and-pages.yml/badge.svg)](https://github.com/shahpratik1/serdes-isp-lab/actions/workflows/ci-and-pages.yml)

`serdes-isp-lab` helps automotive vision, BSP, SerDes hardware, and ISP tuning teams isolate failures across the full camera pipeline — from **Image Sensor** -> **Serializer (TX)** -> **Coax/STP Link** -> **Deserializer (RX)** -> **SoC CSI-2 / Linux V4L2** -> **ISP IQ Pipeline** — and automatically attribute ownership for supplier escalations.

---

## Live Architecture: Cloudflare Worker + Lightweight GitHub Pages UI

- **Edge Compute & Fixtures on Cloudflare Workers (`worker/`)**: Deployed live at **`https://serdes-isp-api.11shahpratik.workers.dev`**. Serves all 7 canonical telemetry bundles, executes deterministic SerDes/Linux/ISP checks at the edge, streams live SSE stages (`POST /api/analyze/stream`), runs `Imager × SerDes` swaps (`POST /api/swap`), computes the fleet matrix (`GET /api/matrix`), and optionally generates executive triage summaries via **Cloudflare Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`).
- **Thin Guided UI on GitHub Pages (`web/`)**: Live at **`https://shahpratik1.github.io/serdes-isp-lab/`** and pre-connected to the Cloudflare Worker edge backend. Opens directly to **Live Check**, a symptom-first interface with popping Server-Sent Events (SSE) scorecards, plain-English **Where It Failed** attribution, an interactive 6-stage hardware diagram, **Hardware Swapper**, and **Fleet Matrix** — while keeping raw CSR registers, V4L2 timelines, ISP curves, and JSON editors tucked neatly inside a collapsible **Engineering Deep Dive** section.
- **Offline Python CLI & Pytest Core (`core/serdes_isp/`)**: Zero-dependency Python 3.11+ engine producing identical deterministic JSON reports and 5-section Markdown Supplier Escalation Briefs for CI/HIL gating.

---

## Covered Automotive Camera Stack

- **SerDes Physical Links & Topology**: **GMSL2** (6 Gbps), **GMSL3** (12 Gbps), **FPD-Link III** (4.16 Gbps), **FPD-Link IV** (13.5 Gbps), and **ASA-ML** (up to 16 Gbps), including single-camera and **5-camera multi-SerDes Jetson Orin CSI-2 suites** (`links[]`).
- **MIPI CSI-2 & I2C Bring-Up**: TX/RX lane count and lane-rate parity, aggregate bandwidth utilization vs. sensor pixel rate, Virtual Channel (`vc_id`) collisions and routing, embedded metadata line/byte offsets, `reset_to_i2c_ms` boot timing, I2C bus frequency limits, post-reset sleep checks, power-rail sequence validation, and register diffs.
- **Embedded Linux Media Pipeline**: V4L2 (`vb2-dma-contig`) DMA-BUF ring starvation, frame drop detection (`frame_id` gaps and drop flags), VSync P95/max jitter, Perfetto/FTrace IRQ and scheduler wake latency spikes, and CSI-2 PCAP CRC/ECC correlation.
- **ISP Image Quality (IQ) Gates**: Baseline vs. candidate comparison for HDR highlight clipping %, shadow noise floor dB, Macbeth ColorChecker AWB Delta-E, edge MTF50 sharpness delta %, tonal/histogram curves, and parameter diffs.

---

## Camera Twin (simulation)

`twin/` adds a deterministic virtual camera ECU: sensor model, SerDes link with CRC, V4L2 queue behaviour, reference ISP and DTC debounce. It exports runs as the same three JSON documents as `fixtures/`, so the Python engine, the Worker and the UI analyse simulated faults exactly like captured ones. The web app has a **Camera Twin** tab that injects faults, shows image quality and DTCs, and sends the run to **Live Check**. Six generated scenarios live in `fixtures_twin/` and are verified by pytest, vitest and CI. All values are simulated. See [docs/CAMERA_TWIN.md](docs/CAMERA_TWIN.md).

```bash
node twin/bin/twin.mjs generate-all --out fixtures_twin
cd twin && npm test
```

---

## Repository Layout

```text
serdes-isp-lab/
├── core/                      # Zero-dependency Python 3.11+ deterministic CLI engine
│   ├── pyproject.toml
│   └── serdes_isp/
│       ├── common.py          # Verdict enums, severity ranking, schema & Markdown builder
│       ├── serdes_validator.py# GMSL2/3, FPD-Link III/IV, ASA-ML, CSI-2 & I2C rules
│       ├── trace_analyzer.py  # V4L2, DMA-BUF, IRQ/sched latency & CSI-2 CRC correlation
│       ├── iq_evaluator.py    # HDR highlight clipping, shadow noise, AWB Delta-E, MTF50
│       ├── triage.py          # Cross-domain root cause attribution & owner routing
│       ├── matrix.py          # Fleet coverage matrix & Imager x SerDes swap simulator
│       └── cli.py             # CLI (`analyze`, `analyze-all`, `matrix`)
├── fixtures/                  # Single canonical source of 7 automotive scenario bundles
│   ├── scenario_1_gmsl_crc_drop/
│   ├── scenario_2_v4l2_dma_starvation/
│   ├── scenario_3_hdr_awb_regression/
│   ├── scenario_4_fpdlink_vc_bringup/
│   ├── scenario_5_fpdlink4_margin_warn/
│   ├── scenario_6_orin_multicam_healthy/
│   └── scenario_7_orin_multicam_stress/
├── fixtures_twin/             # 6 generated Camera Twin bundles + manifest of expected verdicts
├── twin/                      # Camera Twin: sensor, SerDes CRC link, ISP, DTC simulator and bundle exporter
├── docs/CAMERA_TWIN.md        # How simulation maps to engine telemetry
├── shared/
│   └── diagnostics.ts         # Shared TypeScript domain & REST/SSE API contract
├── worker/                    # Cloudflare Worker edge backend (`cf` + @cloudflare/vite-plugin)
│   ├── cloudflare.config.ts   # Typed Worker config (`bindings.ai`, observability logs/traces)
│   ├── vite.config.ts         # `@cloudflare/vite-plugin` build & local workerd dev server
│   ├── vitest.config.ts       # `@cloudflare/vitest-plugin` runtime integration config
│   ├── src/
│   │   ├── data/fixtures.ts   # Imports canonical bundles directly from `../../fixtures/`
│   │   ├── engine/            # Edge TypeScript diagnostic engine + `plainEnglish.ts`
│   │   ├── services/aiSummary.ts # Optional Workers AI / BYOK with deterministic fallback
│   │   └── index.ts           # HTTP + SSE router (`/api/health`, `/api/analyze/stream`, etc.)
│   └── test/worker.test.ts    # Vitest tests running inside real `workerd`
├── web/                       # Lightweight SerDesLens React UI (GitHub Pages: `base: './'`)
│   ├── src/api/workerClient.ts# Typed REST + SSE client with configurable Worker URL
│   └── src/components/        # LiveCheckView, HardwareSwapperView, FleetMatrixView, Deep Dive
├── tests/
│   ├── test_engine.py         # Pytest suite covering Python engine, swap & matrix parity
│   └── test_twin_fixtures.py  # Python engine verdicts on Camera Twin bundles
├── .agent/skills/serdes-triage/
│   └── SKILL.md               # Deterministic-first automotive camera triage skill
├── docs/
│   └── ARCHITECTURE.md        # Edge Worker + thin UI + deterministic-first architecture
└── .github/workflows/
    └── ci-and-pages.yml       # Python tests + Worker tests + GitHub Pages + Cloudflare deploy
```

---

## Quick Start: Local Development

### 1. Run the Cloudflare Worker Locally (`http://127.0.0.1:8787`)

Requires Node.js 22+:

```bash
cd worker
npm install
npm run typecheck
npm run test          # Runs integration tests inside local workerd runtime
npm run dev           # Starts Cloudflare Worker API on http://127.0.0.1:8787
```

### 2. Run the Thin Guided `SerDesLens` Web App (`http://localhost:5173`)

In a second terminal:

```bash
cd web
npm install
npm run dev
```

When opened on `localhost`, `SerDesLens` automatically connects to `http://127.0.0.1:8787`. You can also switch between the **Hybrid Daylight** theme (default) and **Dark** theme in the top bar, or click the **Cloudflare Edge** status pill anytime to point the UI at any local or `*.workers.dev` endpoint (also configurable via `?api=https://...`).

### 3. Run the Python CLI & `pytest` Suite

```bash
python3 -m venv core/.venv
core/.venv/bin/pip install pytest
core/.venv/bin/pip install -e ./core
core/.venv/bin/pytest -v tests/

# Single bundle JSON + Supplier Escalation Brief
core/.venv/bin/python -m serdes_isp.cli analyze \
  --bundle fixtures/scenario_1_gmsl_crc_drop \
  --format both \
  --output-dir out/

# Evaluate all 7 scenarios and Imager x SerDes hardware matrix
core/.venv/bin/python -m serdes_isp.cli analyze-all --fixtures-dir fixtures --format both --output-dir out/
core/.venv/bin/python -m serdes_isp.cli matrix --bundle fixtures/scenario_1_gmsl_crc_drop --format json
```

---

## Deploying to Cloudflare Workers & GitHub Pages

### Option A: Deploy the Worker from your machine with `cf` / `wrangler`

```bash
# Authenticate Cloudflare CLI (opens browser login)
npx cf auth login

# Build & deploy serdes-isp-api to <your-subdomain>.workers.dev
cd worker
npm run build
npm run deploy
```

Once deployed, you get an edge URL such as `https://serdes-isp-api.<your-subdomain>.workers.dev`:
1. Paste it into the **Connect Cloudflare Worker** prompt on GitHub Pages (saved in `localStorage`), **or**
2. Add it as a GitHub Repository Variable `VITE_WORKER_API_URL` (`Settings -> Secrets and variables -> Actions -> Variables`) so every GitHub Pages deploy automatically pre-connects to your Worker.

### Option B: Automatic CI/CD Deployment via GitHub Actions

[`.github/workflows/ci-and-pages.yml`](.github/workflows/ci-and-pages.yml) runs on every push to `main`:
1. **`test-and-build`**: Runs `pytest -v tests/`, CLI smoke checks, `worker/` `typecheck` + `vitest` (`workerd`) + `vite build`, and builds `web/dist` (`base: './'`).
2. **`deploy-pages`**: Publishes `web/dist` to GitHub Pages.
3. **`deploy-worker`**: Automatically deploys `worker/dist/serdes_isp_api` when repository secret `CLOUDFLARE_API_TOKEN` (and optional `CLOUDFLARE_ACCOUNT_ID`) is configured under `Settings -> Secrets and variables -> Actions -> Secrets`.

---

## Canonical Failure & Benchmark Scenarios (`fixtures/`)

| Scenario ID | Hardware Stack | Expected Verdict | Primary Issue |
| --- | --- | --- | --- |
| `scenario_1_gmsl_crc_drop` | Sony IMX728 + MAX96717 GMSL2 + MAX96724 -> Jetson Orin | `FAIL` | 105C coax margin drop -> CSI-2 CRC bursts & frame drops |
| `scenario_2_v4l2_dma_starvation` | Onsemi AR0823AT + TI DS90UB953 FPD-Link III + DS90UB960 -> V4L2 | `FAIL` | Scheduler/IRQ contention -> 18ms latency spikes & DMA starvation |
| `scenario_3_hdr_awb_regression` | OV OX08B40 + ASA-ML 8G -> ISP `v2.4-rc3` | `FAIL` | HDR highlight clipping blowout, shadow noise & AWB drift |
| `scenario_4_fpdlink_vc_bringup` | Dual Onsemi AR0823AT + DS90UB953 + DS90UB960 | `FAIL` | CSI-2 VC collision, metadata byte offset & I2C reset timing error |
| `scenario_5_fpdlink4_margin_warn` | Onsemi AR0823AT + TI DS90UB971 FPD-Link IV + DS90UB9702 | `WARN` | Marginal 4.2 dB coax eye at 96.5C & elevated highlight warning |
| `scenario_6_orin_multicam_healthy` | 5-Cam Jetson Orin AGX Suite (GMSL2/3 + FPD-Link III/IV) | `PASS` | Clean multi-SerDes baseline with 0 drops |
| `scenario_7_orin_multicam_stress` | 5-Cam Jetson Orin AGX Suite under simultaneous faults | `FAIL` | Simultaneous GMSL2 CRC drops, FPD-Link IV I2C fault & DMA starvation |

---

## Customizing for a New Supplier or Camera Chain

1. **Instant Interactive Test (Zero Code)**: Click **Upload / Edit Capture** in `SerDesLens` or open `Hardware Swapper` to change imagers, SerDes chips, SoC receivers, or raw telemetry JSON directly against the Worker API.
2. **Add a Canonical Scenario**: Add a folder under `fixtures/<scenario_id>/` (`serdes_config.json`, `linux_trace.json`, `isp_params.json`, `telemetry_chart.svg`) and register it once in `worker/src/data/fixtures.ts` (`web/` imports nothing static from `fixtures/`).
3. **Add Catalog Hardware**: Update `IMAGERS`, `SERIALIZERS`, `DESERIALIZERS`, `SERDES_PAIRS`, `SOC_RECEIVERS`, and `ISP_PROFILES` in `worker/src/engine/componentMatrix.ts` (and mirror in `core/serdes_isp/matrix.py` for CLI parity).

---

## Agent Triage Skill

See [`.agent/skills/serdes-triage/SKILL.md`](.agent/skills/serdes-triage/SKILL.md) for the deterministic-first diagnostic protocol across SerDes/CSI-2/I2C bring-up, Linux V4L2/DMA-BUF/Perfetto/FTrace profiling, ISP IQ gates, and structured Supplier Escalation Briefs.
