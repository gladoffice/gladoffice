// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const here = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  // Always resolve to this repo's workspace sources (consistent with tsconfig paths)
  resolve: {
    alias: {
      // Subpath before the bare name: string aliases are prefix replacements
      '@gladoffice/pptx-engine/table-grid': resolve(here, '../pptx-engine/src/table-grid.ts'),
      '@gladoffice/pptx-engine/identity': resolve(here, '../pptx-engine/src/identity.ts'),
      '@gladoffice/pptx-engine/background-promote': resolve(
        here,
        '../pptx-engine/src/background-promote.ts',
      ),
      '@gladoffice/pptx-engine/chart-subkind': resolve(here, '../pptx-engine/src/chart-subkind.ts'),
      '@gladoffice/pptx-engine': resolve(here, '../pptx-engine/src/glad/index.ts'),
    },
  },
  test: {
    globalSetup: ['../../tools/vitest-temp.mjs'],
    include: ['tests/**/*.test.ts'],
  },
})
