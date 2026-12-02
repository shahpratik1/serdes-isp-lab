import { bindings, defineConfig, defineWorker } from 'cf/config';
import type { InferEnv, UnwrapConfig } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

const DEFAULT_ALLOWED_ORIGINS =
  'https://shahpratik1.github.io,http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173';

export const worker = defineWorker({
  name: 'serdes-isp-api',
  compatibilityDate: '2026-11-30',
  compatibilityFlags: ['nodejs_compat'],
  entrypoint,
  workersDev: true,
  observability: {
    enabled: true,
    issues: { enabled: true },
    logs: {
      enabled: true,
      headSamplingRate: 1,
      invocationLogs: true,
      persist: true,
    },
    traces: {
      enabled: true,
      headSamplingRate: 0.1,
      persist: true,
    },
  },
  env: {
    AI: bindings.ai({ dev: { remote: false } }),
    ALLOWED_ORIGINS: bindings.text(DEFAULT_ALLOWED_ORIGINS),
  },
});

export type Env = InferEnv<UnwrapConfig<typeof worker>>;

export default defineConfig({
  worker,
});
