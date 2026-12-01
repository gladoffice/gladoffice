// SPDX-License-Identifier: Apache-2.0
// The Help site (docs/spec/help-site.md, Rules › One Astro project): the hub, apps, formats
// and conversions pages under the main site's /help, the language first (/de/help/…), built
// from src/help into dist-help/ (assets in /help/_assets/) by scripts/build-help.mjs. The same
// switches as astro.config.mjs, the style site's, but no Svelte: the pages have no islands, and
// the integration would emit a client script nothing loads.
import { defineConfig } from 'astro/config'
import { fileURLToPath } from 'node:url'

const site = process.env.GLADOFFICE_SITE_URL?.trim() || 'https://gladoffice.com/'

export default defineConfig({
  site,
  base: '/',
  srcDir: './src/help',
  // nothing to copy: the favicon and the share picture are the main site's
  publicDir: './src/help/public',
  output: 'static',
  outDir: fileURLToPath(new URL('../../dist-help/', import.meta.url)),
  // the same folder as ASSETS_PATH (src/help/lib/chrome-files.mjs)
  build: { format: 'preserve', inlineStylesheets: 'never', assets: 'help/_assets' },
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
