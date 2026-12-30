// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const here = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      // Resolve sibling sources by path (not via node_modules) so a worktree
      // whose node_modules is linked to another checkout still tests local edits.
      '@gladoffice/pptx-engine/table-grid': resolve(here, '../pptx-engine/src/table-grid.ts'),
      '@gladoffice/pptx-engine/identity': resolve(here, '../pptx-engine/src/identity.ts'),
      '@gladoffice/pptx-engine/background-promote': resolve(
        here,
        '../pptx-engine/src/background-promote.ts',
      ),
      '@gladoffice/pptx-engine/chart-subkind': resolve(here, '../pptx-engine/src/chart-subkind.ts'),
      '@gladoffice/pptx-engine/chart-workbook': resolve(
        here,
        '../pptx-engine/src/chart-workbook.ts',
      ),
      '@gladoffice/pptx-engine/chartex-build': resolve(here, '../pptx-engine/src/chartex-build.ts'),
      '@gladoffice/pptx-engine': resolve(here, '../pptx-engine/src/glad/index.ts'),
      '@gladoffice/pptx-render': resolve(here, '../pptx-render/src/glad/index.ts'),
      '@gladoffice/docx-engine/math': resolve(here, '../docx-engine/src/math.ts'),
    },
  },
  test: {
    globalSetup: ['../../tools/vitest-temp.mjs'],
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
