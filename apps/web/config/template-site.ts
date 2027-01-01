// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { readFamilies } from '@gladoffice/templates/build-translations'
import { altReader, describeTemplate } from '@gladoffice/templates/picture-alts'
import { buildSearchIndexFiles } from '@gladoffice/templates/search-index'
import { TEMPLATE_FOLDER, templateShardOf, templateShards } from '@gladoffice/templates/shards'
import { PUBLIC_SITE_HEADERS } from './static-headers'

/**
 * The template site (docs/spec/architecture.md, Templates): the template shards and
 * its pictures (or, with picture sites, without them), served from a subdomain of our own domain so the main site stays
 * under the host's file limit. Public data: any page may read it (CORS), and the
 * main site's COEP accepts it, and so do pages of other sites and no-cors loads such as a
 * CSS background picture (CORP cross-origin since 2026-11-06, as on the font site;
 * PUBLIC_SITE_HEADERS).
 */

/** `url` with exactly one trailing slash, so relative names resolve under it. */
export function templateSiteBase(url: string): string {
  return new URL(url).href.replace(/\/*$/, '/')
}

/**
 * A template as a reader gets it: without the source hashes of its `i18n` entries, which
 * are for translators (docs/spec/template-semantics.md, Translations, Source hashes), and with
 * the texts of its pictures (docs/spec/document-accessibility.md, Part G).
 */
function servedTemplate(text: string, alts: ReturnType<typeof altReader>): unknown {
  const json = JSON.parse(text) as Parameters<typeof describeTemplate>[0] & {
    i18n?: Record<string, { source?: unknown }>
  }
  for (const entry of Object.values(json.i18n ?? {})) delete entry.source
  describeTemplate(json, alts, readFamilies())
  return json
}

/**
 * Writes every template into its shard, `template/<xxx>.json` (docs/spec/architecture.md,
 * Templates, Template shards): every one of the fixed set, an empty one as `{}`, so a new
 * template adds no file. One shard at a time, so the build never holds the whole library.
 * Returns the number of files.
 */
function writeTemplateShards(templates: string, outDir: string): number {
  const ids = new Map<string, string[]>()
  for (const name of readdirSync(templates))
    if (name.endsWith('.json')) {
      const id = name.slice(0, -'.json'.length)
      const shard = templateShardOf(id)
      if (!ids.has(shard)) ids.set(shard, [])
      ids.get(shard)!.push(id)
    }
  mkdirSync(resolve(outDir, TEMPLATE_FOLDER), { recursive: true })
  const shards = templateShards()
  const alts = altReader(resolve(templates, '..', 'src', 'library'))
  for (const shard of shards) {
    const entries = (ids.get(shard) ?? [])
      .sort()
      .map((id) => [
        id,
        servedTemplate(readFileSync(resolve(templates, `${id}.json`), 'utf8'), alts),
      ])
    writeFileSync(
      resolve(outDir, TEMPLATE_FOLDER, `${shard}.json`),
      JSON.stringify(Object.fromEntries(entries)),
    )
  }
  return shards.length
}

/**
 * Writes the template shards (`template/<xxx>.json`), `img/<name>` for every picture and
 * `img/thumb/<name>` for every thumbnail (unless
 * `pictures` is false: a picture site serves them; docs/spec/architecture.md, Pictures
 * site) and the translation shards (`translations/<lang>/<xx>.json`, built by the
 * translations plugin), the video templates' posters and clips (`motion/`, when the checkout
 * has them), the catalogue, search and picture index files into `outDir`: the
 * template site, or the main site's own `templates/` folder. Returns the number of files.
 */
export function writeTemplateFiles(
  templatesPackage: string,
  outDir: string,
  { pictures = true } = {},
): number {
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  let files = writeTemplateShards(resolve(templatesPackage, 'templates'), outDir)
  if (pictures) {
    // the pictures, and their thumbnails in img/thumb/ (architecture.md, Pictures site)
    const img = resolve(templatesPackage, 'assets', 'img')
    const to = resolve(outDir, 'img')
    // the offline thumbnails are for a picture site of their own only (writePictureSites)
    const offline = resolve(img, 'offline-thumb')
    cpSync(img, to, { recursive: true, filter: (from) => resolve(from) !== offline })
    for (const entry of readdirSync(to, { withFileTypes: true, recursive: true }))
      if (entry.isFile()) files++
  }
  const shards = resolve(templatesPackage, 'generated', 'translations')
  if (existsSync(shards))
    for (const lang of readdirSync(shards)) {
      mkdirSync(resolve(outDir, 'translations', lang), { recursive: true })
      for (const name of readdirSync(resolve(shards, lang))) {
        cpSync(resolve(shards, lang, name), resolve(outDir, 'translations', lang, name))
        files++
      }
    }
  // the video templates' posters and clips, when this checkout has them (architecture.md,
  // Templates, Motion previews)
  const motion = resolve(templatesPackage, 'assets', 'motion')
  if (existsSync(motion)) {
    cpSync(motion, resolve(outDir, 'motion'), { recursive: true })
    files += readdirSync(motion).length
  }
  for (const [folder, to] of [
    ['catalog', 'catalog'],
    ['search', 'search'],
    ['library', libraryFolder(templatesPackage)],
  ] as const) {
    mkdirSync(resolve(outDir, to), { recursive: true })
    for (const name of readdirSync(resolve(templatesPackage, 'src', folder))) {
      cpSync(resolve(templatesPackage, 'src', folder, name), resolve(outDir, to, name))
      files++
    }
  }
  // the picture index's head, unversioned, names its folder: a client of any release reads
  // the site's head and then that head's own files
  const library = libraryFolder(templatesPackage)
  const headFile = resolve(templatesPackage, 'src', 'library', 'index.json')
  if (existsSync(headFile)) {
    const head = JSON.parse(readFileSync(headFile, 'utf8')) as Record<string, unknown>
    writeFileSync(
      resolve(outDir, 'library', 'index.json'),
      JSON.stringify({ ...head, rev: library.split('/')[1] }),
    )
    files++
  }
  for (const [name, bytes] of buildSearchIndexFiles(resolve(templatesPackage, 'src'))) {
    writeFileSync(resolve(outDir, 'search', name), bytes)
    files++
  }
  return files
}

/**
 * The picture index's folder in the template files, `library/<hash>/`, named by the content of
 * its files (docs/spec/architecture.md, Templates): its rows point into the head's tables by
 * position, so a page reads a head's files from the folder that head names, never a head a
 * cache kept from one release with a shard of the next.
 */
export function libraryFolder(templatesPackage: string): string {
  const dir = resolve(templatesPackage, 'src', 'library')
  const hash = createHash('sha256')
  for (const name of readdirSync(dir).sort())
    hash
      .update(name)
      .update('\0')
      .update(readFileSync(resolve(dir, name)))
  return `library/${hash.digest('hex').slice(0, 12)}/`
}

/** Whether the checkout has the video templates' motion previews (any poster in `assets/motion/`). */
export function hasMotionPreviews(templatesPackage: string): boolean {
  const motion = resolve(templatesPackage, 'assets', 'motion')
  return existsSync(motion) && readdirSync(motion).some((name) => name.endsWith('.webp'))
}

/** The template site: the template files and public headers. Returns the number of files. */
export function writeTemplateSite(
  templatesPackage: string,
  outDir: string,
  options: { pictures?: boolean } = {},
): number {
  const files = writeTemplateFiles(templatesPackage, outDir, options)
  writeFileSync(resolve(outDir, '_headers'), PUBLIC_SITE_HEADERS)
  return files + 1
}

/**
 * The main site's headers with a site of ours (the template site, the music library)
 * allowed as a fetch source, once: `connect-src` names every origin the app fetches from.
 */
export function allowSiteFetch(headers: string, base: string): string {
  const origin = new URL(base).origin
  const match = /connect-src ([^;\n]*)/.exec(headers)
  if (!match) throw new Error('The main _headers has no connect-src to extend.')
  if (match[1]!.split(/\s+/).includes(origin)) return headers
  return headers.replace(match[0], `${match[0]} ${origin}`)
}

/**
 * The main site's headers with the template site allowed as an image source, or with
 * `directive` `media-src` as a media source (the video cards' clips).
 */
export function allowTemplateImages(headers: string, base: string, directive = 'img-src'): string {
  const origin = new URL(base).origin
  const next = headers.replace(new RegExp(`(${directive} [^;]*)`), `$1 ${origin}`)
  if (next === headers) throw new Error(`The main _headers has no ${directive} to extend.`)
  return next
}
