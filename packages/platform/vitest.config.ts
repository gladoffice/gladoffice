// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['../ui/tests/patient-waits.ts'],
    testTimeout: 30_000,
  },
})
