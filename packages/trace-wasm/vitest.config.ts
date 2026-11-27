// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config'
// the fixture tests trace real pictures: give them time
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 120_000 },
})
