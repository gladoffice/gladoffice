// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

// resolve sibling source packages by path (not via node_modules), so a git
// worktree whose node_modules is linked to another checkout still tests
// against this checkout's edits (same convention as packages/pdf2docx)
const local = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))

export default defineConfig({
  plugins: [svelte()],
  resolve: {
    conditions: ['browser'],
    alias: [
      {
        find: /^@gladoffice\/ui\/fonts\/(.+)$/,
        replacement: local('../../packages/ui/src/fonts/$1'),
      },
      {
        find: /^@gladoffice\/ui\/(.+\.css)$/,
        replacement: local('../../packages/ui/src/$1'),
      },
      {
        find: /^@gladoffice\/ui\/(svelte\/[\w-]+\.svelte)$/,
        replacement: local('../../packages/ui/src/$1'),
      },
      // command search's entry and its button module (packages/ui/src/command-search)
      {
        find: /^@gladoffice\/ui\/command-search$/,
        replacement: local('../../packages/ui/src/command-search/index.ts'),
      },
      {
        find: /^@gladoffice\/ui\/command-search\/([\w-]+)$/,
        replacement: local('../../packages/ui/src/command-search/$1.ts'),
      },
      // plain module subpaths (`@gladoffice/ui/shape-library`) map to src/<name>.ts
      {
        find: /^@gladoffice\/ui\/([\w-]+)$/,
        replacement: local('../../packages/ui/src/$1.ts'),
      },
      {
        find: /^@gladoffice\/i18n\/([\w-]+)$/,
        replacement: local('../../packages/i18n/src/$1.ts'),
      },
      ...Object.entries({
        '@gladoffice/docx-engine/chart-workbook': local(
          '../../packages/docx-engine/src/glad/chart-workbook.ts',
        ),
        '@gladoffice/docx-engine/lazy-media': local('../../packages/docx-engine/src/lazy-media.ts'),
        '@gladoffice/docx-engine': local('../../packages/docx-engine/src/index.ts'),
        '@gladoffice/i18n': local('../../packages/i18n/src/index.ts'),
        '@gladoffice/ooxml-repair/order.json': local('../../packages/ooxml-repair/src/order.json'),
        '@gladoffice/ooxml-repair/pkg': local('../../packages/ooxml-repair/src/hidden-data/pkg.ts'),
        '@gladoffice/ooxml-repair/office-zip': local(
          '../../packages/ooxml-repair/src/office-zip.ts',
        ),
        '@gladoffice/ooxml-repair/has-signature': local(
          '../../packages/ooxml-repair/src/has-signature.ts',
        ),
        '@gladoffice/ooxml-repair/doc-info-fields': local(
          '../../packages/ooxml-repair/src/doc-info-fields.ts',
        ),
        '@gladoffice/ooxml-repair/doc-info-write': local(
          '../../packages/ooxml-repair/src/doc-info-write.ts',
        ),
        '@gladoffice/ooxml-repair/doc-info-lift': local(
          '../../packages/ooxml-repair/src/doc-info-lift.ts',
        ),
        '@gladoffice/ooxml-repair/doc-info-op': local(
          '../../packages/ooxml-repair/src/doc-info-op.ts',
        ),
        '@gladoffice/ooxml-repair/doc-info': local('../../packages/ooxml-repair/src/doc-info.ts'),
        '@gladoffice/ooxml-repair/old-content': local(
          '../../packages/ooxml-repair/src/old-content.ts',
        ),
        '@gladoffice/ooxml-repair/opc': local('../../packages/ooxml-repair/src/opc.ts'),
        '@gladoffice/ooxml-repair/formulas': local('../../packages/ooxml-repair/src/formulas.ts'),
        '@gladoffice/ooxml-repair/formula-shift': local(
          '../../packages/ooxml-repair/src/formula-shift.ts',
        ),
        '@gladoffice/ooxml-repair/shared-strings': local(
          '../../packages/ooxml-repair/src/shared-strings.ts',
        ),
        '@gladoffice/ooxml-repair/main-part': local('../../packages/ooxml-repair/src/main-part.ts'),
        '@gladoffice/ooxml-repair/alt-text': local('../../packages/ooxml-repair/src/alt-text.ts'),
        '@gladoffice/ooxml-repair/xml': local('../../packages/ooxml-repair/src/xml.ts'),
        '@gladoffice/ooxml-repair/picture': local(
          '../../packages/ooxml-repair/src/hidden-data/picture.ts',
        ),
        '@gladoffice/ooxml-repair/jpeg': local(
          '../../packages/ooxml-repair/src/hidden-data/jpeg.ts',
        ),
        '@gladoffice/ooxml-repair': local('../../packages/ooxml-repair/src/index.ts'),
        '@gladoffice/pdf-text/subset': local('../../packages/pdf-text/src/subset.ts'),
        '@gladoffice/pdf-text/page-svg': local('../../packages/pdf-text/src/page-svg.ts'),
        '@gladoffice/pdf-text/picture-notice': local(
          '../../packages/pdf-text/src/picture-notice.ts',
        ),
        '@gladoffice/pdf-text': local('../../packages/pdf-text/src/index.ts'),
        // the framework-free Docs core (packages/docs-core), by subpath
        '@gladoffice/docs-core': local('../../packages/docs-core/src'),
        // subpath before the bare name: string aliases are prefix replacements
        '@gladoffice/ui/FileMenu.svelte': local('../../packages/ui/src/FileMenu.svelte'),
        '@gladoffice/ui/QuickAccess.svelte': local('../../packages/ui/src/QuickAccess.svelte'),
        '@gladoffice/ui/svelte/accessibility-strings': local(
          '../../packages/ui/src/svelte/accessibility-strings.svelte.ts',
        ),
        '@gladoffice/ui/svelte/component-props': local(
          '../../packages/ui/src/svelte/component-props.svelte.ts',
        ),
        '@gladoffice/ui/svelte/lazy-part': local(
          '../../packages/ui/src/svelte/lazy-part.svelte.ts',
        ),
        '@gladoffice/ui/svelte/lazy-select': local(
          '../../packages/ui/src/svelte/lazy-select.svelte.ts',
        ),
        '@gladoffice/ui/svelte/latex-error': local(
          '../../packages/ui/src/svelte/latex-error.svelte.ts',
        ),
        '@gladoffice/ui/svelte/menu': local('../../packages/ui/src/svelte/menu.ts'),
        '@gladoffice/ui': local('../../packages/ui/src/index.ts'),
      }).map(([find, replacement]) => ({ find, replacement })),
    ],
  },
  test: {
    setupFiles: [
      '../../packages/ui/tests/setup-popover.ts',
      '../../packages/ui/tests/patient-waits.ts',
      '../../packages/docs-core/tests/setup-strings.ts',
    ],
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    testTimeout: 20000,
  },
})
