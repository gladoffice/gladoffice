// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const here = dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@gladoffice/pptx-engine/table-grid': resolve(here, '../pptx-engine/src/table-grid.ts'),
      '@gladoffice/pptx-engine/identity': resolve(here, '../pptx-engine/src/identity.ts'),
      '@gladoffice/pptx-engine/background-promote': resolve(
        here,
        '../pptx-engine/src/background-promote.ts',
      ),
      '@gladoffice/pptx-engine/custgeom': resolve(here, '../pptx-engine/src/custgeom.ts'),
      '@gladoffice/pptx-engine': resolve(here, '../pptx-engine/src/glad/index.ts'),
      '@gladoffice/pptx-render/preset-geometry': resolve(
        here,
        '../pptx-render/src/preset-geometry.ts',
      ),
      '@gladoffice/pptx-render': resolve(here, '../pptx-render/src/glad/index.ts'),
      '@gladoffice/pptx-ops': resolve(here, '../pptx-ops/src/index.ts'),
      '@gladoffice/docx-engine/math': resolve(here, '../docx-engine/src/math.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
})
