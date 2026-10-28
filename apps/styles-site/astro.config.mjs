// SPDX-License-Identifier: Apache-2.0
// styles.gladoffice.com (docs/spec/styles-site.md): static pages, Svelte 5 islands.
import svelte from '@astrojs/svelte'
import { defineConfig } from 'astro/config'
import { fileURLToPath } from 'node:url'

const site = process.env.GLADOFFICE_STYLES_URL?.trim() || 'https://styles.gladoffice.com/'

export default defineConfig({
  site,
  output: 'static',
  outDir: fileURLToPath(new URL('../../dist-styles/', import.meta.url)),
  build: { format: 'preserve', inlineStylesheets: 'never', assets: '_astro' },
  integrations: [svelte()],
  // no telemetry, no prefetch script, no dev toolbar
  devToolbar: { enabled: false },
  prefetch: false,
  vite: {
    server: { fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
    ssr: { noExternal: [] },
  },
})
