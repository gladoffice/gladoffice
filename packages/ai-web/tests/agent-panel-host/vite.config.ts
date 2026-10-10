// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url))
export default defineConfig({
  root: source('./'),
  plugins: [svelte()],
  resolve: {
    alias: {
      '@gladoffice/agent-core': source('../../../agent-core/src/index.ts'),
      '@gladoffice/platform': source('../../../platform/src/index.ts'),
      '@gladoffice/i18n': source('../../../i18n/src/index.ts'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4174,
    strictPort: true,
    fs: { allow: [source('../../../../')] },
  },
})
