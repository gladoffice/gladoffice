// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globalSetup: ['../../tools/vitest-temp.mjs'],
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup-equality.ts', 'tests/setup-strict-xml.ts'],
    testTimeout: 20000,
  },
})
