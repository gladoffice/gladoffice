// SPDX-License-Identifier: Apache-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  resolve: { conditions: ['browser'] },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
    // jsdom's <dialog> without showModal() and close() (the library browser is a modal dialog)
    setupFiles: [
      '../ui/tests/setup-popover.ts',
      'tests/settle-imports.ts',
      'tests/stroke-engine.ts',
      '../ui/tests/settle-waits.ts',
    ],
  },
})
