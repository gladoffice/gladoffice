// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const app = dirname(fileURLToPath(import.meta.url))
const pdfjs = dirname(require.resolve('pdfjs-dist/package.json'))
const version = require('pdfjs-dist/package.json').version
export default defineConfig({
  root: resolve(app, 'tests/web'),
  plugins: [
    react(),
    viteStaticCopy({
      targets: ['cmaps', 'standard_fonts', 'wasm'].map((name) => ({
        src: resolve(pdfjs, name),
        dest: `pdfjs/${version}`,
      })),
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 4196,
    strictPort: true,
    fs: { allow: [resolve(app, '../../../..')] },
  },
  build: { outDir: resolve(app, 'dist-web-test'), emptyOutDir: true },
})
