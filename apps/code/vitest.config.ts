// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

const require = createRequire(import.meta.url)

export default defineConfig({
  plugins: [svelte()],
  resolve: {
    conditions: ['browser'],
    // as in apps/web/vite.config.ts: WaveDrom's renderer without its eval-based parser
    alias: {
      'wavedrom/render-any': resolve(dirname(require.resolve('wavedrom')), 'render-any.js'),
    },
  },
  test: {
    setupFiles: [
      '../../packages/ui/tests/setup-popover.ts',
      '../../packages/ui/tests/patient-waits.ts',
    ],
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    // a file's first mount transforms CodeMirror and the editor's lazy parts: over 5 s when
    // the suites run in parallel (seen 5-14 s per file at load 30-50)
    testTimeout: 20_000,
    // KaTeX's stylesheet is read as text for the preview frame.
    css: { include: [/katex/] },
  },
})
