# Architecture & Design Principles

`serdes-isp-lab` combines a zero-dependency **Python 3.11+ deterministic diagnostic engine** (`core/serdes_isp/`), an edge-compute **Cloudflare Worker API** (`worker/`), and **SerDesLens**, a lightweight guided web UI (`web/`) deployable on GitHub Pages. Both the Python engine and the Cloudflare Worker enforce identical deterministic rules across physical SerDes links, Linux media pipelines, and ISP image quality gates.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Canonical["Single-Source Telemetry & Shared Contract"]
        F1["fixtures/ (7 canonical scenario bundles)"]
        SH["shared/diagnostics.ts (Worker & UI TypeScript contract)"]
    end

    subgraph PythonCore["Python CLI Engine (core/serdes_isp/)"]
        PY_S["serdes_validator.py + trace_analyzer.py + iq_evaluator.py"]
        PY_M["matrix.py + triage.py + cli.py (pytest + CI JSON/Markdown)"]
    end

    subgraph EdgeWorker["Cloudflare Worker API (worker/src/)"]
        W_FX["data/fixtures.ts (Bundles 7 scenarios once at edge)"]
        W_ENG["engine/ (SerDes, Trace, IQ, Matrix, Swap, PlainEnglish)"]
        W_SSE["POST /api/analyze/stream (Live SSE stages: init -> serdes -> trace -> iq -> complete)"]
        W_API["REST Endpoints (/api/health, /api/catalog, /api/scenarios, /api/matrix, /api/swap)"]
        W_AI["POST /api/ai-summary (Optional Workers AI Llama 3.3 / BYOK / deterministic fallback)"]
    end

    subgraph ThinUI["Thin Guided Web UI (web/ on GitHub Pages)"]
        UI1["Live Check View (Symptom Picker + Popping SSE Cards + 6-Stage Diagram)"]
        UI2["Hardware Swapper View (What-If Imager x SerDes Matrix)"]
        UI3["Fleet Matrix View (All 7 Benches x 6 Stages)"]
        UI4["Engineering Deep Dive (Collapsible Registers, V4L2 Scope, ISP Curves & JSON)"]
    end

    F1 --> PY_S --> PY_M
    F1 --> W_FX --> W_ENG
    SH --> W_ENG & ThinUI
    W_ENG --> W_SSE & W_API & W_AI
    W_SSE & W_API & W_AI -->|"CORS + SSE / JSON"| UI1 & UI2 & UI3
    UI1 -->|"Expand on demand"| UI4
```

---

## Why Edge Compute (Cloudflare Workers) + Thin Frontend (`web/`)

Previously, `web/` bundled duplicate copies of all 7 telemetry JSONs (`352K`) and client-side TypeScript analyzers (`120K`), resulting in a `497K` JS bundle and a developer-heavy default landing experience.

Splitting the compute and datasets onto a Cloudflare Worker improves both architecture and user experience:

1. **Zero Duplicate Fixtures & ~50% Smaller Browser Bundle**:
   - Canonical bundles stay strictly in `fixtures/` and are bundled once into `worker/` (`69.42 kB` gzipped).
   - GitHub Pages serves only the lightweight React shell (`72.79 kB` gzipped JS) and fetches lightweight scenario metadata (`/api/scenarios`, ~2 KB) on initial load.
2. **Real-Time Progressive Streaming (`POST /api/analyze/stream`)**:
   - The Cloudflare Worker streams Server-Sent Events (`init`, `serdes`, `trace`, `iq`, `complete`) so users watch diagnostic tiles pop in live as each domain check completes.
3. **Plain-English First, Progressive Disclosure for Engineers**:
   - `worker/src/engine/plainEnglish.ts` converts triggered rule findings into clear **Headline**, **Where It Failed**, **What Happened**, **Why It Matters**, and **Next Steps** blocks paired with an interactive 6-stage camera pipeline bar.
   - Deep CSR register tables, Linux V4L2/DMA trace SVGs, ISP tonal/Macbeth diffs, and raw JSON editing remain tucked inside the collapsible **Engineering Deep Dive** drawer.

---

## Deterministic-First vs. AI-Assisted Triage Boundary

Automotive camera bring-up and regression gating demand **reproducibility and zero hallucinated measurements**:

1. **Deterministic Rule Engine (Mandatory Source of Truth)**:
   - Every scenario or custom JSON upload is evaluated deterministically first (`serdesValidator.ts`, `traceAnalyzer.ts`, `iqEvaluator.ts`, `componentMatrix.ts`).
   - All verdicts (`PASS`, `WARN`, `FAIL`), severities (`NONE`, `P2`, `P1`, `P0`), bandwidth utilization %, link margin dB, dropped frame counts, latencies, and IQ deltas are computed algebraically from observed telemetry.
2. **Optional Cloudflare Workers AI & BYOK Synthesis (`worker/src/services/aiSummary.ts`)**:
   - Only invoked when explicitly requested via `POST /api/ai-summary` (never required for diagnostics or CI).
   - Uses `env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', ..., { rejectIfBusy: true })` or an explicit user-supplied BYOK endpoint, grounded strictly on the already-verified JSON report.
   - Falls back automatically to `deterministic-fallback` in local dev, offline networks, or capacity errors.

---

## Worker API Endpoints

| Method & Route | Purpose |
| --- | --- |
| `GET /api/health` | Returns `ok`, `service`, `version`, `edgeColo`, `aiBindingConfigured`, `scenarioCount` |
| `GET /api/catalog` | Cacheable (`max-age=300`) hardware catalog (`IMAGERS`, `SERDES_PAIRS`, `SOC_RECEIVERS`, `ISP_PROFILES`) |
| `GET /api/scenarios` | Lightweight scenario list with plain-English symptom summaries |
| `GET /api/scenarios/:id` | Full `serdes_config.json`, `linux_trace.json`, `isp_params.json`, and `telemetry_chart.svg` |
| `POST /api/analyze` | Single-shot diagnostic verdict + component attribution + plain-English diagnosis + optional variant matrix |
| `POST /api/analyze/stream` | `text/event-stream` SSE pipeline emitting progressive `init`, `serdes`, `trace`, `iq`, and `complete` events |
| `GET /api/matrix` | Runs all 7 scenarios and returns fleet health + 6-stage component attribution |
| `POST /api/swap` | Simulates swapping imager, SerDes pair, SoC receiver, or ISP profile on any scenario |
| `POST /api/ai-summary` | Optional Cloudflare Workers AI / BYOK executive summary with deterministic fallback |
