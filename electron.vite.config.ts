import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const alias = { '@': resolve(import.meta.dirname, 'src') };
const src = (p: string): string => resolve(import.meta.dirname, 'src', p);

export default defineConfig({
  main: {
    resolve: { alias },
    define: { __PROJECT_DIR__: JSON.stringify(import.meta.dirname) },
    build: {
      externalizeDeps: { include: ['better-sqlite3'], exclude: ['music-metadata'] },
      rollupOptions: { input: { index: src('main/index.ts') } },
    },
  },
  preload: {
    resolve: { alias },
    build: {
      rollupOptions: {
        input: { index: src('preload/index.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: src('ui'),
    resolve: { alias },
    plugins: [react()],
    worker: { format: 'es' },
    build: {
      target: 'chrome140',
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 4000,
      rollupOptions: { input: { index: src('ui/index.html'), lab: src('ui/lab.html') } },
    },
  },
});
