// SPDX-License-Identifier: Apache-2.0
// Embedded content: the embed code a platform gives (docs/spec/editors.md, Embeds).
// String work that needs no browser: the editor, the file reader, the exports and the
// agent's ops all check a code here.
import type { EmbedElement, TextElement } from '../types'
import { uid } from '../utils/id'
import { escapeMarkup } from '@gladoffice/platform/escape'

/** an embed code that passed the checks */
export interface ParsedEmbed {
  kind: EmbedElement['kind']
  /** the code kept: the iframe rebuilt from the attributes kept, or the snippet as pasted */
  code: string
  /** iframe: its https address */
  src?: string
  /** the site it comes from ("youtube.com"), or "" when a snippet names none */
  host: string
  title?: string
  /** iframe: the `allow` list */
  allow?: string
  allowFullscreen?: boolean
  /** width / height of the iframe's own size, when it gives both in pixels */
  aspect?: number
  /** the iframe's own size in pixels, where it gives one */
  width?: number
  height?: number
  /** the first web address in it: the iframe's, or a snippet's link or script */
  url?: string
}

/** why a code was refused */
export type EmbedError = 'empty' | 'url' | 'insecure' | 'unknown' | 'too-long'

/** the longest code taken (a snippet with its inline script; X's codes are ~1 KB) */
const EMBED_MAX_CODE = 20_000

const ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
}
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1))
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : whole
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })

/** the attributes of a start tag's inside (`<iframe …>`), names lower-cased */
function attributes(inside: string): Map<string, string> {
  const out = new Map<string, string>()
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  for (const m of inside.matchAll(re)) {
    const name = m[1]!.toLowerCase()
    if (!out.has(name)) out.set(name, decode(m[2] ?? m[3] ?? m[4] ?? ''))
  }
  return out
}

/** an https address (a scheme-relative `//host/…` is taken as https), or null */
function httpsUrl(raw: string | undefined): URL | null {
  if (!raw) return null
  const text = raw.trim().startsWith('//') ? `https:${raw.trim()}` : raw.trim()
  try {
    const url = new URL(text)
    return url.protocol === 'https:' && url.hostname ? url : null
  } catch {
    return null
  }
}

/** GladOffice's own sites: the app, its helper pages and the asset sites */
const OWN_SITE = /(^|\.)gladoffice\.com$/i

/**
 * Whether an address is one of the app's own pages: GladOffice's sites, or the origin the
 * app runs on (a self-hosted copy). Framed with the embed sandbox, which keeps the same
 * origin, such a page would share the editor's storage (docs/spec/architecture.md, Outside content).
 */
function isOwnPage(url: URL): boolean {
  if (OWN_SITE.test(url.hostname)) return true
  const origins = new Set<string>()
  // in a page: its origin and its top's (the file reader and the CLI have none)
  if (typeof location !== 'undefined')
    try {
      origins.add(location.origin)
      origins.add(globalThis.top!.location.origin)
    } catch {
      /* a top of another origin */
    }
  return origins.has(url.origin)
}

/** the site an address is on, without `www.` */
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

const pixels = (v: string | undefined): number | undefined => {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(px)?\s*$/i.exec(v ?? '')
  const n = m ? Number(m[1]) : NaN
  return n > 0 && n < 100_000 ? n : undefined
}

