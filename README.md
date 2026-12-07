# SerDesLens

**Automotive Camera SerDes Bring-Up, Embedded Linux Media Pipeline Diagnostics, and ISP Image Quality Regression Suite — one product, one codebase, one simulation source of truth.**

SerDesLens helps automotive vision, BSP, SerDes hardware, and ISP tuning teams isolate failures across the full camera pipeline — from **Image Sensor** -> **Serializer (TX)** -> **Coax/STP Link** -> **Deserializer (RX)** -> **SoC CSI-2 / Linux V4L2** -> **ISP IQ Pipeline** — and automatically attribute ownership for supplier escalations.

## One Product, Three Modules

| Module | Role |
| --- | --- |
| **Twin** (`twin/`) | Generates telemetry for a virtual camera ECU: sensor, SerDes link with CRC, V4L2 queue, ISP, DTC logic. Single typed simulation source. |
| **Lab** (`core/`, `worker/`) | Deterministic analysis, attribution, supplier escalation brief. Python engine and Worker TypeScript engine give identical verdicts. |
| **Studio** (`web/`) | One interface: simulate, inspect, analyse, export. Simulate -> Analyse -> Timing -> Compare -> Docs navigation. |

The standalone CamLab project has been retired into this repository. Its simulation code now lives once under `twin/`; its views are merged into the Studio UI.

## Honesty Rule

Every value produced by the Twin is **simulation output**. It is labelled as such in the UI, the docs, and every exported file. No measurements come from real hardware or from any employer.

## The One End-to-End Flow

1. **Set** a fault or tuning change in the Simulate view (Twin preset + parameter overrides).
2. **Simulate** — the Twin generates frames, link health, ISP metrics, and DTC codes.
3. **Analyse** — deterministic attribution, plain-English diagnosis, supplier escalation brief.
4. **Time** — Perfetto-compatible trace and per-stage latency budget.
5. **Compare** — run all Twin presets side by side (Hardware Swapper / Fleet Matrix).
6. **Export** — bundle JSON, Markdown brief, and Perfetto trace, all marked simulated.

All of this happens in one UI with the same data model at every step. The Simulate view works with no Worker connection (fully offline). Analysis needs either the local Worker or the Python CLI path.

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
├── core/                      # Zero-dependency Python 3.11+ deterministic CLI engine (Lab)
│   ├── pyproject.toml
│   └── serdes_isp/
│       ├── common.py          # Verdict enums, severity ranking, schema & Markdown builder
│       ├── serdes_validator.py# GMSL2/3, FPD-Link III/IV, ASA-ML, CSI-2 & I2C rules
│       ├── trace_analyzer.py  # V4L2, DMA-BUF, IRQ/sched latency & CSI-2 CRC correlation
│       ├── iq_evaluator.py    # HDR highlight clipping, shadow noise, AWB Delta-E, MTF50
│       ├── triage.py          # Cross-domain root cause attribution & owner routing
│       ├── matrix.py          # Fleet coverage matrix & Imager x SerDes swap simulator
│       └── cli.py             # CLI (`analyze`, `analyze-all`, `matrix`)
├── twin/                      # Single typed simulation source (Twin)
│   ├── src/
│   │   ├── types.ts           # Twin types (TwinConfig, TwinResult, TwinPreset, ...)
│   │   ├── simulator.ts       # Deterministic simulation engine
│   │   ├── exporter.ts        # Bundle, Markdown brief, Perfetto trace exports
│   │   └── index.ts           # Public API entry point
│   ├── bin/twin.mjs           # Thin CLI wrapper
│   ├── test/simulator.test.ts # Vitest suite (15 checks)
│   ├── sweep.mjs              # PASS/WARN/FAIL sweep script
│   ├── package.json
│   ├── tsconfig.json
│   └── vitest.config.ts
├── fixtures/                  # 7 canonical automotive scenario bundles (static JSON)
│   ├── scenario_1_gmsl_crc_drop/
│   ├── scenario_2_v4l2_dma_starvation/
│   ├── scenario_3_hdr_awb_regression/
│   ├── scenario_4_fpdlink_vc_bringup/
│   ├── scenario_5_fpdlink4_margin_warn/
│   ├── scenario_6_orin_multicam_healthy/
│   └── scenario_7_orin_multicam_stress/
├── fixtures_twin/             # 6 Twin-generated scenarios + manifest.json
├── shared/
│   └── diagnostics.ts         # Only schema between Twin, Python engine, Worker, and UI
├── worker/                    # Cloudflare Worker edge API (Lab)
│   ├── src/
│   │   ├── data/fixtures.ts   # 7 scenario bundles
│   │   ├── engine/            # TypeScript diagnostic engine (parity with Python)
│   │   ├── services/aiSummary.ts # Optional Workers AI / BYOK, deterministic fallback
│   │   └── index.ts           # HTTP + SSE router
│   └── test/worker.test.ts    # Vitest suite (6 checks)
├── web/                       # SerDesLens Studio UI (GitHub Pages)
│   ├── src/
│   │   ├── App.tsx            # Studio navigation (Simulate, Analyse, Timing, Compare, Docs)
│   │   ├── api/twinClient.ts  # Twin simulation client
│   │   ├── api/workerClient.ts# Worker REST + SSE client
│   │   └── components/        # SimulateView, AnalyseView, TimingView, CompareView, DocsView, ...
│   └── vite.config.ts         # Vite build with @serdeslens/twin alias
├── tests/
│   └── test_engine.py         # Pytest suite (32 checks)
├── docs/
│   ├── ARCHITECTURE.md        # System architecture & design principles
│   ├── CAMERA_TWIN.md         # Camera Twin documentation
│   └── PASS_ENVELOPE.md       # PASS/WARN/FAIL envelope table from sweep script
├── .github/workflows/
│   └── ci-and-pages.yml       # Python tests + Worker tests + web build + Pages deploy
└── .agent/skills/serdes-triage/
    └── SKILL.md               # Deterministic-first automotive camera triage skill
