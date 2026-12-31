// SPDX-License-Identifier: Apache-2.0
// SVG artwork placed as a picture (docs/spec/svg-editor.md, Artwork in Design and Video):
// which SVG pictures move, their stills for still media, the fonts of their text for
// pictures, and Lottie files. String tests only, no DOM parse: the canvas and the exports
// load this before anything heavier; the font code loads only for a picture with text.
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import type { ArtboardDocument, CanvasElement, Page } from '../types'

/** the namespace of the SVG editor's metadata in its saved files */
const EDITOR_NS = 'https://gladoffice.com/ns/svg/1'
const SVG_DATA_URL = /^data:image\/svg\+xml((?:;[^,;]*)*?)(;base64)?,/i
/** CSS keyframes, or a SMIL element (`<animate…`, `<set`), with or without a prefix */
const ANIMATION = /@keyframes|<(?:[\w-]+:)?(?:animate\w*|set)[\s/>]/i
/** a SMIL element, empty or with content */
const SMIL = /<((?:[\w-]+:)?(?:animate\w*|set))(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi
const STOP = '<style>*{animation:none!important}</style>'

/** an SVG file as given: its type or, without one, its name */
export const isSvgFile = (file: { type: string; name?: string }): boolean =>
  file.type === 'image/svg+xml' || (!file.type && /\.svg$/i.test(file.name ?? ''))

/** an SVG library asset's markup: it carries `<gladoffice:asset>` metadata (svg-asset-library.md, 1) */
export const isLibraryAsset = (svg: string): boolean => /<gladoffice:asset[\s>]/.test(svg)

/** a dropped or uploaded file's markup when it is an SVG library asset, else null */
export async function libraryAssetText(file: Blob & { name?: string }): Promise<string | null> {
  if (!isSvgFile(file)) return null
  const text = await file.text()
  return isLibraryAsset(text) ? text : null
}

/** a `.json` file that may be a Lottie animation (`isLottie` decides once it is read) */
export const isJsonFile = (file: { type: string; name?: string }): boolean =>
  file.type === 'application/json' || /\.json$/i.test(file.name ?? '')

/** a Lottie animation: an object with numeric `fr`, `ip`, `op`, `w`, `h` and `layers` */
export function isLottie(value: unknown): value is {
  fr: number
  ip: number
  op: number
  w: number
  h: number
  layers: unknown[]
} {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    ['fr', 'ip', 'op', 'w', 'h'].every((key) => typeof v[key] === 'number') &&
    Array.isArray(v.layers)
  )
}

/** the markup an SVG data URL carries; null for anything else */
export function svgText(src: string): string | null {
  const m = SVG_DATA_URL.exec(src)
  if (!m) return null
  const body = src.slice(m[0].length)
  try {
    return m[2]
      ? new TextDecoder().decode(fromBase64(body.replace(/\s+/g, '')))
      : decodeURIComponent(body)
  } catch {
    return m[2] ? null : body
  }
}

/** markup as an SVG data URL, UTF-8 in base64 */
export const svgDataUrl = (text: string): string =>
  `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(text))}`

/**
 * What an SVG picture is: null for anything but an SVG data URL; `animated` when it has
 * CSS keyframes or SMIL, `sampled` when it carries the SVG editor's metadata.
 */
export function svgArtworkOf(src: string): { animated: boolean; sampled: boolean } | null {
  const text = svgText(src)
  if (text === null) return null
  return { animated: ANIMATION.test(text), sampled: text.includes(EDITOR_NS) }
}

/** whether an SVG picture draws with a `<pattern>` */
export const hasPattern = (src: string): boolean =>
  /<(?:[\w-]+:)?pattern[\s>]/.test(svgText(src) ?? '')

/**
 * An animated SVG picture without its animation: the SMIL elements removed and a closing
 * rule that stops every CSS animation. Any other picture comes back as it is.
 */
export function artworkStill(src: string): string {
  const text = svgText(src)
  if (text === null || !ANIMATION.test(text)) return src
  const still = text.replace(SMIL, '')
  const end = /<\/(?:[\w-]+:)?svg\s*>(?![\s\S]*<\/(?:[\w-]+:)?svg\s*>)/i.exec(still)
  return svgDataUrl(end ? still.slice(0, end.index) + STOP + still.slice(end.index) : still)
}

/** the elements with each picture's `src` swapped by `swap`; the same array when none is */
function swapPictures(els: CanvasElement[], swap: (src: string) => string): CanvasElement[] {
  let changed = false
  const out = els.map((el) => {
    if (el.type === 'group') {
      const children = swapPictures(el.children, swap)
      if (children === el.children) return el
      changed = true
      return { ...el, children }
    }
    if (el.type !== 'image' || !el.src) return el
    const src = swap(el.src)
    if (src === el.src) return el
    changed = true
    return { ...el, src }
  })
  return changed ? out : els
}

