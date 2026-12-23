// SPDX-License-Identifier: Apache-2.0
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { zipSync, type Zippable } from 'fflate'
import { faceKey, fontFaceRule } from '../../../packages/fonts/src/face-rule'
import type { HostedFaces } from '../../../packages/fonts/src/hosted'
import { fontSite } from '../../../packages/fonts/src/sites.mjs'
import { NO_ERROR_REPORTS } from './static-headers'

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
export const FONT_SITE_HEADERS = `# SPDX-License-Identifier: Apache-2.0
/*
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: cross-origin
  X-Content-Type-Options: nosniff
${NO_ERROR_REPORTS}/*.woff2
  Cache-Control: public, max-age=31536000, immutable
/*.json
  Cache-Control: no-cache
/*.css
  Cache-Control: no-cache
/*.zip
  Cache-Control: no-cache
`

/**
 * zip entries carry this date, so the same files make the same zip: local midnight, as a zip
 * holds local time and a UTC date gave other bytes in another time zone
 */
const ZIP_DATE = new Date(2026, 0, 1)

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

type Families = Record<string, { slug: string }>

const familiesOf = (manifest: string): Families =>
  (JSON.parse(readFileSync(manifest, 'utf8')) as { families: Families }).families

/**
 * Writes `<slug>/font.css` for every family of `families` in `outDir` (URLs under `base`,
 * else relative) and, with `zips`, `<slug>/<slug>-<face>.zip` per face. Returns the number of
 * files written.
 */
function writeFamilyFiles(
  outDir: string,
  families: Families,
  base: string | undefined,
  zips: boolean,
): number {
  let count = 0
  for (const [family, { slug }] of Object.entries(families)) {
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

/** The number of files under `dir`. */
const filesUnder = (dir: string): number =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .length

/**
 * The main site's `fonts/` folder: the hosted fonts and each family's `font.css` with
 * relative URLs, every font site's families together. Returns the number of files.
 */
export function writeFontFiles(hosted: string, outDir: string): number {
  rmSync(outDir, { recursive: true, force: true })
  cpSync(hosted, outDir, { recursive: true })
  return (
    filesUnder(outDir) +
    writeFamilyFiles(outDir, familiesOf(join(outDir, 'manifest.json')), undefined, false)
  )
}

/**
 * The font sites at `bases`, in order, written to `outDirs`: each family on the site its slug
 * gives (`fontSite`) with its `font.css` (absolute URLs on that site) and a
 * `<slug>-<face>.zip` per face; `manifest.json` on site 0; public headers on every site.
 * Fails on a family whose site is not listed. Returns the number of files of each site.
 */
export function writeFontSites(hosted: string, outDirs: string[], bases: string[]): number[] {
  const families = familiesOf(join(hosted, 'manifest.json'))
  for (const { slug } of Object.values(families))
    if (fontSite(slug) >= outDirs.length)
      throw new Error(
        `Font ${slug} belongs on font site ${fontSite(slug)}, which GLADOFFICE_FONTS_URL does not list.`,
      )
  return outDirs.map((outDir, n) => {
    rmSync(outDir, { recursive: true, force: true })
    mkdirSync(outDir, { recursive: true })
    const own = Object.fromEntries(
      Object.entries(families).filter(([, { slug }]) => fontSite(slug) === n),
    )
    for (const { slug } of Object.values(own))
      cpSync(join(hosted, slug), join(outDir, slug), { recursive: true })
    if (n === 0) cpSync(join(hosted, 'manifest.json'), join(outDir, 'manifest.json'))
    const files = filesUnder(outDir) + writeFamilyFiles(outDir, own, bases[n], true)
    writeFileSync(resolve(outDir, '_headers'), FONT_SITE_HEADERS)
    return files + 1
  })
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
