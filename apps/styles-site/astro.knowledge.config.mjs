// SPDX-License-Identifier: Apache-2.0
// The Knowledge site (docs/spec/knowledge-site.md, Rules › One Astro project): the apps, formats
// and conversions pages at the main site's root, built from src/knowledge into
// dist-knowledge/ (assets in _knowledge/) by scripts/build-knowledge.mjs. The same switches as
// astro.config.mjs, the style site's, but no Svelte: the pages have no islands, and the
// integration would emit a client script nothing loads.
import { defineConfig } from 'astro/config'
import { fileURLToPath } from 'node:url'

const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'

export default defineConfig({
  site,
  base: '/',
  srcDir: './src/knowledge',
  // nothing to copy: the favicon and the share picture are the main site's
  publicDir: './src/knowledge/public',
  output: 'static',
  outDir: fileURLToPath(new URL('../../dist-knowledge/', import.meta.url)),
  build: { format: 'preserve', inlineStylesheets: 'never', assets: '_knowledge' },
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
