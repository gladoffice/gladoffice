// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const src = fileURLToPath(new URL('./src', import.meta.url));
const svelteRoot = dirname(createRequire(import.meta.url).resolve('svelte/package.json'));

export default defineConfig({
  plugins: [svelte()],
  resolve: {
    alias: [
      { find: /^svelte$/, replacement: join(svelteRoot, 'src/index-client.js') },
      {
        find: /^svelte\/reactivity$/,
        replacement: join(svelteRoot, 'src/reactivity/index-client.js'),
      },
      { find: '@', replacement: src },
    ],
  },
  test: {
    // the PDFium WASM comes in as `?url` (src/web/index.ts). The Svelte plugin lists the
    // dependencies of the Svelte packages here (@gladoffice/picture-editor uses PDFium too) as
    // external, and Node cannot import an external .wasm, so Vite has to load it
    server: { deps: { inline: [/@embedpdf\/pdfium\/.*\.wasm/] } },
    projects: [
      {
        extends: true,
        test: {
          name: 'engine',
          environment: 'node',
          include: ['tests/engine/**/*.test.ts'],
          testTimeout: 30000,
          hookTimeout: 30000,
        },
      },
      {
        extends: true,
        test: {
          name: 'app',
          environment: 'jsdom',
          include: ['tests/app/**/*.test.ts'],
          setupFiles: ['tests/app/setup.ts'],
          // jsdom + PDFium tests run on every core at once: 5 s is too short under that load.
          testTimeout: 30000,
          hookTimeout: 30000,
        },
      },
    ],
  },
});
