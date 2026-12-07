import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@serdeslens/twin': path.resolve(__dirname, '../twin/src/index.ts'),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
