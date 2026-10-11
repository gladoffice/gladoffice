// SPDX-License-Identifier: Apache-2.0
// Dev harness for the artboard editor (index.html) and the template render page used by
// packages/templates/tools (render.html). `bun run --filter @gladoffice/artboard dev` → :4177
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  root,
  plugins: [svelte({ configFile: fileURLToPath(new URL('../svelte.config.js', import.meta.url)) })],
  server: {
    port: 4177,
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] },
  },
  optimizeDeps: {
    include: ['fflate', 'pdf-lib', 'modern-screenshot', 'immer', 'minisearch', 'qrcode-generator'],
  },
})
