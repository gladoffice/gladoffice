// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// resolve sibling source packages by path (not via node_modules), so a git
// worktree whose node_modules is linked to another checkout still tests
// against this checkout's edits (same convention as packages/pdf2docx)
const local = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@gladoffice/docx-engine/lazy-media': local('../../packages/docx-engine/src/lazy-media.ts'),
      '@gladoffice/docx-engine': local('../../packages/docx-engine/src/index.ts'),
      '@gladoffice/font-metrics': local('../../packages/font-metrics/src/index.ts'),
      '@gladoffice/ai-provider/browser': local('../../packages/ai-provider/src/browser.ts'),
      '@gladoffice/ai-provider': local('../../packages/ai-provider/src/index.ts'),
      '@gladoffice/i18n': local('../../packages/i18n/src/index.ts'),
      // subpath before the bare name: string aliases are prefix replacements
      '@gladoffice/ui/headless-export': local('../../packages/ui/src/headless-export.ts'),
      '@gladoffice/ui/safe-external-url': local('../../packages/ui/src/safe-external-url.ts'),
      '@gladoffice/ui': local('../../packages/ui/src/index.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    testTimeout: 20000,
  },
})