/** the page with its animated SVG pictures still (`artworkStill`); the same page when none */
export function stillPage(page: Page): Page {
  const elements = swapPictures(page.elements, artworkStill)
  return elements === page.elements ? page : { ...page, elements }
}

/**
 * The document for PowerPoint: each animated SVG picture is its still as a PNG (`png`
 * draws it), so no SVG of it goes beside the PNG; where `png` fails, the still SVG. The
 * document is not changed.
 */
export async function withArtworkStills(
  doc: ArtboardDocument,
  png: (stillSrc: string) => Promise<string | null>,
): Promise<ArtboardDocument> {
  const stills = new Map<string, string>()
  const collect = (src: string) => {
    if (!stills.has(src) && svgArtworkOf(src)?.animated) stills.set(src, src)
    return src
  }
  for (const page of doc.pages) swapPictures(page.elements, collect)
  if (!stills.size) return doc
  for (const src of stills.keys()) {
    const still = artworkStill(src)
    stills.set(src, (await png(still).catch(() => null)) ?? still)
  }
  const pages = doc.pages.map((page) => {
    const elements = swapPictures(page.elements, (src) => stills.get(src) ?? src)
    return elements === page.elements ? page : { ...page, elements }
  })
  return { ...doc, pages }
}

/** a `<text>` element, with or without a prefix */
const TEXT = /<(?:[\w-]+:)?text[\s>]/i
/** a tag, a comment, a CDATA section, a declaration or a processing instruction */
const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[!?][^>]*>|<(\/?)((?:[\w-]+:)?[\w-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g
const ATTRIBUTE = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
/** elements inside a text whose characters are not drawn */
const UNDRAWN = new Set(['title', 'desc', 'metadata', 'style', 'script'])
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const unescapeXml = (s: string): string =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITY[name] ?? whole
    const cp = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : +name.slice(1)
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : whole
  })

interface TextFont {
  family: string
  weight: number
  italic: boolean
}

/** a CSS font-weight as a number; null for a value it cannot tell */
function weightOf(value: string, inherited: number): number {
  const v = value.trim().toLowerCase()
  if (v === 'normal') return 400
  if (v === 'bold') return 700
  if (v === 'bolder') return inherited < 600 ? 700 : 900
  if (v === 'lighter') return inherited > 500 ? 400 : 100
  const n = Number(v)
  return Number.isFinite(n) && n >= 1 && n <= 1000 ? n : inherited
}

/** an element's font, from its attributes and inline style over its parent's */
function fontOf(attributes: string, parent: TextFont): TextFont {
  const props = new Map<string, string>()
  for (const m of attributes.matchAll(ATTRIBUTE))
    props.set(m[1]!.toLowerCase(), unescapeXml(m[2] ?? m[3] ?? ''))
  // inline style wins over the presentation attributes
  for (const declaration of (props.get('style') ?? '').split(';')) {
    const at = declaration.indexOf(':')
    if (at > 0)
      props.set(
        declaration.slice(0, at).trim().toLowerCase(),
        declaration
          .slice(at + 1)
          .replace(/!important/i, '')
          .trim(),
      )
  }
  const font = { ...parent }
  const family = props.get('font-family')
  if (family) {
    // the first family of the stack, as the canvas names it
    const first = family
      .split(',')[0]!
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
    if (first && first !== 'inherit') font.family = first
  }
  const weight = props.get('font-weight')
  if (weight) font.weight = weightOf(weight, parent.weight)
  const style = props.get('font-style')?.trim().toLowerCase()
  if (style === 'italic' || style === 'oblique') font.italic = true
  else if (style === 'normal') font.italic = false
  return font
}

/**
 * What the text of an SVG draws: per family, weight and style, its characters. Only
 * attributes and inline styles count; rules in the file's own `<style>` are not read.
 */
