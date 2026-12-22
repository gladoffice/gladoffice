// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

// Svelte components mount with the client runtime (as in apps/docs/vitest.config.ts)
const svelteRoot = dirname(createRequire(import.meta.url).resolve('svelte/package.json'))

export default defineConfig({
  plugins: [svelte()],
  resolve: {
    alias: [{ find: /^svelte$/, replacement: join(svelteRoot, 'src/index-client.js') }],
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    setupFiles: ['tests/settle-waits.ts'],
    // the menu bar's and command search's stylesheets as text (`?inline`)
    css: {
      include: [/menu-bar\.css/, /command-search\.css/, /spotlight\.css/, /menu-select\.css/],
    },
  },
})
