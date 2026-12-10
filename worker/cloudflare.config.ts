import { bindings, defineConfig, defineWorker } from 'cf/config';
import type { InferEnv, UnwrapConfig } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };
import {
  COMPATIBILITY_DATE,
  COMPATIBILITY_FLAGS,
  DEFAULT_ALLOWED_ORIGINS,
  OBS_LOGS_SAMPLE_RATE,
  OBS_TRACES_SAMPLE_RATE,
  WORKER_NAME,
} from './src/sharedConfig.ts';

export const worker = defineWorker({
  name: WORKER_NAME,
  compatibilityDate: COMPATIBILITY_DATE,
  compatibilityFlags: COMPATIBILITY_FLAGS,
  entrypoint,
  workersDev: true,
  observability: {
    enabled: true,
    issues: { enabled: true },
    logs: {
      enabled: true,
      headSamplingRate: OBS_LOGS_SAMPLE_RATE,
      invocationLogs: true,
      persist: true,
    },
    traces: {
      enabled: true,
      headSamplingRate: OBS_TRACES_SAMPLE_RATE,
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
