// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // three-bvh-csg has no `exports`, so Node would load its UMD build, which requires three's
  // CommonJS entry: its ES source instead, on the same three as everything else
  resolve: { alias: [{ find: /^three-bvh-csg$/, replacement: 'three-bvh-csg/src/index.js' }] },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
})
