// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [svelte()],
  // Svelte's browser runtime: component tests mount, the server build cannot
  resolve: { conditions: ['browser'] },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['../ui/tests/patient-waits.ts'],
    environment: 'node',
    // the first PDF or office read in a test loads the whole engine, over 5 s on Windows in CI
    testTimeout: 60_000,
  },
})
