// SPDX-License-Identifier: Apache-2.0
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { zipSync, type Zippable } from 'fflate'
import { faceKey, fontFaceRule } from '../../../packages/fonts/src/face-rule'
import type { HostedFaces } from '../../../packages/fonts/src/hosted'

/**
 * The font site (docs/spec/architecture.md, Fonts site): the GladOffice font files,
 * served from a subdomain of our own domain so the main site stays under the host's
 * file limit. Public data: any page may read it (CORS, which a cross-origin
 * `@font-face` and `fetch()` of font bytes need), and the main site's COEP accepts it
 * (CORP cross-origin: a style prompt's `font.css` is linked from any site, and a
 * stylesheet link is a no-cors request that CORP same-site would refuse). The WOFF2 files are named by their content hash and never change;
 * the face lists can, and so can each family's `font.css` and `<slug>-<face>.zip`, whose names
 * are fixed so a prompt can name them: those are revalidated (`no-cache`, by ETag). No two
 * rules set `Cache-Control` for the same path: a host may join their values.
 */
const FONT_SITE_HEADERS = `# SPDX-License-Identifier: Apache-2.0
/*
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: cross-origin
  X-Content-Type-Options: nosniff
/*.woff2
  Cache-Control: public, max-age=31536000, immutable
/*.json
  Cache-Control: no-cache
/*.css
  Cache-Control: no-cache
/*.zip
  Cache-Control: no-cache
`

/** zip entries carry this date, so the same files make the same zip */
const ZIP_DATE = new Date('2026-01-01T00:00:00Z')

/**
 * A family's stylesheet (Fonts site, Stylesheets and downloads): one @font-face per hosted
 * file, as the loader declares them, with `font-display: swap`. Each file's URL is `base`
 * plus its name: the family's folder on the font site, or '' for a stylesheet beside the files.
 */
export function familyCss(family: string, faces: HostedFaces, base = ''): string {
  return (
    `/* GladOffice fonts: ${family}. Use font-family: ${JSON.stringify(family)} */\n` +
    faces.faces
      .map((face) => fontFaceRule(family, face, faces.ranges, `${base}${face.file}`))
      .join('\n') +
    '\n'
  )
}

/**
 * A family's downloads, one zip per face (by `faceKey`: `400`, `100-900`, `400-italic`), so
 * a large CJK family stays under the host's file limit: the face's WOFF2 slices, the
 * licence and a `font-<face>.css` with relative URLs, which other faces' zips unzipped into
 * the same folder do not overwrite. In the order of `faces.json`.
 */
export function faceZips(dir: string, family: string, faces: HostedFaces): Map<string, Uint8Array> {
  const licence: Zippable = {}
  for (const name of readdirSync(dir).sort())
    if (!/\.(woff2|css|zip)$/.test(name) && name !== 'faces.json')
      licence[name] = readFileSync(join(dir, name))
  const byKey = new Map<string, HostedFaces['faces']>()
  for (const face of faces.faces) {
    const key = faceKey(face)
    byKey.set(key, [...(byKey.get(key) ?? []), face])
  }
  const zips = new Map<string, Uint8Array>()
  for (const [key, list] of byKey) {
    const files: Zippable = {
      [`font-${key}.css`]: new TextEncoder().encode(
        familyCss(family, { ranges: faces.ranges, faces: list }),
      ),
      ...licence,
    }
    for (const face of list) files[face.file] = readFileSync(join(dir, face.file))
    // WOFF2 is already compressed: stored, the zip is no bigger and builds at once
    zips.set(key, zipSync(files, { level: 0, mtime: ZIP_DATE }))
  }
  return zips
}

/**
 * Writes `<slug>/font.css` for every family in `outDir` (URLs under `base`, else relative)
 * and, with `zips`, `<slug>/<slug>-<face>.zip` per face. Returns the number of files written.
 */
function writeFamilyFiles(outDir: string, base: string | undefined, zips: boolean): number {
  const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8')) as {
    families: Record<string, { slug: string }>
  }
  let count = 0
  for (const [family, { slug }] of Object.entries(manifest.families)) {
    const dir = join(outDir, slug)
    const faces = JSON.parse(readFileSync(join(dir, 'faces.json'), 'utf8')) as HostedFaces
    const downloads = zips ? faceZips(dir, family, faces) : new Map<string, Uint8Array>()
    writeFileSync(join(dir, 'font.css'), familyCss(family, faces, base && `${base}${slug}/`))
    count++
    for (const [key, zip] of downloads) {
      writeFileSync(join(dir, `${slug}-${key}.zip`), zip)
      count++
    }
  }
  return count
}

/** Copies the hosted fonts (`<slug>/<file>` and `manifest.json`) into `outDir`. Returns the number of files. */
function copyFontFiles(hosted: string, outDir: string): number {
  rmSync(outDir, { recursive: true, force: true })
  cpSync(hosted, outDir, { recursive: true })
  return readdirSync(outDir, { recursive: true, withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  ).length
}

/**
 * The main site's `fonts/` folder: the hosted fonts and each family's `font.css` with
 * relative URLs. Returns the number of files.
 */
export function writeFontFiles(hosted: string, outDir: string): number {
  return copyFontFiles(hosted, outDir) + writeFamilyFiles(outDir, undefined, false)
}

/**
 * The font site at `base`: the font files, each family's `font.css` with absolute URLs on
 * the site and a `<slug>-<face>.zip` per face, and public headers. Returns the number of files.
 */
export function writeFontSite(hosted: string, outDir: string, base: string): number {
  const files = copyFontFiles(hosted, outDir) + writeFamilyFiles(outDir, base, true)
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
