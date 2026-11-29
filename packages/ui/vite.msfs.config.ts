import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import path from 'node:path';

/**
 * Builds a single ES2019 IIFE bundle + CSS file for MSFS 2020/2024 Coherent GT In-Game Panels.
 * Zero WebGL, zero ESM dynamic imports, zero unsupported modern WebKit globals.
 */
export default defineConfig({
  plugins: [preact()],
  build: {
    outDir: 'dist/msfs',
    emptyOutDir: true,
    target: 'es2019',
    cssCodeSplit: false,
    sourcemap: false,
    minify: 'esbuild',
    lib: {
      entry: path.resolve(__dirname, 'src/msfsEntry.tsx'),
      name: 'GarminAxisUI',
      formats: ['iife'],
      fileName: () => 'axis-panel.iife.js',
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'axis-panel.css';
          }
          return '[name][extname]';
        },
      },
    },
  },
});
