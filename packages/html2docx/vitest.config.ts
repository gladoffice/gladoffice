// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globalSetup: ['../../tools/vitest-temp.mjs'],
    include: ['tests/**/*.test.ts'],
    // every case renders in a real Chromium
    testTimeout: 90000,
    hookTimeout: 60000,
  },
})
