// SPDX-License-Identifier: Apache-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  // Svelte's browser runtime: component tests mount in jsdom
  resolve: { conditions: ['browser'] },
  test: {
    setupFiles: [
      '../../packages/ui/tests/setup-popover.ts',
      '../../packages/ui/tests/setup-zoom-group.ts',
    ],
    include: ['src/**/*.test.ts'],
    environment: 'jsdom',
    // the samples contract reads every sample (about 3 s alone): 5 s (the default) fails on a
    // loaded machine, as in the other editors' configs
    testTimeout: 30_000,
  },
})
