// SPDX-License-Identifier: Apache-2.0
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

/**
 * The template site (docs/spec/architecture.md, Templates): every template JSON and
 * its pictures (or, with picture sites, without them), served from a subdomain of our own domain so the main site stays
 * under the host's file limit. Public data: any page may read it (CORS), and the
 * main site's COEP accepts it, and so do pages of other sites and no-cors loads such as a
 * CSS background picture (CORP cross-origin since 2026-11-06, as on the font site).
 */
const TEMPLATE_SITE_HEADERS = `# SPDX-License-Identifier: Apache-2.0
/*
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: cross-origin
  X-Content-Type-Options: nosniff
  Cache-Control: no-cache
`

/** `url` with exactly one trailing slash, so relative names resolve under it. */
export function templateSiteBase(url: string): string {
  return new URL(url).href.replace(/\/*$/, '/')
}

/** An `i18n.<lang>.source` member: one line of 8-hex hashes of name, description and tags. */
const I18N_SOURCE =
  /"source":\s*\{"(?:name|description|tags)":"[0-9a-f]{8}"(?:,"(?:name|description|tags)":"[0-9a-f]{8}")*\}/

/** The same member with the comma that joins it to its neighbour (before it, or after it). */
const I18N_SOURCE_MEMBER = new RegExp(`,\\s*${I18N_SOURCE.source}|${I18N_SOURCE.source},\\s*`, 'g')

/**
 * A template file as a reader gets it: without the source hashes of its `i18n` entries,
 * which are for translators (docs/spec/template-semantics.md, Translations, Source
 * hashes). The members are cut out of the text, every other byte kept, when that is proved
 * to leave exactly the template without them; else it is written again with its own indent.
 */
function servedTemplate(text: string): string {
  if (!I18N_SOURCE.test(text)) return text
  const json = JSON.parse(text) as { i18n?: Record<string, { source?: unknown }> }
  for (const entry of Object.values(json.i18n ?? {})) delete entry.source
  const want = JSON.stringify(json)
  const cut = text.replace(I18N_SOURCE_MEMBER, '')
  try {
    if (JSON.stringify(JSON.parse(cut)) === want) return cut
  } catch {
    // a cut that broke the JSON: written again below
  }
  const indent = /^\{\r?\n( +)"/.exec(text)?.[1]?.length ?? 0
  return JSON.stringify(json, null, indent) + (text.endsWith('\n') ? '\n' : '')
}

/**
 * Writes `<id>.json` for every template, `img/<name>` for every picture and
 * `img/thumb/<name>` for every thumbnail (unless
 * `pictures` is false: a picture site serves them; docs/spec/architecture.md, Pictures
 * site) and the translation shards (`translations/<lang>/<xx>.json`, built by the
 * translations plugin), the catalogue, search and picture index files into `outDir`: the
 * template site, or the main site's own `templates/` folder. Returns the number of files.
 */
export function writeTemplateFiles(
  templatesPackage: string,
  outDir: string,
  { pictures = true } = {},
): number {
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  let files = 0
  for (const name of readdirSync(resolve(templatesPackage, 'templates')))
    if (name.endsWith('.json')) {
      const text = readFileSync(resolve(templatesPackage, 'templates', name), 'utf8')
      writeFileSync(resolve(outDir, name), servedTemplate(text))
      files++
    }
  if (pictures) {
    // the pictures, and their thumbnails in img/thumb/ (architecture.md, Pictures site)
    const img = resolve(templatesPackage, 'assets', 'img')
    mkdirSync(resolve(outDir, 'img'))
    cpSync(img, resolve(outDir, 'img'), { recursive: true })
    for (const entry of readdirSync(img, { withFileTypes: true, recursive: true }))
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
  for (const folder of ['catalog', 'search', 'library']) {
    mkdirSync(resolve(outDir, folder), { recursive: true })
    for (const name of readdirSync(resolve(templatesPackage, 'src', folder))) {
      cpSync(resolve(templatesPackage, 'src', folder, name), resolve(outDir, folder, name))
      files++
    }
  }
  return files
}

/** The template site: the template files and public headers. Returns the number of files. */
export function writeTemplateSite(
  templatesPackage: string,
  outDir: string,
  options: { pictures?: boolean } = {},
): number {
  const files = writeTemplateFiles(templatesPackage, outDir, options)
  writeFileSync(resolve(outDir, '_headers'), TEMPLATE_SITE_HEADERS)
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

/** The main site's headers with the template site allowed as an image source. */
export function allowTemplateImages(headers: string, base: string): string {
  const origin = new URL(base).origin
  const next = headers.replace(/(img-src [^;]*)/, `$1 ${origin}`)
  if (next === headers) throw new Error('The main _headers has no img-src to extend.')
  return next
}
