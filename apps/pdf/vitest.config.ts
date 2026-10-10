// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const src = fileURLToPath(new URL('./src', import.meta.url));
const svelteRoot = dirname(createRequire(import.meta.url).resolve('svelte/package.json'));

export default defineConfig({
  // component tests run the same React Compiler output as the app
  plugins: [svelte(), react({ babel: { plugins: ['babel-plugin-react-compiler'] } })],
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
          include: ['tests/app/**/*.test.{ts,tsx}'],
          setupFiles: ['tests/app/setup.ts'],
        },
      },
    ],
  },
});
