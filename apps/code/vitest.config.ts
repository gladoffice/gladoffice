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
    setupFiles: ['../../packages/ui/tests/setup-popover.ts'],
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    // KaTeX's stylesheet is read as text for the preview frame.
    css: { include: [/katex/] },
  },
})
