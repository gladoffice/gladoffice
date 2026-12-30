// SPDX-License-Identifier: Apache-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte()],
  resolve: { conditions: ['browser'] },
  test: {
    setupFiles: [
      '../../packages/ui/tests/setup-popover.ts',
      '../../packages/ui/tests/patient-waits.ts',
      '../../packages/ui/tests/setup-zoom-group.ts',
      './tests/setup-select.ts',
    ],
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    testTimeout: 60_000,
  },
})
