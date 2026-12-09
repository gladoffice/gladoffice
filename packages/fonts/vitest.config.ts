// SPDX-License-Identifier: Apache-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  // Svelte's browser runtime: component tests mount (jsdom), the server build cannot
  resolve: { conditions: ['browser'] },
  // WOFF2 decoding and the subsetter's wasm take seconds when the suites run in parallel
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    setupFiles: ['../ui/tests/settle-waits.ts'],
  },
})
