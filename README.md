# serdes-isp-lab

**Principal Engineer Camera-Pipeline Workbench (`SerDesLens`) + Automotive SerDes, Embedded Linux V4L2, Dual-Vision ISP & Edge Triage Suite.**

[![Deploy GitHub Pages](https://github.com/shahpratik1/serdes-isp-lab/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/shahpratik1/serdes-isp-lab/actions/workflows/deploy-pages.yml)
[![Deploy Cloudflare Workers](https://github.com/shahpratik1/serdes-isp-lab/actions/workflows/deploy-cloudflare.yml/badge.svg)](https://github.com/shahpratik1/serdes-isp-lab/actions/workflows/deploy-cloudflare.yml)

Live GitHub Pages Workbench (subpath `/serdes-isp-lab/`): **https://shahpratik1.github.io/serdes-isp-lab/**  
Live Cloudflare Pages Workbench (root `/`): **https://serdes-isp-lab.pages.dev/**  
Live Cloudflare Diagnostic Worker API: **https://serdes-isp-api.11shahpratik.workers.dev**  
Live Cloudflare Preset & Benchmark Worker API: **https://serdes-preset-worker.11shahpratik.workers.dev**

---

## End-to-End Capabilities

1. **Dual-Vision Studio (Chrome Web Workers + AssemblyScript WASM)**:
   - Interactive full-chain simulation: **Imager** (Sony IMX728 / Onsemi AR0823AT / OV OX08B40 / IMX623 / AR0233AT, RAW10–16, LOFIC/DOL HDR, exposure, gain, read/shot noise, custom image upload) → **SerDes Link & Fault Injector** (GMSL2/3, FPD-Link III/IV, ASA-ML, BER, burst CRC line tears, packet drops, lock-loss events, VSync jitter, DMA ring depth) → **ISP Pipeline** (BLC, radial LSC, AWB, gradient demosaic, 3×3 CCM, spatial + temporal 3DNR, sharpen, LTM/gamma) → **Parallel Post-ISP Dual-Vision Fork**:
     - **Human Vision Canvas**: Perceptual tone mapping & sRGB gamma for cabin HMI / surround-view display.
     - **Machine Vision Canvas**: Linear/log HDR preservation + Sobel edge gradients + synthetic ADAS ROI confidence & bounding-box stability overlays.
   - Zero-copy `Transferable` ping-pong `ArrayBuffer` transport across Web Workers with **no `SharedArrayBuffer` / COOP-COEP requirement**, keeping GitHub Pages deployment 100% static.
2. **Deterministic Scenario Runner & Cloudflare Edge Preset Storage**:
   - Evaluates quantitative pass/fail assertions across built-in automotive edge cases (`tunnel-exit-hdr-glare`, `night-rain-high-gain`, `serdes-burst-crc-drop`, `camera-sync-jitter`) inside WASM Workers.
   - Syncs custom presets & benchmark runs with Cloudflare KV (`PRESET_STORE`) on `worker/` (or standalone template [`workers/serdes-preset-worker/`](workers/serdes-preset-worker/README.md)) and falls back cleanly to browser `localStorage` + JSON export/import when offline.
3. **Target Platform Alignment (AUTOSAR Adaptive · Android Automotive · QNX Neutrino)**:
   - Interactive stage-by-stage timing budget, zero-copy buffer pool, memory isolation, and fault-reaction hook mapping (`ara::com` / `ara::phm` deadline supervision, AIDL Camera HAL / `AHardwareBuffer`, QNX APS / `shm_open` / ASIL-D SMMU boundaries).
4. **Live Edge Triage, Hardware Swapper, Fleet Matrix & Python CLI Core**:
   - Preserves the 7 canonical [`fixtures/`](fixtures/) fault bundles, SSE progressive analysis (`POST /api/analyze/stream`), Cloudflare Workers AI / BYOK escalation summaries, [`core/serdes_isp/`](core/serdes_isp/cli.py) CLI tools, and [`.agent/skills/serdes-triage/SKILL.md`](.agent/skills/serdes-triage/SKILL.md).

---

## Repository Layout

```text
serdes-isp-lab/
├── wasm/                       # AssemblyScript static-arena WASM kernels & binary ABI tests
├── shared/                     # Shared TS contracts, engine analyzers, scenario runner, OS mapping & presets
├── web/                        # Thin Vite + React + Tailwind workbench UI + Web Worker Transferable host
├── worker/                     # Cloudflare Worker API (`serdes-isp-api`: SSE triage, swap, AI & KV/memory presets)
├── workers/serdes-preset-worker/ # Standalone deployable Cloudflare KV preset & benchmark Worker template
├── core/                       # Zero-dependency Python 3.11+ deterministic CLI engine
├── fixtures/                   # 7 canonical automotive fault bundles (GMSL2/3, FPD-Link III/IV, ASA-ML)
├── tests/                      # Pytest suite verifying Python CLI & SerDes/Linux/IQ rules
├── docs/ARCHITECTURE.md        # Architecture diagrams, Transferable ABI & deterministic boundary
└── .github/workflows/
    ├── deploy-pages.yml          # Python, WASM, Web tests + Subpath GitHub Pages deploy
    └── deploy-cloudflare.yml     # Worker tests/dry-run + wrangler-action Edge deploy
```

---

## Automated Production Deployment (GitHub Pages + Cloudflare)

### 1. Enable GitHub Pages (GitHub Actions Source)
1. Open **Settings → Pages** in your GitHub repository.
2. Under **Build and deployment → Source**, select **GitHub Actions**.
3. Pushes to `main` (or manual runs of **Deploy GitHub Pages**) compile `serdes_pipeline.wasm`, run Python/WASM/Web verification, build `web/dist/` with `VITE_BASE_PATH=/serdes-isp-lab/`, verify zero hardcoded `/assets/` paths, and publish cleanly without requiring `SharedArrayBuffer` or COOP/COEP headers.

### 2. Configure GitHub Repository Secrets & Variables (Cloudflare + Worker Wiring)
Add the following in **Settings → Secrets and variables → Actions**:

| Name | Kind | Purpose |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | **Secret** | Cloudflare API token with **Workers Scripts Edit** (and optional KV/AI permissions) for `.github/workflows/deploy-cloudflare.yml` |
| `CLOUDFLARE_ACCOUNT_ID` | **Secret** | Your 32-character Cloudflare Account ID (found in Cloudflare Dashboard → Workers & Pages) |
| `VITE_CF_WORKER_URL` | **Secret** (or **Variable**) | Deployed Worker URL (e.g. `https://serdes-preset-worker.<subdomain>.workers.dev` or `https://serdes-isp-api.<subdomain>.workers.dev`) baked into the static Web build |
| `PRESET_KV_NAMESPACE_ID` | **Variable** (optional) | Cloudflare KV Namespace ID for persistent `PRESET_STORE`; when unset, `workers/serdes-preset-worker` cleanly uses bounded isolate storage |

> **Graceful Skip & Offline Behavior:** If `CLOUDFLARE_API_TOKEN` or `CLOUDFLARE_ACCOUNT_ID` is not set yet, `deploy-cloudflare.yml` still runs lint, typecheck, and all Worker tests, then skips live deployment without failing CI. If `VITE_CF_WORKER_URL` is unset or unreachable, the frontend automatically operates 100% locally via Web Workers + WASM + browser `localStorage` and bundled presets.

### 3. Cloudflare Pages (Optional Root Deployment)
If deploying the static frontend to **Cloudflare Pages** (root `/` instead of `/serdes-isp-lab/`):
- **Build command:** `cd wasm && npm ci && npm run build && cd ../web && npm ci && VITE_BASE_PATH=/ npm run build`
- **Build output directory:** `web/dist`
- `web/public/_headers` automatically applies `application/wasm` caching and optional `COOP: same-origin` / `COEP: credentialless` headers, paired with `Cross-Origin-Resource-Policy: cross-origin` on our Worker responses.

---

## Local Build, Test & Subpath Preview Commands

### 1. Build & Test WASM Kernels
```bash
cd wasm
npm install
npm run build   # Builds wasm/build/serdes_pipeline.wasm & stages web/public/wasm/serdes_pipeline.wasm
npm test        # Verifies zero-alloc static arena ABI, SerDes faults & Scenario Runner in WASM
```

### 2. Test Root (`/`), Subpath (`/serdes-isp-lab/`), & Coverage in Web Workbench
```bash
cd web
npm install
npm run lint
npm run typecheck
npm run test:coverage

# Root build (local preview & Cloudflare Pages root)
VITE_BASE_PATH=/ npm run build
npm run preview -- --port 4173

# GitHub Pages subpath build + local subpath preview test
VITE_BASE_PATH=/serdes-isp-lab/ npm run build
npm run preview -- --port 4173 --base /serdes-isp-lab/
# Open http://localhost:4173/serdes-isp-lab/ (with or without trailing slash)
```

### 3. Cloudflare Preset & Diagnostic Workers
```bash
# Preset & benchmark Worker (wrangler.toml + optional KV binding)
cd workers/serdes-preset-worker
npm install
npm run lint && npm run typecheck && npm test
npm run dry-run
# Optional KV setup:
# npx wrangler kv namespace create PRESET_STORE
# npx wrangler deploy

# Combined SSE diagnostic + Workers AI + Preset Worker (http://127.0.0.1:8787)
cd ../../worker
npm install
npm run lint && npm run typecheck && npm run test && npm run build
npm run dev
```

### 4. Python Diagnostic Engine & CLI
```bash
python3 -m venv core/.venv
core/.venv/bin/pip install pytest
core/.venv/bin/pip install -e ./core
core/.venv/bin/pytest -v tests/
core/.venv/bin/python -m serdes_isp.cli analyze --bundle fixtures/scenario_1_gmsl_crc_drop --format both
```
