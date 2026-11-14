// SPDX-License-Identifier: Apache-2.0
// The style site, gladoffice.com/styles (docs/spec/styles-site.md): static pages, Svelte 5
// islands, under the main site's /styles/ and built into dist-styles/styles/.
import svelte from '@astrojs/svelte'
import { defineConfig } from 'astro/config'
import { fileURLToPath } from 'node:url'

const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'

export default defineConfig({
  site,
  // the same base as SITE_BASE (src/lib/urls.ts)
  base: '/styles',
  output: 'static',
  outDir: fileURLToPath(new URL('../../dist-styles/styles/', import.meta.url)),
  build: { format: 'preserve', inlineStylesheets: 'never', assets: '_astro' },
  integrations: [svelte()],
  // no telemetry, no prefetch script, no dev toolbar
  devToolbar: { enabled: false },
  prefetch: false,
  vite: {
    server: { fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
    ssr: { noExternal: [] },
    // the brand wordmark's fonts stay files: the site's policy has no font-src data:
    // (docs/spec/shell.md, Brand wordmark)
    build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
  },
})
