// SPDX-License-Identifier: Apache-2.0
// A website's settings (docs/spec/editors/website-app.md, Website settings): the site's
// title, description, share picture, favicon and language, kept in the .glad and written into
// the exported site's <head>. Pure: no browser global.
import { escapeMarkup } from '@gladoffice/platform/escape'
import { cleanPublished, type PublishedSites } from '@gladoffice/platform/site-place'

export interface SiteSettings {
  /** the site's name; absent: the document's name */
  title?: string
  /** one or two sentences for search results and link previews */
  description?: string
  /** the picture a shared link shows (og:image), a data URL; absent: the first page's top */
  shareImage?: string
  /** the browser tab's icon, a data URL (PNG, SVG, ICO, WebP, JPEG or GIF) */
  favicon?: string
  /** the language of the text (a BCP 47 tag such as en or pt-BR); absent: detected */
  lang?: string
  /** where the site is published (https://example.com/ or a folder of it); set, the head's
   * links are absolute and it gets og:url and a canonical link; absent: relative links */
  url?: string
  /** where the site's forms send what a visitor fills in; absent: nothing is sent */
  form?: SiteForm
  /** the standard pages that are on (website-app.md, Standard pages); absent: both off */
  standardPages?: StandardPages
  /** where it was last published, by target (docs/spec/publish-site.md, 4); never a token */
  publish?: PublishedSites
}

/** a post's metadata (docs/spec/template-semantics.md, Semantic websites, New fields) */
export interface PagePost {
  /** the publication day, ISO 8601 (2026-11-27) */
  date: string
  author?: string
  category?: string
  tags?: string[]
  /** a sentence or two for lists and feeds; absent: the start of the body */
  excerpt?: string
  /** a draft is left out of exports */
  draft?: boolean
  /** its address `blog/<slug>/`, set once at the first export (post-names.ts); '': from its title
   * then; absent: a document from before the field, which keeps the address it had */
  slug?: string
}

/** the two switches: Article & text pages, List pages (blog, categories, tags) */
export interface StandardPages {
  article?: true
  lists?: true
}

/** a form's destination (website-app.md, Form submission): an https/http address or mailto: */
export interface SiteForm {
  action: string
  /** absent: post; a mailto: address always posts (as text) */
  method?: 'post' | 'get'
}

/** what keeps them: the document */
export interface SiteDoc {
  /** a website's settings (website-app.md, Website settings) */
  site?: SiteSettings
}

export const SITE_TITLE_MAX = 120
export const SITE_DESCRIPTION_MAX = 300
const PICTURE = /^data:image\/(png|jpeg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i
const LANG = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i

const text = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : undefined

/** settings from a file or an op: each field well-formed or gone; undefined when none is left */
export function cleanSite(raw: unknown): SiteSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const out: SiteSettings = {}
  const title = text(r.title, SITE_TITLE_MAX)
  const description = text(r.description, SITE_DESCRIPTION_MAX)
  if (title) out.title = title
  if (description) out.description = description
  for (const key of ['shareImage', 'favicon'] as const) {
    const v = r[key]
    if (typeof v === 'string' && PICTURE.test(v)) out[key] = v
  }
  if (typeof r.lang === 'string' && LANG.test(r.lang)) out.lang = r.lang
  const url = typeof r.url === 'string' ? siteAddress(r.url) : null
  if (url) out.url = url
  const form = cleanForm(r.form)
  if (form) out.form = form
  const sp = r.standardPages as Record<string, unknown> | undefined
  if (sp && typeof sp === 'object') {
    const on: StandardPages = {}
    if (sp.article === true) on.article = true
    if (sp.lists === true) on.lists = true
    if (on.article || on.lists) out.standardPages = on
  }
  const publish = cleanPublished(r.publish)
  if (publish) out.publish = publish
  return Object.keys(out).length ? out : undefined
}

/**
 * `text` as the site's address: an absolute http(s) URL without user name, password, query or
 * fragment, ending in a slash (https://example.com/, https://example.com/bakery/); else null
 */
