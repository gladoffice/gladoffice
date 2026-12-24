// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defineConfig } from 'vitest/config'

// Svelte's root entry resolves to its server build without the 'browser'
// condition; the chrome's component tests mount, which needs the client build.
// Pointing only `svelte` there keeps every other package on its node entry.
const require = createRequire(import.meta.url)
const svelteRoot = dirname(require.resolve('svelte/package.json'))
// The Fluent icon barrel's ESM build uses extensionless imports Node cannot load, so Vite
// would transform its 4 MB of icon chunks inside the first test that opens Insert Icons
// (5 s idle, past 15 s on a loaded machine). The same version's CommonJS build loads
// natively in about 1 s.
const fluentIconsCjs = require.resolve('@fluentui/react-icons')

export default defineConfig({
  // Svelte compiles the chrome's components and rune modules for the jsdom tests.
  plugins: [svelte()],
  resolve: {
    alias: [
      { find: /^svelte$/, replacement: join(svelteRoot, 'src/index-client.js') },
      { find: /^@fluentui\/react-icons$/, replacement: fluentIconsCjs },
    ],
  },
  test: {
    setupFiles: [
      '../../packages/ui/tests/setup-popover.ts',
      '../../packages/xlsx-gateway/tests/sheet-order.ts',
    ],
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // The chrome's jsdom tests compile Svelte chunks on first use; 5 s is too short while the
    // suite runs on every core (as in apps/web and packages/artboard).
    testTimeout: 30_000,
  },
})