export function artworkText(svg: string): (TextFont & { text: string })[] {
  const out = new Map<string, TextFont & { text: string }>()
  const stack: { font: TextFont; text: boolean; drawn: boolean; name: string }[] = [
    { font: { family: '', weight: 400, italic: false }, text: false, drawn: true, name: '' },
  ]
  const add = (chars: string) => {
    const top = stack[stack.length - 1]!
    if (!top.text || !top.drawn || !top.font.family || !chars.trim()) return
    const key = `${top.font.family}|${top.font.weight}|${top.font.italic}`
    const entry = out.get(key) ?? { ...top.font, text: '' }
    entry.text += chars
    out.set(key, entry)
  }
  let at = 0
  for (const m of svg.matchAll(TOKEN)) {
    add(unescapeXml(svg.slice(at, m.index)))
    at = m.index + m[0].length
    if (m[1] !== undefined) add(m[1])
    const name = m[3]?.replace(/^[\w-]+:/, '').toLowerCase()
    if (!name) continue
    if (m[2]) {
      // a closing tag ends its element (and any left open inside it)
      let open = stack.length - 1
      while (open > 0 && stack[open]!.name !== name) open--
      if (open > 0) stack.length = open
      continue
    }
    const parent = stack[stack.length - 1]!
    const entry = {
      font: fontOf(m[4] ?? '', parent.font),
      text: parent.text || name === 'text',
      drawn: parent.drawn && !UNDRAWN.has(name),
      name,
    }
    if (!m[5]) stack.push(entry)
  }
  return [...out.values()]
}

/** `css` as a `<style>` in the markup's `<defs>` (a new one first in the root without) */
function withFontStyle(svg: string, css: string): string {
  if (!css) return svg
  const body = css.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const defs = /<((?:[\w-]+:)?)defs(?:\s(?:[^>"'/]|"[^"]*"|'[^']*')*)?>/i.exec(svg)
  if (defs) {
    const end = defs.index + defs[0].length
    return `${svg.slice(0, end)}<${defs[1]}style>${body}</${defs[1]}style>${svg.slice(end)}`
  }
  const root = /<((?:[\w-]+:)?)svg(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?>/i.exec(svg)
  if (!root || root[0].endsWith('/>')) return svg
  const p = root[1]
  const end = root.index + root[0].length
  return `${svg.slice(0, end)}<${p}defs><${p}style>${body}</${p}style></${p}defs>${svg.slice(end)}`
}

/** results kept per key, the oldest let go past a few */
function cache<T>(limit = 16): (key: string, make: () => Promise<T>) => Promise<T> {
  const kept = new Map<string, Promise<T>>()
  return (key, make) => {
    let hit = kept.get(key)
    if (!hit) {
      hit = make()
      kept.set(key, hit)
      if (kept.size > limit) kept.delete(kept.keys().next().value!)
    }
    return hit
  }
}

const fontCssCache = cache<string>()
const fontSrcCache = cache<string>()

/**
 * The `@font-face` rules that draw an SVG's text: its fonts embedded as data URLs with the
 * SVG export's own code (`collectFonts`, docs/spec/fonts.md, Exports); empty for markup
 * without text, with text only in generic families, or carrying `@font-face` rules
 * already. A family it cannot carry stays a name.
 */
export function artworkFontCss(svg: string): Promise<string> {
  if (!TEXT.test(svg) || /@font-face/i.test(svg)) return Promise.resolve('')
  return fontCssCache(svg, async () => {
    const faces = artworkText(svg)
    if (!faces.length) return ''
    const { collectFonts, embeddedFontCss, fontDataUrl } = await import('../fonts/embed')
    // the text as a page of Design text, as collectFonts reads it
    const elements = faces.map((f) => ({
      type: 'text',
      text: f.text,
      fontFamily: f.family,
      fontWeight: f.weight,
      italic: f.italic,
    }))
    const carried = await collectFonts([{ elements } as unknown as Page])
    return embeddedFontCss(carried.fonts, fontDataUrl)
  }).catch(() => '')
}

/** an SVG frame with `css` from `artworkFontCss` of its file */
export const artworkFrameWithFonts = withFontStyle

/**
 * An SVG picture whose text carries its fonts (docs/spec/svg-editor.md, Text in placed
 * artwork), for a picture drawn as an image; any other picture comes back as it is.
 */
export function artworkFonts(src: string): Promise<string> {
  const svg = svgText(src)
  if (svg === null || !TEXT.test(svg)) return Promise.resolve(src)
  return fontSrcCache(src, async () => {
    const css = await artworkFontCss(svg)
    return css ? svgDataUrl(withFontStyle(svg, css)) : src
  })
}

/** the page with its SVG pictures carrying their text's fonts; the same page when none */
export async function fontedPage(page: Page): Promise<Page> {
  const srcs = new Set<string>()
  swapPictures(page.elements, (src) => {
    if (src.startsWith('data:image/svg+xml')) srcs.add(src)
    return src
  })
  if (!srcs.size) return page
  const fonted = new Map<string, string>()
  await Promise.all([...srcs].map(async (src) => fonted.set(src, await artworkFonts(src))))
  const elements = swapPictures(page.elements, (src) => fonted.get(src) ?? src)
  return elements === page.elements ? page : { ...page, elements }
}
