// SPDX-License-Identifier: Apache-2.0
import { realpathSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const root = fileURLToPath(new URL('../../../../', import.meta.url))
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: '@gladoffice/platform',
        replacement:
          process.env.GLADOFFICE_PLATFORM_SOURCE ?? resolve(root, 'packages/platform/src/index.ts'),
      },
      {
        find: '@gladoffice/ai-web',
        replacement: process.env.GLADOFFICE_AI_SOURCE ?? resolve(root, 'packages/ai-web/src/index.ts'),
      },
    ],
    dedupe: ['react', 'react-dom', '@tiptap/core', '@tiptap/pm'],
  },
  server: {
    host: '127.0.0.1',
    port: 4194,
    strictPort: true,
    fs: { allow: [resolve(root, '..'), realpathSync(resolve(root, 'node_modules/@gladoffice/ui'))] },
  },
  build: {
    outDir: resolve(root, 'apps/docs/.web-test-dist'),
    emptyOutDir: true,
    rollupOptions: { input: fileURLToPath(new URL('./harness.html', import.meta.url)) },
  },
})
