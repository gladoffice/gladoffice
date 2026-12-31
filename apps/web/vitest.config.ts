// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

const components = ['tests/components/**/*.test.ts', 'tests/ai-mark.test.ts']
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'shell',
          include: ['tests/**/*.test.ts'],
          exclude: components,
          setupFiles: ['../../packages/ui/tests/patient-waits.ts'],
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
        resolve: { conditions: ['browser'] },
        test: {
          name: 'components',
          include: components,
          environment: 'jsdom',
          setupFiles: [
            'tests/components/web-animations.ts',
            '../../packages/ui/tests/patient-waits.ts',
          ],
          testTimeout: 30_000,
        },
      },
    ],
  },
})
