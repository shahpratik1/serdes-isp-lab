# `serdes-preset-worker` Edge Backend

Standalone Cloudflare Worker (`wrangler.toml`) providing KV-backed storage (`PRESET_STORE` with automatic bounded in-isolate fallback before KV is bound) for **SerDesLens** Imager / SerDes / ISP presets, shareable preset lookups, and scenario benchmark summaries, sharing strict validation and CORS rules with [shared/presets.ts](../../shared/presets.ts) and [shared/http.ts](../../shared/http.ts).

> Note: The main diagnostic Worker in [worker/](../../worker/) (`serdes-isp-api`) also serves `/api/presets` and `/api/benchmarks` alongside live SSE triage, component swaps, and Workers AI.

## Endpoints
- `GET /` & `GET /api/health` — Service status & active `presetStorageMode` (`kv` or `ephemeral-isolate`)
- `GET /api/presets` — List saved presets (bounded `128 KiB` schema enforcement)
- `GET /api/presets/:id` — Fetch a shared preset by ID
- `POST /api/presets` — Validate & save a preset (`128 KiB` payload limit)
- `DELETE /api/presets/:id` — Delete a saved preset
- `GET /api/benchmarks` / `POST /api/benchmarks` — List & persist quantitative scenario benchmark summaries

## Setup, Verify & Deploy

```bash
cd workers/serdes-preset-worker
npm install
npm run lint
npm run typecheck
npm test

# Optional: enable persistent Cloudflare KV
npx wrangler kv namespace create PRESET_STORE
# Uncomment [[kv_namespaces]] in wrangler.toml and set the returned namespace ID

npm run dry-run
npm run deploy
```

Set the deployed URL in GitHub repository secret `VITE_CF_WORKER_URL` (for `.github/workflows/deploy-pages.yml`) or enter it directly in the **SerDesLens** Cloudflare Worker settings modal (`?api=https://serdes-preset-worker.<your-subdomain>.workers.dev`). When unset or unreachable, SerDesLens falls back cleanly to browser `localStorage` and bundled presets.
