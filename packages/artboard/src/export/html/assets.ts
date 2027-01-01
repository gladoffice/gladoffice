// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import type { ArtboardDocument, CanvasElement } from '../../types'
// Page.generated (a generated standard page's path, in memory) is declared there
import type {} from '../../site/standard'
import { fromBase64 } from '@gladoffice/platform/base64'
import { safeFlyThroughSvg } from '../../fly-through/sanitize'
import { plainCopy } from '../../utils/plain-copy'
import { livingMasks } from './living'

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/ogg': 'ogv',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/ogg': 'ogg',
  'audio/webm': 'weba',
  'audio/flac': 'flac',
}

/** a file extension for a picture, video or sound's MIME type (`bin` for any other) */
export const fileExt = (mime: string): string => EXT[mime.toLowerCase()] ?? 'bin'

/** bytes and mime type of a data URL, or null when it isn't one */
export function decodeDataUrl(url: string): { mime: string; bytes: Uint8Array } | null {
  const m = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(url)
  if (!m) return null
  const mime = m[1] || 'text/plain'
  if (/;base64/i.test(m[2])) {
    return { mime, bytes: fromBase64(m[3]) }
  }
  return { mime, bytes: new TextEncoder().encode(decodeURIComponent(m[3])) }
}

/**
 * Whether an SVG runs nothing and reaches nothing even opened by its own address, in the
 * site's origin (docs/spec/editors/design.md, HTML export formats): the fly-through's gate,
 * and none of what slips past a string test (a character reference spelling `javascript:`,
 * `<set>` or `<animate>` rewriting a link, an XSLT stylesheet, HTML elements, an element
 * behind any namespace prefix, which may hold a dot).
 */
const inertSvg = (svg: string): boolean =>
  safeFlyThroughSvg(svg) &&
  !/&#|<\?xml-stylesheet|\/1999\/xhtml|<\s*(?:[^\s<>/:]+:)?(?:script|foreignObject|iframe|object|embed|set|animate)\b/i.test(
    svg,
  )

/**
 * Moves every embedded (data URL) picture, video, audio clip and clip poster into its own
 * file: `assets/1.png`, … The same file used several times is stored once. Returns a copy
 * of the document pointing at those files; web (https) addresses are left as they are.
 * `fileFor` names the file of a data URL it moved (any other URL comes back as it is).
 */
export function extractAssets(doc: ArtboardDocument): {
  doc: ArtboardDocument
  files: Map<string, Uint8Array>
  fileFor: (url: string) => string
} {
  const out = plainCopy(doc)
  const files = new Map<string, Uint8Array>()
  const byUrl = new Map<string, string>()
  /** the file a data URL is stored in (the URL itself when it is not one) */
  const file = (url: string): string => {
    if (!url.startsWith('data:')) return url
    let path = byUrl.get(url)
    if (!path) {
      const data = decodeDataUrl(url)
      if (!data) return url
      // any other SVG stays a data URL in its <img>, where it runs no script
      if (
        data.mime.toLowerCase() === 'image/svg+xml' &&
        !inertSvg(new TextDecoder().decode(data.bytes))
      )
        return url
      path = `assets/${byUrl.size + 1}.${fileExt(data.mime)}`
      byUrl.set(url, path)
      files.set(path, data.bytes)
    }
    return path
  }
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'group') visit(el.children)
      if (el.type === 'image') el.src = file(el.src)
      // the masks stay in the model as they are; the page's markup names the file (living.ts)
      const masks = livingMasks(el)
      if (masks) file(masks)
      if (el.type === 'media') {
        el.src = file(el.src)
        if (el.poster) el.poster = file(el.poster)
      }
      // a 3D model is its poster on a website; the GLB is not written (scene3d-embed.md)
      if ((el.type === 'model3d' || el.type === 'lightfield' || el.type === 'unknown') && el.poster)
        el.poster = file(el.poster)
    }
  }
  for (const page of out.pages) visit(page.elements)
  return { doc: out, files, fileFor: (url) => byUrl.get(url) ?? url }
}

/** a file-name-safe ASCII stem: accents dropped, anything else non-alphanumeric removed */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return reservedName(slug)
}

/** Windows has no file of these names */
export const reservedName = (slug: string): string =>
  /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug) ? `${slug}-page` : slug

/** Reserve a slug, adding a numeric suffix if it is already taken. */
export function uniqueSlug(base: string, used: Set<string>): string {
  let slug = base
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`
  used.add(slug)
  return slug
}

const SITE_RESERVED = new Set(['blog', 'category', 'tag', '404'])

/**
 * A post's slug in `blog/<slug>/`: an all-digit one gets `post-`, since `blog/2/` is the
 * list's second page (the HTML and Astro exports share this rule; website-app.md).
 */
export const postSlug = (slug: string): string => (/^\d+$/.test(slug) ? `post-${slug}` : slug)

/**
 * What an unnamed page is called where the design links to it: the text of the first link to
 * it, in page and paint order (a nav label), when that is short enough to be a name. Pages
 * written by `design write` carry no name (website-app.md, Exports).
 */
function linkLabels(pages: Pick<ArtboardDocument, 'pages'>['pages']): Map<string, string> {
  const labels = new Map<string, string>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      const to = el.link && 'page' in el.link ? el.link.page : undefined
      const text = el.type === 'text' ? el.text.trim() : ''
      if (to && text && text.length <= 32 && !labels.has(to)) labels.set(to, text)
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const page of pages) walk(page.elements)
  return labels
}

/** Export paths without `.html`. Sites give posts and generated pages their own folders. */
export function pageSlugs(
  doc: Pick<ArtboardDocument, 'pages'>,
  { firstIsIndex = true, site = false }: { firstIsIndex?: boolean; site?: boolean } = {},
): string[] {
  const used = new Set<string>()
  let labels: Map<string, string> | undefined
  // Pagination and posts share the blog folder.
  const posts = new Set<string>()
  if (site)
    for (const page of doc.pages) {
      const slug = page.post?.slug ?? /^blog\/([^/]+)$/.exec(page.generated ?? '')?.[1]
      if (slug) posts.add(slug)
    }
  return doc.pages.map((page, i) => {
    if (i === 0 && firstIsIndex) return uniqueSlug('index', used)
    if (site && page.generated) return page.generated === '404' ? '404' : `${page.generated}/index`
    if (site && page.role === 'article' && page.post?.slug) return `blog/${page.post.slug}/index`
    // each slugified in turn: a CJK or Arabic name or label has no ASCII slug, its role does
    const base =
      slugify(page.name ?? '') ||
      slugify((labels ??= linkLabels(doc.pages)).get(page.id) ?? '') ||
      slugify(page.role ?? '') ||
      `page-${i + 1}`
    if (site) {
      if (page.role === 'article' && page.post)
        return `blog/${uniqueSlug(postSlug(base), posts)}/index`
      // the site's one page not found (a generated one is only written when there is none)
      if (page.role === 'not-found' && !used.has('404')) return uniqueSlug('404', used)
      if (SITE_RESERVED.has(base)) return uniqueSlug(`${base}-page`, used)
    }
    return uniqueSlug(base, used)
  })
}
