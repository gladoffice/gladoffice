// SPDX-License-Identifier: Apache-2.0
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The template site (docs/spec/architecture.md, Templates): every template JSON and
 * its pictures (or, with picture sites, without them), served from a subdomain of our own domain so the main site stays
 * under the host's file limit. Public data: any page may read it (CORS), and the
 * main site's COEP accepts it (CORP same-site).
 */
export const TEMPLATE_SITE_HEADERS = `# SPDX-License-Identifier: Apache-2.0
/*
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: same-site
  X-Content-Type-Options: nosniff
  Cache-Control: no-cache
`

/** `url` with exactly one trailing slash, so relative names resolve under it. */
export function templateSiteBase(url: string): string {
  return new URL(url).href.replace(/\/*$/, '/')
}

/**
 * Writes `<id>.json` for every template, `img/<name>` for every picture and
 * `img/thumb/<name>` for every thumbnail (unless
 * `pictures` is false: a picture site serves them; docs/spec/architecture.md, Pictures
 * site) and the translation shards (`translations/<lang>/<xx>.json`, built by the
 * translations plugin), the catalogue, search, layout and picture index files into `outDir`: the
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
      cpSync(resolve(templatesPackage, 'templates', name), resolve(outDir, name))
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
  for (const folder of ['catalog', 'search', 'layout', 'library']) {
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

/** The main site's headers with the template site allowed as an image source. */
export function allowTemplateImages(headers: string, base: string): string {
  const origin = new URL(base).origin
  const next = headers.replace(/(img-src [^;]*)/, `$1 ${origin}`)
  if (next === headers) throw new Error('The main _headers has no img-src to extend.')
  return next
}
