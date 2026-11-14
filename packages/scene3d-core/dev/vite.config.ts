// SPDX-License-Identifier: Apache-2.0
// Render harness (render.html): `bunx vite --config dev/vite.config.ts --port 4880` in
// packages/scene3d-core, then call `renderCube(options)` in the page.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: {
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL('../../..', import.meta.url))] },
  },
})