/** an `allow` list's tokens: feature names and their origins, nothing that ends the attribute */
const cleanAllow = (v: string) =>
  v
    .replace(/[^\w\s;:'*()./-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400)

/** a start tag's inside, with quoted values that may hold `>` */
const TAG_INSIDE = `(?:[^>"']|"[^"]*"|'[^']*')*`

const URL_IN_TEXT = /(?:https:)?\/\/[^\s"'<>`)]+/i

/**
 * Check a pasted embed code (docs/spec/editors.md, Embeds). An `<iframe>` keeps only the
 * iframe, rebuilt from its https address, size, title, `allow` and `allowfullscreen`;
 * everything around it (scripts too) is dropped. A code with a `<script>` and no iframe is
 * a snippet, kept as it is to run isolated in a frame of its own. Anything else, a plain
 * address, an http address, or an iframe of the app's own pages, is refused.
 */
export function parseEmbedCode(input: string): ParsedEmbed | { error: EmbedError } {
  const text = input.trim()
  if (!text) return { error: 'empty' }
  if (text.length > EMBED_MAX_CODE) return { error: 'too-long' }
  if (/^(?:https?:)?\/\/\S+$/i.test(text) || /^[\w.-]+\.[a-z]{2,}\/\S*$/i.test(text))
    return { error: 'url' }
  // comments first: a commented-out iframe is not the code
  const code = text.replace(/<!--[\s\S]*?-->/g, '')
  const iframe = new RegExp(`<iframe\\b(${TAG_INSIDE})>`, 'i').exec(code)
  if (iframe) {
    const attrs = attributes(iframe[1]!)
    const src = httpsUrl(attrs.get('src'))
    if (!src) return { error: 'insecure' }
    // the app's own pages are no embed: framed with the embed sandbox they share its origin
    if (isOwnPage(src)) return { error: 'unknown' }
    const width = pixels(attrs.get('width'))
    const height = pixels(attrs.get('height'))
    const title = attrs.get('title')?.trim().slice(0, 300) || undefined
    const allow = attrs.has('allow') ? cleanAllow(attrs.get('allow')!) || undefined : undefined
    const fullscreen =
      attrs.has('allowfullscreen') ||
      attrs.has('webkitallowfullscreen') ||
      attrs.has('mozallowfullscreen')
    const parts = [`<iframe src="${escapeMarkup(src.href)}"`]
    if (width) parts.push(`width="${width}"`)
    if (height) parts.push(`height="${height}"`)
    if (title) parts.push(`title="${escapeMarkup(title)}"`)
    if (allow) parts.push(`allow="${escapeMarkup(allow)}"`)
    if (fullscreen) parts.push('allowfullscreen')
    return {
      kind: 'iframe',
      code: `${parts.join(' ')}></iframe>`,
      src: src.href,
      host: hostOf(src.href),
      ...(title ? { title } : {}),
      ...(allow ? { allow } : {}),
      ...(fullscreen ? { allowFullscreen: true } : {}),
      ...(width && height ? { aspect: width / height } : {}),
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
      url: src.href,
    }
  }
  const scripts = [...code.matchAll(new RegExp(`<script\\b(${TAG_INSIDE})>`, 'gi'))]
  if (!scripts.length) return { error: 'unknown' }
  const sources = scripts.map((m) => attributes(m[1]!).get('src')).filter((s) => s !== undefined)
  // every script it loads is https: an http one would not load in an https page anyway
  if (sources.some((s) => !httpsUrl(s))) return { error: 'insecure' }
  const links = [...code.matchAll(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
    .map((m) => httpsUrl(decode(m[1] ?? m[2] ?? '')))
    .filter((u): u is URL => !!u)
  const loose = URL_IN_TEXT.exec(code)?.[0]
  const first = links[0] ?? httpsUrl(sources[0]) ?? httpsUrl(loose)
  const host = hostOf((httpsUrl(sources[0]) ?? first)?.href ?? '')
  // its frame (srcdoc, or the content origin) has no https address to take `//`'s scheme from
  const kept = text.replace(new RegExp(`<script\\b${TAG_INSIDE}>`, 'gi'), (tag) =>
    tag.replace(
      /(\s)([^\s=>"'/]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'>]+)/g,
      (attr, space: string, name: string, eq: string, value: string) =>
        name.toLowerCase() === 'src'
          ? space + name + eq + value.replace(/^(["']?\s*)\/\//, '$1https://')
          : attr,
    ),
  )
  if (kept.length > EMBED_MAX_CODE) return { error: 'too-long' }
  return {
    kind: 'snippet',
    code: kept,
    host,
    ...(first ? { url: first.href } : {}),
  }
}

export const isEmbedError = (p: ReturnType<typeof parseEmbedCode>): p is { error: EmbedError } =>
  'error' in p

/** the element's code, checked again (a file or an op may carry anything); null if refused */
export function embedOf(el: Pick<EmbedElement, 'code'>): ParsedEmbed | null {
  const parsed = parseEmbedCode(typeof el.code === 'string' ? el.code : '')
  return isEmbedError(parsed) ? null : parsed
}

/**
 * The size an embed is inserted at on a page `pageWidth` wide (`scale`: the design's
 * scale, 1 for a 1920-wide page): its own aspect, its own height when it gives only that,
 * 16:9 for an iframe without either and a tall box for a snippet (a post).
 */
export function embedSize(
  parsed: ParsedEmbed,
  pageWidth: number,
  scale = 1,
): { width: number; height: number } {
  const width = Math.round(
    Math.min(pageWidth * 0.6, (parsed.kind === 'snippet' ? 560 : 960) * scale),
  )
  if (parsed.aspect) return { width, height: Math.round(width / parsed.aspect) }
  if (parsed.height) return { width, height: Math.round(parsed.height * scale) }
  return { width, height: Math.round(parsed.kind === 'snippet' ? width * 1.2 : (width * 9) / 16) }
}

/** A new embed element from a checked code. */
export function createEmbed(
  parsed: ParsedEmbed,
  opts: { x?: number; y?: number; width?: number; height?: number; name?: string } = {},
): EmbedElement {
  return {
    id: uid(),
    type: 'embed',
    kind: parsed.kind,
    code: parsed.code,
    host: parsed.host,
    ...(parsed.src ? { src: parsed.src } : {}),
    ...(parsed.title ? { title: parsed.title } : {}),
    ...(parsed.aspect ? { aspect: parsed.aspect } : {}),
    x: opts.x ?? 100,
    y: opts.y ?? 100,
    width: opts.width ?? 960,
    height: opts.height ?? 540,
    rotation: 0,
    opacity: 1,
    ...(opts.name ? { name: opts.name } : {}),
  }
}

/** the element's fields made again from its code (the file reader); false when it is refused */
/**
 * An embed's fields made again from its code, checked as the Embed dialog checks a pasted
 * one (docs/spec/editors.md, Embeds); a refused code leaves an empty placeholder.
 */
export function sanitizeEmbed(el: EmbedElement) {
  if (refreshEmbed(el)) return
  el.code = ''
  el.host = ''
  delete el.src
  delete el.title
  delete el.aspect
}

function refreshEmbed(el: EmbedElement): boolean {
  const parsed = embedOf(el)
  if (!parsed) return false
  el.kind = parsed.kind
  el.code = parsed.code
  el.host = parsed.host
  if (parsed.src) el.src = parsed.src
  else delete el.src
  if (parsed.title) el.title = parsed.title
  else delete el.title
  if (parsed.aspect) el.aspect = parsed.aspect
  else delete el.aspect
  return true
}

/** where the embed's content is: the iframe's address or a snippet's first one */
const embedUrl = (el: EmbedElement): string | undefined => embedOf(el)?.url

/** the referrer an embed's frame sends: the page's origin only, as players expect */
export const EMBED_REFERRER = 'strict-origin-when-cross-origin'

/** the page a snippet runs in: the snippet, links opening in a new tab */
export const snippetDocument = (code: string) =>
  '<!doctype html><html><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<base target="_blank"><style>html,body{margin:0;padding:0}</style></head>' +
  `<body>${code}</body></html>`

/**
 * The embed as the HTML export writes it (docs/spec/editors.md, Embeds): an iframe that
 * loads when it comes near the screen, in a box that keeps the element's aspect ratio
 * and fills its width; a snippet runs in a sandboxed frame of its own (`srcdoc`). An
 * element whose code is refused is its placeholder.
 */
export function embedExportHtml(el: EmbedElement): string {
  const parsed = embedOf(el)
  if (!parsed) return embedPlaceholderSvg(el)
  const ratio =
    el.width > 0 && el.height > 0 ? `${round(el.width)} / ${round(el.height)}` : '16 / 9'
  const title = escapeMarkup(
    el.title || parsed.title || el.name || parsed.host || 'Embedded content',
  )
  const frameStyle = 'position:absolute;inset:0;width:100%;height:100%;border:0'
  const frame =
    parsed.kind === 'iframe'
      ? `<iframe src="${escapeMarkup(parsed.src!)}" title="${title}" loading="lazy" referrerpolicy="${EMBED_REFERRER}"` +
        (parsed.allow ? ` allow="${escapeMarkup(parsed.allow)}"` : '') +
        (parsed.allowFullscreen ? ' allowfullscreen' : '') +
        ` style="${frameStyle}"></iframe>`
      : `<iframe srcdoc="${escapeMarkup(snippetDocument(parsed.code))}" title="${title}" loading="lazy"` +
        ` sandbox="allow-scripts allow-popups" referrerpolicy="${EMBED_REFERRER}"` +
        ` style="${frameStyle}"></iframe>`
  return (
    `<div class="artboard-embed-frame" data-embed="${parsed.kind}" data-embed-host="${escapeMarkup(parsed.host)}"` +
    (parsed.url ? ` data-embed-url="${escapeMarkup(parsed.url)}"` : '') +
    ' ' +
    `style="position:relative;width:100%;max-height:100%;aspect-ratio:${ratio}">${frame}</div>`
  )
}

const round = (n: number) => Math.round(n * 100) / 100

/**
 * Web Present's stand-in for an exported embed (docs/spec/editors.md, Embeds): its frame
 * page loads nothing, so the embed is its placeholder, a link that opens the content's
 * address in a new tab. `frame` is the export's `.artboard-embed-frame`.
 */
export function presentEmbed(frame: Element, width: number, height: number): string {
  const url = frame.getAttribute('data-embed-url') ?? ''
  const title = frame.querySelector('iframe')?.getAttribute('title') ?? ''
  const host = frame.getAttribute('data-embed-host') ?? ''
  const svg = embedPlaceholderSvg({
    width: width || 640,
    height: height || 360,
    host,
    title: title && title !== host ? title : undefined,
    src: url || undefined,
    code: '',
    kind: frame.getAttribute('data-embed') === 'snippet' ? 'snippet' : 'iframe',
  })
  return url
    ? `<a href="${escapeMarkup(url)}" target="_blank" rel="noopener noreferrer" data-embed-link style="display:block;width:100%;height:100%">${svg}</a>`
    : svg
}

/** the placeholder's colours: document content, the same in both themes */
const PLACEHOLDER = {
  fill: '#eef1f5',
  stroke: '#c5ccd6',
  ink: '#1f2937',
  muted: '#5b6472',
  icon: '#1f2937',
}

/** text cut to about `max` characters */
const cut = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, Math.max(1, max - 1))}…` : s

/**
 * The placeholder an embed shows wherever its content is not loaded (the canvas,
 * thumbnails, pictures, PDF, SVG, video): a box with a frame icon, the site and the
 * title or address. `note` adds a line under them (the canvas's "press Preview").
 */
export function embedPlaceholderSvg(
  el: Pick<EmbedElement, 'width' | 'height' | 'host' | 'title' | 'src' | 'code' | 'kind'>,
  note?: string,
  /** sized in the element's pixels (inside another SVG), not its box's 100% */
  fixed = false,
): string {
  const w = Math.max(1, el.width)
  const h = Math.max(1, el.height)
  const s = Math.min(w, h)
  const r = Math.min(16, s / 12)
  const icon = Math.max(12, s * 0.22)
  const big = Math.max(9, Math.min(48, s * 0.075))
  const small = Math.max(8, Math.min(32, s * 0.05))
  const lines: { text: string; size: number; color: string; weight: number }[] = []
  const per = (size: number) => Math.max(4, Math.floor((w * 0.86) / (size * 0.56)))
  const host = el.host || (el.kind === 'snippet' ? 'Embed' : '')
  if (host)
    lines.push({ text: cut(host, per(big)), size: big, color: PLACEHOLDER.ink, weight: 600 })
  const detail = el.title || el.src || (el.kind === 'snippet' ? embedOfLoose(el.code) : '')
  if (detail && h > icon + big * 3)
    lines.push({
      text: cut(detail, per(small)),
      size: small,
      color: PLACEHOLDER.muted,
      weight: 400,
    })
  if (note && h > icon + big * 5)
    lines.push({ text: cut(note, per(small)), size: small, color: PLACEHOLDER.muted, weight: 400 })
  const textHeight = lines.reduce((sum, l) => sum + l.size * 1.4, 0)
  const top = (h - icon - (lines.length ? icon * 0.25 : 0) - textHeight) / 2
  const cx = w / 2
  // a frame with a play mark: a generic picture of "content from elsewhere"
  const iw = icon * 1.4
  const ih = icon
  const ix = cx - iw / 2
  const iy = Math.max(0, top)
  const tri = icon * 0.32
  const parts = [
    `<rect x="0.75" y="0.75" width="${round(w - 1.5)}" height="${round(h - 1.5)}" rx="${round(r)}" fill="${PLACEHOLDER.fill}" stroke="${PLACEHOLDER.stroke}" stroke-width="1.5"/>`,
    `<rect x="${round(ix)}" y="${round(iy)}" width="${round(iw)}" height="${round(ih)}" rx="${round(ih * 0.18)}" fill="${PLACEHOLDER.icon}"/>`,
    `<path d="M${round(cx - tri * 0.45)} ${round(iy + ih / 2 - tri / 2)}L${round(cx + tri * 0.6)} ${round(iy + ih / 2)}L${round(cx - tri * 0.45)} ${round(iy + ih / 2 + tri / 2)}Z" fill="${PLACEHOLDER.fill}"/>`,
  ]
  let y = iy + ih + icon * 0.25
  for (const line of lines) {
    y += line.size * 1.15
    parts.push(
      `<text x="${round(cx)}" y="${round(y)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="${round(line.size)}" font-weight="${line.weight}" fill="${line.color}">${escapeMarkup(line.text)}</text>`,
    )
    y += line.size * 0.25
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="artboard-embed-placeholder" ` +
    (fixed ? `width="${round(w)}" height="${round(h)}" ` : 'width="100%" height="100%" ') +
    `viewBox="0 0 ${round(w)} ${round(h)}" preserveAspectRatio="none" aria-hidden="true">${parts.join('')}</svg>`
  )
}

/** the first web address in a code, whatever it is */
const embedOfLoose = (code: string) => {
  const m = URL_IN_TEXT.exec(code ?? '')?.[0]
  return m ? (m.startsWith('//') ? `https:${m}` : m) : ''
}

/**
 * The embed as a slide's text box (PowerPoint has no embedded web content): a grey box
 * naming the site and the address, linked to it (docs/spec/editors.md, Embeds).
 */
export function embedAsTextBox(el: EmbedElement): TextElement {
  const url = embedUrl(el)
  const s = Math.min(el.width, el.height)
  const lines = [`▶ ${el.host || 'Embedded content'}`, el.title || url || ''].filter(Boolean)
  return {
    id: el.id,
    type: 'text',
    x: el.x,
    y: el.y,
    width: el.width,
    height: el.height,
    rotation: el.rotation,
    opacity: el.opacity,
    ...(el.name ? { name: el.name } : {}),
    ...(el.animation ? { animation: el.animation } : {}),
    ...(el.animations ? { animations: el.animations } : {}),
    ...(url ? { link: { url } } : {}),
    text: lines.join('\n'),
    fontFamily: 'Inter',
    fontSize: Math.max(10, Math.min(40, Math.round(s * 0.07))),
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'center',
    verticalAlign: 'middle',
    lineHeight: 1.3,
    letterSpacing: 0,
    color: PLACEHOLDER.ink,
    backgroundColor: PLACEHOLDER.fill,
    autoHeight: false,
  } as TextElement
}
