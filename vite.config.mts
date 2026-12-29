import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const dirname = import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname);

export default defineConfig({
  plugins: [tailwindcss(), react()],
  root: 'src/renderer',
  base: './',
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    // Licenses of the dependencies bundled in the renderer, shipped with the installers.
    license: { fileName: 'THIRD-PARTY-LICENSES.md' },
  },
  resolve: {
    alias: {
      '@shared': path.resolve(dirname, 'src/shared'),
      '@': path.resolve(dirname, 'src/renderer'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
