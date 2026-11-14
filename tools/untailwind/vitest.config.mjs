// SPDX-License-Identifier: Apache-2.0
// The conversion tool's tests: bunx vitest run --config tools/untailwind/vitest.config.mjs
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['*.test.mjs'],
    // loading Tailwind's whole class list for the registry takes a few seconds
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
})
