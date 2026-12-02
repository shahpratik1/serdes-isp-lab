import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    cloudflare({
      remoteBindings: false,
      config: {
        name: 'serdes-isp-api',
        main: './src/index.ts',
        compatibility_date: '2026-11-30',
        compatibility_flags: ['nodejs_compat'],
        ai: {
          binding: 'AI',
        },
        vars: {
          ALLOWED_ORIGINS:
            'https://shahpratik1.github.io,http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173',
        },
        observability: {
          enabled: true,
          logs: {
            enabled: true,
            head_sampling_rate: 1,
          },
          traces: {
            enabled: true,
            head_sampling_rate: 0.1,
          },
        },
      },
    }),
  ],
});
