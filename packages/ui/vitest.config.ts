// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte()],
  environments: { client: { resolve: { conditions: ['browser'] } } },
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
