# Architecture & Design Principles

`serdes-isp-lab` is a Principal Engineer automotive camera-pipeline workbench combining a zero-dependency **Python 3.11+ deterministic CLI engine** (`core/serdes_isp/`), a single-source **TypeScript Domain & Engine Core** (`shared/`), a compiled **AssemblyScript WASM + Dedicated Web Worker Dual-Vision Engine** (`wasm/` + `web/src/workers/`), an edge-compute **Cloudflare Worker API** (`worker/` plus deployable KV template `workers/serdes-preset-worker/`), and **SerDesLens** (`web/`), a static React workbench deployable directly on GitHub Pages without COOP/COEP headers.

---

## System Architecture

```mermaid
flowchart TB
    subgraph SharedCore["Single-Source Schemas & Analyzers (shared/)"]
        S_D["diagnostics.ts · workbench.ts · platformMapping.ts · presets.ts"]
        S_E["shared/engine/ (SerDes, Trace, IQ, Matrix, Swap, PlainEnglish, ScenarioRunner)"]
    end

    subgraph WasmWorker["Chrome Web Worker + WASM Pipeline (No SharedArrayBuffer)"]
        W_ASM["wasm/ -> serdes_pipeline.wasm (Static Arena, Zero Per-Frame Alloc)"]
        W_WK["web/src/workers/pipeline.worker.ts (3-Slot Contiguous Transferable Pool)"]
        W_C1["Human Vision Canvas (Filmic LTM + Display sRGB Gamma)"]
        W_C2["Machine Vision Canvas (Linear/Log HDR + Sobel + ROI Stability)"]
    end

    subgraph WebApp["SerDesLens Static Workbench (web/ on GitHub Pages & Cloudflare Pages)"]
        U_S["Dual-Vision Studio (Imager -> SerDes -> ISP -> Parallel Outputs)"]
        U_R["Scenario Runner (4 Deterministic Edge Cases + Local/KV Presets)"]
        U_P["OS Alignment (AUTOSAR Adaptive · Android Automotive · QNX Neutrino)"]
        U_T["Edge Triage / Hardware Swapper / Fleet Matrix"]
    end

    subgraph Edge["Cloudflare Worker Edge API (worker/ & workers/serdes-preset-worker/)"]
        CF_E["worker/src/index.ts (SSE /api/analyze/stream, /api/matrix, /api/swap, /api/ai-summary)"]
        CF_KV["PRESET_STORE KV / Isolate Fallback (/api/presets, /api/presets/:id, /api/benchmarks)"]
    end

    subgraph PyCLI["Python CLI Core (core/serdes_isp/)"]
        PY["fixtures/ -> pytest (32 tests) & CLI Escalation Briefs"]
    end

    SharedCore --> Edge & WebApp & W_WK
    W_ASM --> W_WK
    W_WK -- "FRAME_READY [ArrayBuffer] zero-copy" --> W_C1 & W_C2
    U_S <--> W_WK
    U_R <--> W_WK & CF_KV
    U_P <--> U_S
    U_T <--> CF_E
    PyCLI -. "Cross-engine parity" .-> SharedCore
```

---

## Key Engineering Decisions

1. **Zero-Allocation Static Arena WASM + `Transferable` Ping-Pong Pool (No `SharedArrayBuffer`)**:
   - GitHub Pages does not allow custom `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` headers natively. Using a 3-slot contiguous `ArrayBuffer` (`humanRgba + machineRgba + metricsFloat32`) ownership handoff (`postMessage(..., [buffer])`) gives zero-copy main-thread handoffs without requiring `SharedArrayBuffer`.
   - `wasm/` compiles cleanly with AssemblyScript (`--runtime stub -O3`) to `~13 KB` `.wasm`, keeping all Bayer/RGB/histograms/telemetry in pre-allocated `StaticArray` buffers (**zero heap allocation / zero `memory.grow()` per frame**).
   - Main thread resolves `wasm/serdes_pipeline.wasm` cleanly against `import.meta.env.BASE_URL` via `resolveWasmAssetUrl()`, working seamlessly under root deployments (`VITE_BASE_PATH=/` on Cloudflare Pages and `localhost`) and GitHub Pages subpaths (`VITE_BASE_PATH=/serdes-isp-lab/`, with or without trailing slash).
   - Optional Cloudflare Pages [`web/public/_headers`](../web/public/_headers) adds `COOP: same-origin` / `COEP: credentialless` and `application/wasm` caching while Worker responses emit `Cross-Origin-Resource-Policy: cross-origin`.
2. **Parallel Dual-Vision Post-ISP Fork (`Human HMI` vs `Machine Perception`)**:
   - After BLC -> radial LSC -> AWB -> Demosaic -> 3×3 CCM -> Denoise/Sharpen, the WASM pipeline forks explicitly:
     - **Human Branch**: Filmic LTM shoulder compression and display sRGB gamma tuned for human surround-view monitors.
     - **Machine Branch**: Wide dynamic-range log/linear HDR preservation without cosmetic over-smoothing, computing Sobel gradient edge sharpness (`edgeMtf50`), shadow noise floor (`dB`), neutral color Delta-E, and deterministic synthetic ROI bounding-box confidence/stability.
3. **Single-Source Shared Engine (`shared/`), Preset Sharing & Dual Deployment (`deploy-pages.yml` + `deploy-cloudflare.yml`)**:
   - Moving pure TypeScript analyzers from `worker/src/engine/` into `shared/engine/` eliminates duplicate logic between `web/` and `worker/`, fixes catalog default mismatches (`MAX96717_GMSL2`, `ORIN_NVCSI`), and enables offline execution.
   - `EdgePresetRepository` (`shared/presets.ts`) writes individual keys (`preset:<id>`, `bench:<id>`) into Cloudflare KV (`PRESET_STORE`) across both [`worker/`](../worker/) and [`workers/serdes-preset-worker/`](../workers/serdes-preset-worker/wrangler.toml) (including `GET /api/presets/:id` shareable lookup), or uses a bounded isolate map when unconfigured; [`web/src/api/presetStorageClient.ts`](../web/src/api/presetStorageClient.ts) reads `VITE_CF_WORKER_URL` and falls back to `localStorage` + JSON import/export offline.
   - Strict CORS (`shared/http.ts`) permits `http://localhost:*`, `http://127.0.0.1:*`, `https://shahpratik1.github.io`, `https://serdes-isp-lab.pages.dev`, and configured `ALLOWED_ORIGINS`.
4. **Live OS Platform Alignment (`shared/platformMapping.ts`)**:
   - Dynamically couples real-time frame latency, DMA free buffer counts, CRC errors, and lock-loss events to **AUTOSAR Adaptive** (`ara::com`, `ara::exec`, `ara::phm` deadline hooks), **Android Automotive** (AIDL Camera HAL, `AHardwareBuffer`, `SurfaceTexture` vs NDK/NNAPI), and **QNX Neutrino / Hypervisor** (`shm_open` zero-copy pools, APS CPU budgets, ASIL-D FFI isolation boundaries).
