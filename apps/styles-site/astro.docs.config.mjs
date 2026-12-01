// SPDX-License-Identifier: Apache-2.0
// The developer docs (docs/spec/docs-site.md, Rules › One Astro project): the pages under the
// main site's /docs, the language first (/de/docs/…) once a language is delivered, built from
// src/docs into dist-docs/ (assets in /docs/_assets/) by scripts/build-docs.mjs. The same
// switches as the Help site's configuration.
import { defineConfig } from 'astro/config'
import { fileURLToPath } from 'node:url'

const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'

export default defineConfig({
  site,
  base: '/',
  srcDir: './src/docs',
  // nothing to copy: the favicon is the main site's
  publicDir: './src/docs/public',
  output: 'static',
  outDir: fileURLToPath(new URL('../../dist-docs/', import.meta.url)),
  // the same folder as DOCS_ASSETS (src/docs/lib/assets.mjs)
  build: { format: 'preserve', inlineStylesheets: 'never', assets: 'docs/_assets' },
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
