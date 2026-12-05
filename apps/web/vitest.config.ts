// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

const svelteRoot = dirname(createRequire(import.meta.url).resolve('svelte/package.json'))
const components = ['tests/components/**/*.test.ts', 'tests/ai-mark.test.ts']
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'shell',
          include: ['tests/**/*.test.ts'],
          exclude: components,
          environment: 'node',
          // the editor-runtime tests import it inside the test, after their globals; on a
          // loaded machine its first transform alone passes the 5 s default
          testTimeout: 30_000,
        },
      },
      // Svelte components compile for the client; the shell project imports rune
      // modules without the Svelte compiler, so the two stay apart.
      {
        plugins: [svelte()],
        resolve: {
          alias: [
            { find: /^svelte$/, replacement: join(svelteRoot, 'src/index-client.js') },
            {
              find: /^svelte\/reactivity$/,
              replacement: join(svelteRoot, 'src/reactivity/index-client.js'),
            },
          ],
        },
        test: {
          name: 'components',
          include: components,
          environment: 'jsdom',
          setupFiles: ['tests/components/web-animations.ts'],
          testTimeout: 30_000,
        },
      },
    ],
  },
})
