// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // as build.mjs: three-bvh-csg's ES source, not its UMD build on three's CommonJS entry
  resolve: { alias: [{ find: /^three-bvh-csg$/, replacement: 'three-bvh-csg/src/index.js' }] },
  test: {
    include: ['tests/**/*.test.ts'],
    // no test reaches the GladOffice apps running on this machine
    setupFiles: ['tests/isolate-endpoints.ts'],
    globalSetup: ['tests/build-once.ts'],
    testTimeout: 60000,
    // the MCP suites load every op catalog in beforeAll (the docs one takes 15 s on a loaded machine)
    hookTimeout: 60000,
  },
})