export function siteAddress(text: string): string | null {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password)
    return null
  if (url.search || url.hash) return null
  return url.origin + url.pathname.replace(/\/*$/, '/')
}

/** a form's destination: an absolute http(s) address (no credentials) or a mailto: address */
export function cleanForm(raw: unknown): SiteForm | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { action, method } = raw as Record<string, unknown>
  if (typeof action !== 'string') return undefined
  const href = formAddress(action)
  if (!href) return undefined
  const own = method === 'get' && !href.startsWith('mailto:') ? 'get' : undefined
  return { action: href, ...(own ? { method: own } : {}) }
}

/** `text` as a form's address (http, https or mailto, normalized), or null */
function formAddress(text: string): string | null {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }
  if (url.protocol === 'mailto:') return url.pathname.includes('@') ? url.href : null
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  return url.href
}

/**
 * The exported pages' CSP `form-action` (owner, 2026-11-19): with an address set, the site
 * itself and https (where form services redirect after the post), the address's own origin
 * when it is http, and `mailto:` for a mail address; without one, nothing at all.
 */
export function formActionPolicy(form: SiteForm | undefined): string {
  if (!form) return "form-action 'none'"
  if (form.action.startsWith('mailto:')) return "form-action 'self' https: mailto:"
  const url = new URL(form.action)
  return `form-action 'self' https:${url.protocol === 'http:' ? ` ${url.origin}` : ''}`
}

/** `doc`'s settings as `cleanSite` keeps them, or none */
export function keepSite(doc: SiteDoc): void {
  const site = cleanSite(doc.site)
  if (site) doc.site = site
  else delete doc.site
}

const EXT: Record<string, string> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
  gif: 'gif',
  'svg+xml': 'svg',
  'x-icon': 'ico',
  'vnd.microsoft.icon': 'ico',
}

/** a picture's file name in the export: `stem` and its type's extension */
export function siteFileName(stem: string, dataUrl: string): string {
  const type = PICTURE.exec(dataUrl)?.[1]?.toLowerCase() ?? 'png'
  return `${stem}.${EXT[type] ?? 'png'}`
}

/** a page's title: "<page> – <site>", or the site's alone */
export const sitePageTitle = (site: string, page?: string): string =>
  page && page !== site ? `${page} – ${site}` : site

/**
 * The <head> tags after <title>: description, Open Graph, Twitter card and favicon. `files`
 * are the exported pictures' paths; no keywords, canonical address or analytics.
 */
export function siteHeadTags(
  site: SiteSettings,
  title: string,
  pictures: { share?: string; favicon?: string },
  /** the page's file in the export (index.html: the site's address itself) */
  page = 'index.html',
  /** a post's metadata: the page is an Open Graph article with its day */
  post?: PagePost,
): string {
  // with the site's address the links are absolute, and the page names its own address
  const at = (path: string) => (site.url ? new URL(path, site.url).href : path)
  const files = {
    ...(pictures.share ? { share: at(pictures.share) } : {}),
    ...(pictures.favicon ? { favicon: at(pictures.favicon) } : {}),
  }
  const own = site.url && (page === 'index.html' ? site.url : at(page))
  // forms post only where the user said (website-app.md, Form submission)
  const tags: string[] = [
    `<meta http-equiv="Content-Security-Policy" content="${escapeMarkup(formActionPolicy(site.form))}">`,
  ]
  const meta = (attr: 'name' | 'property', key: string, value: string) =>
    tags.push(`<meta ${attr}="${key}" content="${escapeMarkup(value)}">`)
  if (site.description) meta('name', 'description', site.description)
  meta('property', 'og:type', post ? 'article' : 'website')
  if (post) meta('property', 'article:published_time', post.date)
  meta('property', 'og:title', title)
  if (site.description) meta('property', 'og:description', site.description)
  if (files.share) meta('property', 'og:image', files.share)
  meta('name', 'twitter:card', files.share ? 'summary_large_image' : 'summary')
  if (own) meta('property', 'og:url', own)
  if (files.favicon) tags.push(`<link rel="icon" href="${escapeMarkup(files.favicon)}">`)
  if (own) tags.push(`<link rel="canonical" href="${escapeMarkup(own)}">`)
  return tags.join('\n')
}
