import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';
import {
  COMPATIBILITY_DATE,
  COMPATIBILITY_FLAGS,
  DEFAULT_ALLOWED_ORIGINS,
  OBS_LOGS_SAMPLE_RATE,
  OBS_TRACES_SAMPLE_RATE,
  WORKER_NAME,
} from './src/sharedConfig.ts';

export default defineConfig({
  plugins: [
    cloudflare({
      remoteBindings: false,
      config: {
        name: WORKER_NAME,
        main: './src/index.ts',
        compatibility_date: COMPATIBILITY_DATE,
        compatibility_flags: COMPATIBILITY_FLAGS,
        ai: {
          binding: 'AI',
        },
        vars: {
          ALLOWED_ORIGINS: DEFAULT_ALLOWED_ORIGINS,
        },
        observability: {
          enabled: true,
          logs: {
            enabled: true,
            head_sampling_rate: OBS_LOGS_SAMPLE_RATE,
          },
          traces: {
            enabled: true,
            head_sampling_rate: OBS_TRACES_SAMPLE_RATE,
          },
        },
      },
    }),
  ],
});
