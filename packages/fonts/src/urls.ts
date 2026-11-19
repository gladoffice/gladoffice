// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />

import { fontSite } from './sites.mjs'

/**
 * Where the GladOffice font files are served (docs/spec/architecture.md, Fonts site):
 * the font sites (`GLADOFFICE_FONTS_URL` of a deploy build, comma-separated; a family's slug
 * gives its site, `fontSite`), else a build's own `fonts/`
 * folder beside the page. Dev servers and unit tests have neither and read the package's
 * own `hosted/` folder (a `/@fs/` URL under a dev server, a `file:` URL in Vitest). The
 * files keep their own names, already content hashes: no build bundles them.
 */
// variables, not literals: the bundler must not resolve these folders as assets
const PACKAGE_FILES = '../hosted/'
// a build's chunks and worker scripts are in its assets/ folder, one below the page
const BUILD_ROOT = '../'

/** The base URL of font site `n` (0 unless a family's slug names another). */
export function fontsBase(n = 0): string {
  const sites: string | undefined = import.meta.env.GLADOFFICE_FONTS_URL
  if (sites) {
    const list = sites.split(',').map((url) => url.trim())
    // one entry (a build's own fonts/ folder) holds every site's families
    const site = list.length === 1 ? list[0] : list[n]
    if (site === undefined) throw new Error(`No font site ${n} in GLADOFFICE_FONTS_URL`)
    // `fonts/` is relative to the page; a worker has none and resolves it from its chunk
    const page = globalThis.document?.baseURI ?? new URL(BUILD_ROOT, import.meta.url).href
    return new URL(site, page).href
  }
  return new URL(PACKAGE_FILES, import.meta.url).href
}

/** URL of `hosted/<slug>/<file>` under its font site's base */
export function fontFileUrl(slug: string, file: string): string {
  return new URL(`${slug}/${file}`, fontsBase(fontSite(slug))).href
}
