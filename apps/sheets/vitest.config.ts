// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defineConfig } from 'vitest/config'

// Svelte's root entry resolves to its server build without the 'browser'
// condition; the chrome's component tests mount, which needs the client build.
// Pointing only `svelte` there keeps every other package on its node entry.
const svelteRoot = dirname(createRequire(import.meta.url).resolve('svelte/package.json'))

export default defineConfig({
  // Svelte compiles the chrome's components and rune modules for the jsdom tests.
  plugins: [svelte()],
  resolve: {
    alias: [{ find: /^svelte$/, replacement: join(svelteRoot, 'src/index-client.js') }],
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // The chrome's jsdom tests compile Svelte chunks on first use; 5 s is too short while the
    // suite runs on every core (as in apps/web and packages/artboard).
    testTimeout: 30_000,
  },
})
