import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Standalone design playground. It uses the root node_modules, but no code from src/.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), tailwindcss()],
  // Keep the dep cache out of the repo (root lint scans design/) and apart from the app's cache.
  cacheDir: join(tmpdir(), 'crossed-wings-design-vite'),
  server: { port: 5174 },
  build: { outDir: 'dist-design', emptyOutDir: true },
});
