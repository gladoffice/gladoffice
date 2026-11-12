// SPDX-License-Identifier: Apache-2.0
// The HyperFrames fidelity page (page.html, run.mjs): the artboard render harness's config
// (packages/artboard/dev/vite.config.ts) with this folder as its root. run.mjs builds it
// (the 3D viewer script is a built file only) and serves the build on :4880.
import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import base from '../../packages/artboard/dev/vite.config'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default mergeConfig(base, {
  root: here('.'),
  server: { port: 4880, fs: { allow: [here('../..')] } },
  preview: { port: 4880, strictPort: true },
  worker: { format: 'es' },
  build: {
    outDir: here('dist'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: { input: here('page.html') },
  },
})
