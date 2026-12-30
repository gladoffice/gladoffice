// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

const require = createRequire(import.meta.url)

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  resolve: {
    // Svelte's browser runtime: component tests mount in jsdom
    conditions: ['browser'],
    // Code mode's field comes with Code & Text's entry, whose diagrams need WaveDrom's
    // renderer as in apps/web/vite.config.ts
    alias: {
      'wavedrom/render-any': resolve(dirname(require.resolve('wavedrom')), 'render-any.js'),
    },
  },
  test: {
    setupFiles: [
      '../../packages/ui/tests/setup-popover.ts',
      '../../packages/ui/tests/patient-waits.ts',
      '../../packages/ui/tests/setup-zoom-group.ts',
    ],
    include: ['src/**/*.test.ts'],
    environment: 'jsdom',
    // the samples contract reads every sample (about 3 s alone): 5 s (the default) fails on a
    // loaded machine, as in the other editors' configs
    testTimeout: 30_000,
  },
})
