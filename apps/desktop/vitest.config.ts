// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config'

// scripts/*.test.mjs are node:test suites (`node --test`), never Vitest's
export default defineConfig({
  test: {
    include: ['electron/**/*.test.ts'],
    setupFiles: ['../../packages/ui/tests/patient-waits.ts'],
    testTimeout: 30_000,
  },
})
