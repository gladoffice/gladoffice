// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// resolve sibling source packages by path, as apps/docs does, so a git worktree
// tests against its own sources
const local = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@gladoffice/docx-engine/lazy-media': local('../docx-engine/src/lazy-media.ts'),
      '@gladoffice/docx-engine': local('../docx-engine/src/index.ts'),
      '@gladoffice/font-metrics': local('../font-metrics/src/index.ts'),
      '@gladoffice/ai-provider/browser': local('../ai-provider/src/browser.ts'),
      '@gladoffice/ai-provider': local('../ai-provider/src/index.ts'),
      '@gladoffice/i18n': local('../i18n/src/index.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    testTimeout: 20000,
  },
})
