// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// resolve sibling source packages by path, as apps/docs does, so a git worktree
// tests against its own sources
const local = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@gladoffice/docx-engine/chart-workbook': local('../docx-engine/src/glad/chart-workbook.ts'),
      '@gladoffice/docx-engine/lazy-media': local('../docx-engine/src/lazy-media.ts'),
      '@gladoffice/docx-engine': local('../docx-engine/src/index.ts'),
      '@gladoffice/i18n/lazy-strings': local('../i18n/src/lazy-strings.ts'),
      '@gladoffice/i18n/numbering': local('../i18n/src/numbering.ts'),
      '@gladoffice/i18n/translate-texts': local('../i18n/src/translate-texts.ts'),
      '@gladoffice/i18n': local('../i18n/src/index.ts'),
    },
  },
  test: {
    setupFiles: ['tests/setup-strings.ts'],
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    testTimeout: 20000,
  },
})
