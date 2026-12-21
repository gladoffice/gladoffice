// SPDX-License-Identifier: Apache-2.0
// The live preview's copy in preview/ (docs/spec/styles-site.md, The preview bar): the
// export's own scheme toggle hidden, and a listener that takes the scheme from the page's
// bar. The frame is sandboxed without allow-same-origin, so the page can only post to it.
// Also the preview's languages and where each copy lives (Languages of the preview).
import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { templateLanguages } from '@gladoffice/templates/translations-core'
import { NO_ERROR_REPORTS } from '@gladoffice/web/config/static-headers.ts'

/** sets the export's own `data-theme` from `{ type: 'gladoffice-scheme', scheme }` sent by the parent */
const PREVIEW_SCHEME = `(function(){var r=document.documentElement;addEventListener('message',function(e){var d=e.data;if(e.source!==parent||!d||d.type!=='gladoffice-scheme')return;if(d.scheme==='light'||d.scheme==='dark')r.setAttribute('data-theme',d.scheme)})})()`

const INJECT = `<style data-preview-bar>.gc-scheme-row,.gc-scheme{display:none!important}</style><script data-preview-bar>${PREVIEW_SCHEME}</script>`

/**
 * The exported website with the bar's listener first in its <head>; once only.
 * @param {string} html
 * @returns {string}
 */
export function withPreviewBar(html) {
  if (html.includes('<script data-preview-bar>')) return html
  const head = /<head\b[^>]*>/i.exec(html)
  if (!head) throw new Error('the preview has no <head>')
  const at = head.index + head[0].length
  return html.slice(0, at) + INJECT + html.slice(at)
}

/**
 * The languages a template's live preview is rendered in (Languages of the preview): its
 * own (the catalogue's `lang`, `und` when undetermined), then the translations the
 * catalogue lists in the app's reader languages, in their order.
 * @param {{ lang?: string, tr?: string[] }} meta
 * @returns {string[]}
 */
export function previewLangs(meta) {
  const langs = templateLanguages(meta)
  return meta.lang && meta.lang !== 'und' ? langs : ['und', ...langs]
}

/**
 * The language a page shows first: its own when the preview has it, else the template's own
 * text (the first of `langs`), which is what Use opens in the app in the page's language.
 * @param {string[]} langs
 * @param {string} pageLang
 */
export function defaultPreviewLang(langs, pageLang) {
  return langs.includes(pageLang) ? pageLang : langs[0]
}

/** The render of `id` in `lang` in the render cache. */
export const previewCacheFile = (cache, id, lang) => join(cache, 'previews', id, lang, 'index.html')

/** The site the previews are served from (GLADOFFICE_STYLES_PREVIEWS_URL), when set. */
export const PREVIEW_SITE_DIR = 'dist-styles-preview'

/**
 * Where the build writes the preview of `id` in `lang`: on the preview site's folder when
 * there is one, else in the style site's own `preview/`.
 * @param {string} repo
 * @param {string | undefined} site
 */
export const previewOutFile = (repo, site, lang, id) =>
  site
    ? join(repo, PREVIEW_SITE_DIR, lang, `${id}.html`)
    : join(repo, 'dist-styles', 'styles', 'preview', lang, `${id}.html`)

/** The address a page's frame loads. */
export function previewSrc(site, lang, id) {
  const base = site ? (site.endsWith('/') ? site : `${site}/`) : '/styles/preview/'
  return `${base}${lang}/${id}.html`
}

/**
 * A cache from before per-language previews (`previews/<id>/index.html`, job key
 * `preview:<id>`) moved into the folder of the template's own language, keeping its hash
 * (the original's hash is the template's alone). Returns how many moved.
 * @param {string} cache
 * @param {Record<string, string>} manifest
 * @param {(id: string) => string | undefined} originalOf
 */
export function migratePreviewCache(cache, manifest, originalOf) {
  const dir = join(cache, 'previews')
  if (!existsSync(dir)) return 0
  let moved = 0
  for (const id of readdirSync(dir)) {
    const old = join(dir, id, 'index.html')
    const lang = existsSync(old) ? originalOf(id) : undefined
    if (!lang) continue
    const next = previewCacheFile(cache, id, lang)
    mkdirSync(dirname(next), { recursive: true })
    renameSync(old, next)
    if (manifest[`preview:${id}`] !== undefined) {
      manifest[`preview:${id}:${lang}`] = manifest[`preview:${id}`]
      delete manifest[`preview:${id}`]
    }
    moved++
  }
  return moved
}

/**
 * The previews' Content-Security-Policy: their own inline code, pictures and fonts from our
 * sites, framed only by `ancestors` (the style site; 'self' when served by it).
 * @param {{ pictureOrigins: string[], fontOrigins: string[], ancestors: string[] }} o
 */
export function previewCsp({ pictureOrigins, fontOrigins, ancestors }) {
  const list = (items) => items.map((i) => ` ${i}`).join('')
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    `img-src 'self' data: blob:${list(pictureOrigins)}`,
    `media-src 'self' data: blob:${list(pictureOrigins)}`,
    `font-src 'self' data:${list(fontOrigins)}`,
    `frame-ancestors ${ancestors.length ? ancestors.join(' ') : "'self'"}`,
  ].join('; ')
}

/** The preview site's `_headers`: the previews' policy on every file. */
export const previewSiteHeaders = (csp) =>
  [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  Cache-Control: no-cache',
    NO_ERROR_REPORTS,
  ].join('\n')
