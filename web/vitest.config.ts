import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/api/localDiagnostics.ts',
        'src/api/presetStorageClient.ts',
        'src/workers/pipelineClient.ts',
        '../shared/workbench.ts',
        '../shared/platformMapping.ts',
        '../shared/presets.ts',
        '../shared/engine/scenarioRunner.ts',
      ],
    },
  },
});
