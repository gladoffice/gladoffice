// SPDX-License-Identifier: Apache-2.0
import { cpSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The font site (docs/spec/architecture.md, Fonts site): the GladOffice font files,
 * served from a subdomain of our own domain so the main site stays under the host's
 * file limit. Public data: any page may read it (CORS, which a cross-origin
 * `@font-face` and `fetch()` of font bytes need), and the main site's COEP accepts it
 * (CORP same-site). The WOFF2 files are named by their content hash and never change;
 * the face lists can. No two rules set `Cache-Control` for the same path: a host may
 * join their values.
 */
export const FONT_SITE_HEADERS = `# SPDX-License-Identifier: Apache-2.0
/*
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: same-site
  X-Content-Type-Options: nosniff
/*.woff2
  Cache-Control: public, max-age=31536000, immutable
/*.json
  Cache-Control: no-cache
`

/** Copies the hosted fonts (`<slug>/<file>` and `manifest.json`) into `outDir`. Returns the number of files. */
export function writeFontFiles(hosted: string, outDir: string): number {
  rmSync(outDir, { recursive: true, force: true })
  cpSync(hosted, outDir, { recursive: true })
  return readdirSync(outDir, { recursive: true, withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  ).length
}

/** The font site: the font files and public headers. Returns the number of files. */
export function writeFontSite(hosted: string, outDir: string): number {
  const files = writeFontFiles(hosted, outDir)
  writeFileSync(resolve(outDir, '_headers'), FONT_SITE_HEADERS)
  return files + 1
}

/** The main site's headers with the font site allowed as a font and fetch source. */
export function allowFontSite(headers: string, base: string): string {
  const origin = new URL(base).origin
  let next = headers
  for (const directive of ['font-src', 'connect-src']) {
    const extended = next.replace(new RegExp(`(${directive} [^;\\n]*)`), `$1 ${origin}`)
    if (extended === next) throw new Error(`The main _headers has no ${directive} to extend.`)
    next = extended
  }
  return next
}
