// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

const root = fileURLToPath(new URL('../../', import.meta.url))
const svelteRoot = dirname(createRequire(import.meta.url).resolve('svelte/package.json'))
export default defineConfig({
  root,
  plugins: [svelte()],
  resolve: {
    alias: [
      {
        find: '@gladoffice/agent-core',
        replacement: fileURLToPath(new URL('../../../agent-core/src/index.ts', import.meta.url)),
      },
      {
        find: '@gladoffice/platform',
        replacement: fileURLToPath(new URL('../../../platform/src/index.ts', import.meta.url)),
      },
      {
        find: '@gladoffice/i18n',
        replacement: fileURLToPath(new URL('../../../i18n/src/index.ts', import.meta.url)),
      },
      { find: /^svelte$/, replacement: join(svelteRoot, 'src/index-client.js') },
      {
        find: /^svelte\/reactivity$/,
        replacement: join(svelteRoot, 'src/reactivity/index-client.js'),
      },
    ],
  },
  test: {
    environment: 'jsdom',
    include: ['tests/agent-panel*.test.ts'],
  },
})
