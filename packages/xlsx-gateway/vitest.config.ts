// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globalSetup: ['../../tools/vitest-temp.mjs'],
    setupFiles: ['tests/sheet-order.ts'],
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
  },
})