```

## Quick Start: Local Development

### 1. Python engine and tests

```bash
pip install -e ./core pytest
pytest -v tests/
```

### 2. Twin

```bash
cd twin && npm test
node bin/twin.mjs generate-all --out ../fixtures_twin
```

### 3. Worker (Node 22.18 or newer)

```bash
cd worker && npm ci && npm run typecheck && npm test
npm run dev            # local Worker on port 8787
```

### 4. Web (Studio UI)

```bash
cd web && npm ci && npm run dev
```

Point the UI at the local Worker URL (`http://127.0.0.1:8787`), or run fully offline in Simulate mode. Analysis needs either the local Worker or a Python CLI path. A clear message appears when no engine is connected.

## Architecture Rules

1. **One simulation source.** Sensor, ISP, metrics, SerDes, and diagnostics code exist once under `twin/` (typed TypeScript). The web app and Node CLI import it. Nothing else holds a copy.
2. **One contract.** `shared/diagnostics.ts` is the only schema between Twin, Python engine, Worker, and UI. Extended with optional `simulated: true` and Twin metadata. Backwards compatible with the 7 existing fixtures.
3. **Deterministic first.** Engines are rule-based and reproducible. AI summaries stay optional.
4. **Parity.** The Python engine and the Worker TypeScript engine give the same verdict on every fixture, including Twin fixtures. Compare verdicts and rule ids, not bytes.
5. **Local first.** Everything runs on a laptop without cloud accounts. Cloud deployment happens only after explicit user approval.

## Test Results

| Suite | Command | Result |
| --- | --- | --- |
| Python engine | `pytest -v tests/` | 32 passed |
| Twin | `cd twin && npm test` | 15 passed |
| Worker | `cd worker && npm test` | 6 passed |
| Web build | `cd web && npm run build` | Passes |
| Web typecheck | `cd web && npx tsc --noEmit` | Passes |

## Canonical Failure & Benchmark Scenarios (`fixtures/`)

| Scenario ID | Expected Verdict | Primary Issue |
| --- | --- | --- |
| `scenario_1_gmsl_crc_drop` | `FAIL` | 105C coax margin drop -> CSI-2 CRC bursts & frame drops |
| `scenario_2_v4l2_dma_starvation` | `FAIL` | Scheduler/IRQ contention -> 18ms latency spikes & DMA starvation |
| `scenario_3_hdr_awb_regression` | `FAIL` | HDR highlight clipping blowout, shadow noise & AWB drift |
| `scenario_4_fpdlink_vc_bringup` | `FAIL` | CSI-2 VC collision, metadata byte offset & I2C reset timing error |
| `scenario_5_fpdlink4_margin_warn` | `WARN` | Marginal 4.2 dB coax eye at 96.5C & elevated highlight warning |
| `scenario_6_orin_multicam_healthy` | `PASS` | Clean multi-SerDes baseline with 0 drops |
| `scenario_7_orin_multicam_stress` | `FAIL` | Simultaneous GMSL2 CRC drops, FPD-Link IV I2C fault & DMA starvation |

## Twin Presets

| Preset | Expected Status | Fault |
| --- | --- | --- |
| `healthy_d65` | `PASS` | none |
| `fault_crc_drop` | `FAIL` | crc_drop |
| `fault_dma_starvation` | `FAIL` | dma_starvation |
| `fault_awb_regression` | `FAIL` | awb_regression |
| `fault_link_margin` | `FAIL` | link_margin |
| `fault_vc_collision` | `FAIL` | vc_collision |

## PASS Envelope

See [`docs/PASS_ENVELOPE.md`](docs/PASS_ENVELOPE.md) for the full PASS/WARN/FAIL envelope table produced by `twin/sweep.mjs` (2160 sweep points across illuminant, brightness, gain, ISP tuning, and temperature).

## Deployment

- **GitHub Pages** deploys `web/dist` through the existing workflow. Check the Vite `base` setting, the Worker URL variable `VITE_WORKER_API_URL`, and CORS origins for the Pages URL.
- **Cloudflare Worker** deploys through the existing workflow when `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets are set.
- Do not push to main, open pull requests, or deploy without explicit approval. Work on a branch.

## Docs for Everyone

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — system architecture diagram and design principles.
- [`docs/CAMERA_TWIN.md`](docs/CAMERA_TWIN.md) — Camera Twin documentation.
- [`docs/PASS_ENVELOPE.md`](docs/PASS_ENVELOPE.md) — PASS/WARN/FAIL envelope table.
- Supplier onboarding checklist, code-review guidelines, and interview map are under `docs/`, linked from this README.
