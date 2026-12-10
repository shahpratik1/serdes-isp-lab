import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export function resolveViteBasePath(rawBase = process.env.VITE_BASE_PATH): string {
  const trimmed = rawBase?.trim();
  if (!trimmed || trimmed === '/') return '/';
  if (trimmed === './') return './';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig({
  base: resolveViteBasePath(),
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
