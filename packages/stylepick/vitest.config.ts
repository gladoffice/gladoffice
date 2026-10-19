// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The many-seed session and colour-pair tests take seconds; the machine is shared.
    testTimeout: 180_000,
  },
})
