// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: permit the shared worktree dependency directory in tests.
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { searchForWorkspaceRoot } from 'vite'
import { defineConfig } from 'vitest/config'

const require = createRequire(import.meta.url)
const wavedromDirectory = dirname(require.resolve('wavedrom'))
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^wavedrom$/,
        replacement: fileURLToPath(new URL('./src/web/wavedrom-safe.ts', import.meta.url)),
      },
      {
        find: '@gladoffice/wavedrom-render-any',
        replacement: resolve(wavedromDirectory, 'render-any.js'),
      },
      {
        find: '@gladoffice/wavedrom-stringify',
        replacement: require.resolve('onml/stringify.js', { paths: [wavedromDirectory] }),
      },
    ],
  },
  server: {
    fs: {
      allow: [
        searchForWorkspaceRoot(process.cwd()),
        realpathSync(fileURLToPath(new URL('../../node_modules', import.meta.url))),
      ],
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    testTimeout: 20000,
  },
})
