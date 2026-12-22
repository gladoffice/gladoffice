// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const require = createRequire(import.meta.url)

export default defineConfig({
  resolve: {
    // as in apps/web/vite.config.ts: WaveDrom's renderer without its eval-based parser
    alias: {
      'wavedrom/render-any': resolve(dirname(require.resolve('wavedrom')), 'render-any.js'),
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'jsdom', testTimeout: 30_000 },
})
