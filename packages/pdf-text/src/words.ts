// SPDX-License-Identifier: Apache-2.0
/**
 * The words of a laid-out page (docs/spec/editors.md, Sheets, Formats and output): where
 * the browser put each word, its font, size and colour. The text read is then hidden, so
 * a picture of the page keeps everything else and `pdf.ts` draws the words over it as
 * real PDF text. Text no embeddable face can draw, rotated text, MathML and text in SVG
 * other than a slide chart's labels stay in the picture.
 */
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { caseText, shownCase } from '@gladoffice/platform/text-case'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { absentFrom } from './picture-sample'
import { bidiRuns, type Direction } from './shaping'

/** A face the PDF can embed: a TTF file of our own origin. */
export interface FaceSource {
  url: string
  bold: boolean
  italic: boolean
  /** stands in for characters the font of the text lacks: the line box is not this face's */
  fallback?: boolean
}

/** One word to draw, in CSS px from the page's top left. */
export interface Word {
  text: string
  direction?: Direction
  x: number
  /** the line box of the word's characters */
  top: number
  height: number
  width: number
  /** font size in page px (the print scale applied) */
  size: number
  /** the fill (`-webkit-text-fill-color`); alpha 0 for outline-only text */
  color: [number, number, number, number]
  /** `-webkit-text-stroke`, its width in page px */
  stroke?: { color: [number, number, number, number]; width: number }
  /** CSS letter-spacing in page px, after every character */
  letterSpacing?: number
  /** where the baseline sits in the line box, when `face` does not say it (a fallback) */
  baseline?: number
  face: FaceSource
  /** synthetic bold for a face without a bold style */
  fakeBold: boolean
  /** synthetic italic (a slant) for an upright face, as the browser draws it */
  fakeItalic?: boolean
  /** one letter of distributed text: `width` holds the spacing after it, so it is drawn
   *  at its natural width instead of stretched to fill it */
  spread?: boolean
  fit?: Fit
  clip: Rect | null
  /** in a tagged PDF, the run of the page it is in (tags.ts); an artifact without one */
  run?: number | undefined
}

/**
 * How the browser fitted East Asian letters, each a square, into their line: a mark without
 * its blank half (`text-spacing-trim`), which is at the start of an opening bracket's square
 * and at the end of a comma's; or letters of a justified line, with a gap after each.
 */
export type Fit = 'start' | 'end' | 'gap'

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** A parsed face: the cmap and vertical metrics the layout needs, and its bytes. */
export interface LoadedFace {
  bytes: Uint8Array
  has(codePoint: number): boolean
  /** ascent / (ascent - descent): where the baseline sits in a line box */
  baseline: number
}

export type FaceLoader = (face: FaceSource) => Promise<LoadedFace | null>

/** Picks the faces to try for an element's computed font, best first. */
export type FaceChooser = (style: CSSStyleDeclaration) => FaceSource[]

/**
 * Reads the visible words of `page` and hides them, or hands the text nodes to `hide`
 * elsewhere (in a copy of the page's markup, which spares the laid-out page a change
 * per node). Words outside the page or cut away by an overflow clip are neither read nor
 * hidden: drawn as text, search and copy would still find them. Returns the words in
 * page px.
 */
export async function readWords(
  page: HTMLElement,
  choose: FaceChooser,
  load: FaceLoader,
  hide: (nodes: Text[]) => void = hideText,
  /** each word gets the index of its text node among those handed to `hide`, as its `run` */
  numbered = false,
): Promise<Word[]> {
  const doc = page.ownerDocument
  const view = doc.defaultView!
  const origin = page.getBoundingClientRect()
  const words: Word[] = []
  const contexts = new Map<Element, TextContext>()
  const read: Text[] = []
  const walker = doc.createTreeWalker(page, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data
    if (!text) continue
    const element = node.parentElement
    // MathML lays a token out again once its text is wrapped: equations stay in the picture
    if (!element || element.closest('math, [data-pdf-picture-text]')) continue
    const svg = element.closest('svg')
    if (svg && !element.matches('[data-chart] > svg > text')) continue
    const style = view.getComputedStyle(element)
    if (style.visibility !== 'visible') continue
    const opacity = uprightOpacity(element, page, view)
    if (!opacity) continue
    const fill = svg
      ? rgba(style.fill)
      : (rgba(style.getPropertyValue('-webkit-text-fill-color')) ?? rgba(style.color))
    const strokeColor = rgba(style.getPropertyValue('-webkit-text-stroke-color'))
    const strokeWidth = parseFloat(style.getPropertyValue('-webkit-text-stroke-width')) || 0
    const stroked = strokeColor && strokeColor[3] > 0 && strokeWidth > 0
    if (!fill || (fill[3] === 0 && !stroked)) continue
    const clip = clipOf(element, page, view, origin)
    const context = textContext(node, page, view, contexts)
    // distributed text (w:jc="distribute") spreads every letter: a word drawn whole
    // would stretch its glyphs over the spread width, so each character is a piece
    const spread = style.getPropertyValue('text-justify') === 'inter-character'
    const small = style.fontVariantCaps === 'small-caps'
    const lang = element.closest('[lang]')?.getAttribute('lang') || undefined
    const scale = element.offsetWidth
      ? element.getBoundingClientRect().width / element.offsetWidth
      : 1
    const zoom = Number.isFinite(scale) && scale > 0 ? scale : 1
    const size = parseFloat(style.fontSize) * zoom
    const letterSpacing = (parseFloat(style.letterSpacing) || 0) * zoom
    const pieces = measureWords(
      node,
      origin,
      context,
      spread,
      autospaceGap(style),
      shownCase(node),
      size + letterSpacing,
    )
      .filter((word) => showsOnPage(word, clip, origin))
      .flatMap((word) => clipPiece(word, clip))
      .flatMap((word) => (small ? smallCaps(word, lang) : [word]))
    if (!pieces.length) continue
    // a piece no face can draw leaves the whole node in the page picture
    const sources = choose(style)
    const runs = await faceRuns(
      pieces.map((word) => word.text),
      sources,
      load,
    )
    if (!runs) continue
    // a browser gives text the line box of its own font, whichever font draws it
    const line = [...runs.values()].flat().some((run) => run.face.fallback)
      ? (await load(sources[0]!))?.baseline
      : undefined
    const color = faded(fill, opacity)
    const stroke = stroked
      ? { color: faded(strokeColor, opacity), width: strokeWidth * zoom }
      : null
    const bold = Number(style.fontWeight) >= 600
    const italic = style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique')
    for (const word of pieces) {
      for (const run of runs.get(word.text) ?? []) {
        const edges = word.edges.slice(run.from, run.from + run.length)
        const left = Math.min(...edges.map((e) => e[0]))
        const right = Math.max(...edges.map((e) => e[1]))
        words.push({
          text: run.text,
          direction: word.direction,
          x: left,
          top: word.top,
          height: word.height,
          width: right - left,
          size: word.small ? size * SMALL_CAPS : size,
          color,
          ...(stroke ? { stroke } : {}),
          ...(letterSpacing ? { letterSpacing } : {}),
          ...(run.face.fallback && line ? { baseline: line } : {}),
          face: run.face,
          fakeBold: bold && !run.face.bold,
          fakeItalic: italic && !run.face.italic,
          ...(spread && !context.rtl ? { spread: true } : {}),
          ...(word.fit ? { fit: word.fit } : {}),
          clip,
          ...(numbered ? { run: read.length } : {}),
        })
      }
    }
    read.push(node)
  }
  hide(read)
  return words
}

/** The style that hides a text node read as PDF text in the page picture. */
export const HIDDEN_TEXT =
  'color:transparent!important;-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important'

/** `HIDDEN_TEXT` for a node of the laid-out page: its emphasis marks are no words and stay. */
export function hiddenStyle(node: Text): string {
  const element = node.parentElement!
  return element.closest('[style*="text-emphasis"]')
    ? `${HIDDEN_TEXT};text-emphasis-color:${getComputedStyle(element).color}`
    : HIDDEN_TEXT
}

/** Chromium draws synthetic small caps at 70% of the font size. */
const SMALL_CAPS = 0.7

function faded(
  [r, g, b, a]: [number, number, number, number],
  opacity: number,
): [number, number, number, number] {
  return [r, g, b, a * opacity]
}

/** A piece in small caps: capitals, split where lowercase letters (drawn smaller) start or end. */
function smallCaps(piece: Piece, lang?: string): Piece[] {
  const out: Piece[] = []
  Array.from(piece.text).forEach((char, i) => {
    const small = /\p{Ll}/u.test(char)
    let last = out.at(-1)
    if (!last || last.small !== small) {
      last = { ...piece, text: '', edges: [], small }
      out.push(last)
    }
    for (const upper of caseText(char, 'uppercase', lang)!.join('')) {
      last.text += upper
      last.edges.push(piece.edges[i]!)
    }
  })
  for (const part of out) {
    part.x = Math.min(...part.edges.map((e) => e[0]))
    part.width = Math.max(...part.edges.map((e) => e[1])) - part.x
  }
  return out
}

/** Each node wrapped in a span that hides it; an SVG label, which takes no span, hidden itself. */
export function hideText(nodes: readonly Text[]): void {
  for (const node of nodes) {
    const element = node.parentElement!
    if (element.matches('svg > text')) {
      element.style.visibility = 'hidden'
      continue
    }
    const span = node.ownerDocument.createElement('span')
    span.setAttribute('style', hiddenStyle(node))
    node.replaceWith(span)
    span.append(node)
  }
}

/**
 * The texts that show on `page` and are not among the nodes `readWords` read: a chart's or an
 * equation's, turned ones, those with a letter no face draws, those of an SVG picture. They
 * are in the page picture only, where neither search nor copy finds them. A transparent text
 * counts: a gradient fill shows through it. `found` gets every text, also one without a letter.
 */
export function pictureTexts(
  page: HTMLElement,
  read: ReadonlySet<Text>,
  found?: (node: Text) => void,
): string[] {
  const doc = page.ownerDocument
  const range = doc.createRange()
  const out: string[] = []
  const walker = doc.createTreeWalker(page, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeType === node.TEXT_NODE ? (node as Text) : null
    const element = text ? text.parentElement! : (node as Element)
    if (text && read.has(text)) continue
    const words = (text ? [text.data] : svgPictureTexts(element)).filter(hasWord)
    if (!words.length && !(found && text?.data.trim())) continue
    range.selectNodeContents(node)
    const boxes = text ? [...range.getClientRects()] : [element.getBoundingClientRect()]
    if (!boxes.some((box) => lineShows(element, box, page))) continue
    out.push(...words.map((word) => word.replace(/\s+/g, ' ').trim()))
    if (text) found?.(text)
  }
  return out
}

/**
 * The `pictureTexts` of a PDF's pages that are nowhere among the `words` drawn on them: a
 * chart's names are often in the cells beside it, where search finds them.
 */
export function notInTextLayer(texts: readonly string[], words: readonly Word[]): string[] {
  return texts.length ? absentFrom(texts, textLayer(words)) : []
}

export function textLayer(words: readonly Word[]): string {
  let layer = ''
  let last: Word | undefined
  for (const word of words) {
    // a word may be drawn in pieces, one for each face
    const gap = last && Math.max(word.x - last.x - last.width, last.x - word.x - word.width)
    const joined = gap !== undefined && word.top === last!.top && Math.abs(gap) < word.size / 10
    layer += (joined ? '' : ' ') + word.text
    last = word
  }
  return layer
}

const hasWord = (text: string) => /[\p{L}\p{N}]/u.test(text)

/** The texts of the SVG file an `<img>` or an SVG `<image>` shows; none for another picture. */
function svgPictureTexts(element: Element): string[] {
  if (!/^(?:img|image)$/i.test(element.localName)) return []
  const src = element.getAttribute('src') ?? element.getAttribute('href') ?? ''
  if (!/^data:image\/svg\+xml[;,]/i.test(src)) return []
  let file: string
  try {
    file = new TextDecoder().decode(dataUrlBytes(src))
  } catch {
    // a browser shows a URL with a bare `%` that decodeURIComponent refuses
    return []
  }
  const svg = new DOMParser().parseFromString(trustedHtml(file), 'image/svg+xml')
  return Array.from(svg.getElementsByTagName('text'), (text) => text.textContent ?? '')
}

/**
 * The characters of a piece inside an overflow clip's horizontal extent: a leader
 * or a long word a clip cuts would otherwise be drawn (and found) at full length.
 */
function clipPiece(piece: Piece, clip: Rect | null): Piece[] {
  if (!clip || (piece.x >= clip.left && piece.x + piece.width <= clip.right)) return [piece]
  const chars = Array.from(piece.text)
  if (chars.length !== piece.edges.length) return [piece]
  const keep = piece.edges.map(([l, r]) => (l + r) / 2 >= clip.left && (l + r) / 2 <= clip.right)
  const edges = piece.edges.filter((_, i) => keep[i])
  if (!edges.length) return []
  const left = Math.min(...edges.map((e) => e[0]))
  const right = Math.max(...edges.map((e) => e[1]))
  return [
    {
      ...piece,
      text: chars.filter((_, i) => keep[i]).join(''),
      edges,
      x: left,
      width: right - left,
    },
  ]
}

/**
 * Some of the word lies inside both the page and its clip, its line's vertical middle
 * among it: a line box can reach a pixel or two past its neighbour's (the next page's
 * first line into the page window) with no ink there, and less than half a line in a
 * clipped box is not legible text.
 */
function showsOnPage(
  word: { x: number; top: number; width: number; height: number },
  clip: Rect | null,
  page: DOMRect,
): boolean {
  const left = Math.max(clip?.left ?? 0, 0)
  const top = Math.max(clip?.top ?? 0, 0)
  const right = Math.min(clip?.right ?? page.width, page.width)
  const bottom = Math.min(clip?.bottom ?? page.height, page.height)
  const middle = word.top + word.height / 2
  return word.x < right && word.x + word.width > left && middle > top && middle < bottom
}

export const isWebLink = (url: string) => /^(https?|mailto):/i.test(url)

export interface PageLink extends Rect {
  url: string
}

/** The links a laid-out page shows, one rectangle per line box. */
export function pageLinks(
  page: HTMLElement,
  found?: (link: PageLink, anchor: HTMLAnchorElement) => void,
): PageLink[] {
  const origin = page.getBoundingClientRect()
  const links: PageLink[] = []
  for (const anchor of page.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const url = anchor.getAttribute('href')?.trim() ?? ''
    if (!url) continue
    for (const rect of anchor.getClientRects()) {
      if (!lineShows(anchor, rect, page)) continue
      const link = {
        url,
        left: rect.left - origin.left,
        top: rect.top - origin.top,
        right: rect.right - origin.left,
        bottom: rect.bottom - origin.top,
      }
      links.push(link)
      found?.(link, anchor)
    }
  }
  return links
}

/** Whether `page` shows `box`, a line of `element`, by the rule its words are read with. */
export function lineShows(element: Element, box: DOMRect, page: Element): boolean {
  const view = element.ownerDocument.defaultView!
  const { width, height } = box
  if (!width || !height || !isDrawn(element, page, view)) return false
  const origin = page.getBoundingClientRect()
  const line = { x: box.left - origin.left, top: box.top - origin.top, width, height }
  return showsOnPage(line, clipOf(element, page, view, origin), origin)
}

function isDrawn(element: Element, page: Element, view: Window): boolean {
  if (view.getComputedStyle(element).visibility !== 'visible') return false
  for (let e: Element | null = element; e && e !== page; e = e.parentElement)
    if (view.getComputedStyle(e).opacity === '0') return false
  return true
}

/** The box around what `page` shows of `boxes`, which `element` draws, in page px. */
export function shownBox(
  element: Element,
  boxes: readonly DOMRect[],
  page: Element,
): Rect | undefined {
  const view = element.ownerDocument.defaultView!
  if (!isDrawn(element, page, view)) return undefined
  const origin = page.getBoundingClientRect()
  const clip = clipOf(element, page, view, origin)
  const { width, height } = origin
  const box = {
    left: Math.max(0, clip?.left ?? 0, Math.min(...boxes.map((r) => r.left)) - origin.left),
    top: Math.max(0, clip?.top ?? 0, Math.min(...boxes.map((r) => r.top)) - origin.top),
    right: Math.min(
      clip?.right ?? width,
      width,
      Math.max(...boxes.map((r) => r.right)) - origin.left,
    ),
    bottom: Math.min(
      clip?.bottom ?? height,
      height,
      Math.max(...boxes.map((r) => r.bottom)) - origin.top,
    ),
  }
  return box.right > box.left && box.bottom > box.top ? box : undefined
}

/**
 * The characters of `node` the page shows: a clip or the page's end can cut the rest, and a word
 * whose every box is `covered` goes whole.
 */
export function shownPart(
  node: Text,
  page: Element,
  covered: (box: DOMRect) => boolean = () => false,
): string {
  const range = node.ownerDocument.createRange()
  const boxes = (from: number, to: number) => {
    range.setStart(node, from)
    range.setEnd(node, to)
    return [...range.getClientRects()].filter((box) => box.width && box.height)
  }
  const shows = (box: DOMRect) => lineShows(node.parentElement!, box, page)
  return node.data
    .replace(/\S+/g, (word, at: number) => {
      let from = at
      const chars = Array.from(word, (char) => ({
        char,
        rects: boxes(from, (from += char.length)),
      }))
      if (!chars.some(({ rects }) => rects.some((box) => shows(box) && !covered(box)))) return ''
      // a mark has no box of its own
      return chars
        .map(({ char, rects }) => (rects.length && !rects.some(shows) ? '' : char))
        .join('')
    })
    .replace(/\s+/g, ' ')
}

/**
 * The opacity the element and its ancestors up to the page give its text, or 0 when
 * there is a rotation or skew between them (a scale is fine).
 */
export function uprightOpacity(element: Element, page: Element, view: Window): number {
  let opacity = 1
  for (let e: Element | null = element; e && e !== page; e = e.parentElement) {
    const style = view.getComputedStyle(e)
    if (style.writingMode && !style.writingMode.startsWith('horizontal')) return 0
    const t = style.transform
    if (t && t !== 'none') {
      const m = /matrix\(([^)]+)\)/.exec(t)?.[1]?.split(',').map(Number)
      if (!m || Math.abs(m[1]!) > 1e-6 || Math.abs(m[2]!) > 1e-6) return 0
    }
    const own = parseFloat(style.opacity)
    if (Number.isFinite(own)) opacity *= own
  }
  return opacity
}

/** A run of a piece drawn in one face: `from` and `length` count code points. */
interface FaceRun {
  text: string
  from: number
  length: number
  face: FaceSource
}

/**
 * For each piece of text, the runs that draw it: the whole piece in the first face that
 * has all its characters, else (a font cut into unicode-range files) each character in
 * the first face that has it, split where the face changes. Null when a character has
 * no face.
 */
/**
 * Puts each run of characters no face draws (`drawable` false for a code point; an emoji
 * where no emoji font is embedded) in a span of its own marked `data-pdf-picture-text`,
 * so it stays in the page picture while the rest of its text node is read as real text
 * (a node with one undrawn character would stay in the picture whole). A character is
 * taken with its whole grapheme (a skin tone, a joiner, a variation selector). The spans
 * carry no style: the layout does not change.
 */
export function keepUndrawnInPicture(root: Node, drawable: (codePoint: number) => boolean): void {
  const doc = root.ownerDocument ?? (root as Document)
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  const undrawn = (grapheme: string) =>
    Array.from(grapheme).some((char) => !/\p{Cf}|\s/u.test(char) && !drawable(char.codePointAt(0)!))
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text)
  for (const node of nodes) {
    if (node.parentElement?.closest('svg, math, [data-pdf-picture-text]')) continue
    const pieces: { text: string; undrawn: boolean }[] = []
    for (const { segment } of graphemes.segment(node.data)) {
      const marked = undrawn(segment)
      const last = pieces.at(-1)
      if (last && last.undrawn === marked) last.text += segment
      else pieces.push({ text: segment, undrawn: marked })
    }
    if (!pieces.some((piece) => piece.undrawn)) continue
    const parts = pieces.map(({ text, undrawn }) => {
      if (!undrawn) return doc.createTextNode(text)
      const span = doc.createElement('span')
      span.setAttribute('data-pdf-picture-text', '')
      span.textContent = text
      return span
    })
    node.replaceWith(...parts)
  }
}

async function faceRuns(
  pieces: string[],
  sources: FaceSource[],
  load: FaceLoader,
): Promise<Map<string, FaceRun[]> | null> {
  const out = new Map<string, FaceRun[]>()
  for (const piece of pieces) {
    if (out.has(piece)) continue
    const chars = Array.from(piece)
    const whole = await firstFace(sources, load, (face) =>
      chars.every((c) => /\p{Cf}/u.test(c) || face.has(c.codePointAt(0)!)),
    )
    if (whole) {
      out.set(piece, [{ text: piece, from: 0, length: chars.length, face: whole }])
      continue
    }
    const runs: FaceRun[] = []
    for (const [at, char] of chars.entries()) {
      const face =
        /\p{Cf}/u.test(char) && runs.length
          ? runs.at(-1)!.face
          : await firstFace(sources, load, (f) => f.has(char.codePointAt(0)!))
      if (!face) return null
      const last = runs.at(-1)
      if (last?.face === face) {
        last.text += char
        last.length += 1
      } else runs.push({ text: char, from: at, length: 1, face })
    }
    out.set(piece, runs)
  }
  return out
}

async function firstFace(
  sources: FaceSource[],
  load: FaceLoader,
  draws: (face: LoadedFace) => boolean,
): Promise<FaceSource | null> {
  for (const source of sources) {
    const face = await load(source)
    if (face && draws(face)) return source
  }
  return null
}

/** A word as laid out; `edges` holds each code point's left and right edge, in page px. */
interface Piece {
  text: string
  direction: Direction
  x: number
  top: number
  height: number
  width: number
  edges: [number, number][]
  /** lowercase letters in small caps, drawn as smaller capitals */
  small?: boolean
  fit?: Fit | undefined
}

/** The curly quotes: East Asian and Latin text share their characters, not their glyphs. */
export const isQuote = (text: string) => /^[‘’“”]$/.test(text)

/** A narrow mark may also be its font's own (MS PGothic's): `drawWords` knows the glyph. */
function fitOf(char: string, width: number, square: number): Fit | undefined {
  if (isQuote(char)) {
    // a font's East Asian quotes fill a square or, trimmed, its half, which Chromium rounds to
    // whole pixels; Latin ones are narrower
    const wide = width > square * 0.9 || Math.abs(width - square / 2) < 1
    return wide ? (/\p{Pi}/u.test(char) ? 'start' : 'end') : undefined
  }
  if (char.codePointAt(0)! < 0x2e80) return undefined
  // less than that in wider letters does not show, and keeps the words of a line whole
  if (width > square * 1.03) return 'gap'
  if (width > square * 0.75 || !/\p{P}/u.test(char)) return undefined
  return /[\p{Ps}\p{Pi}]/u.test(char) ? 'start' : 'end'
}

interface TextContext {
  text: string
  offsets: Map<Text, number>
  direction: Direction
  rtl: boolean
}

/** Inline style spans share paragraph bidi context; isolates start their own. */
function textContext(
  node: Text,
  page: HTMLElement,
  view: Window,
  cache: Map<Element, TextContext>,
) {
  let root = node.parentElement!
  while (root !== page && root.parentElement) {
    const style = view.getComputedStyle(root)
    if (style.unicodeBidi.includes('isolate')) break
    if (style.display && !['inline', 'contents'].includes(style.display)) break
    root = root.parentElement
  }
  let context = cache.get(root)
  if (!context) {
    context = {
      text: '',
      offsets: new Map(),
      direction: view.getComputedStyle(root).direction === 'rtl' ? 'rtl' : 'ltr',
      rtl: false,
    }
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (
      let child = walker.nextNode() as Text | null;
      child;
      child = walker.nextNode() as Text | null
    ) {
      context.offsets.set(child, context.text.length)
      context.text += child.data
    }
    context.rtl = bidiRuns(context.text, context.direction).some((run) => run.direction === 'rtl')
    cache.set(root, context)
  }
  return context
}

/** The node's words as the browser laid them out, split where a line wraps. */
function measureWords(
  node: Text,
  origin: DOMRect,
  context: TextContext,
  perCharacter = false,
  /** the gap text-autospace adds after a character before an ideograph boundary */
  gap = 0,
  /** the node's letters as `text-transform` shows them, by offset */
  shown: string[] | null = null,
  /** the advance of an East Asian letter that is not fitted */
  square = 0,
): Piece[] {
  const range = node.ownerDocument.createRange()
  const text = node.data
  const offset = context.offsets.get(node)!
  const lines: {
    start: number
    end: number
    chars: { at: number; char: string; rect: DOMRect }[]
  }[] = []
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  for (const { segment, index } of graphemes.segment(text)) {
    range.setStart(node, index)
    range.setEnd(node, index + segment.length)
    const boxes = Array.from(range.getClientRects())
    // Chromium reports the hyphen it draws at an automatic or soft-hyphen break with the
    // letters on both sides of the break: the first letter of the next line also gets the
    // hyphen's box on the line above, which would pull it up onto that line
    const own = boxes.filter((box) => Math.abs(box.top - boxes.at(-1)!.top) <= 1)
    const measured = bounds(own)
    const last = lines.at(-1)
    const hyphen = bounds(boxes.filter((box) => !own.includes(box)))
    const lastChar = last?.chars.at(-1)
    if (hyphen && last && lastChar && lastChar.char !== '-')
      if (Math.abs(hyphen.top - last.chars[0]!.rect.top) <= 1)
        last.chars.push({ at: lastChar.at, char: '-', rect: hyphen })
    const previous = last?.chars.at(-1)?.rect
    // A browser can put a cluster's whole advance on its final mark or joiner.
    // Measure the cluster together, then retain every code point for shaping.
    const rect = measured ?? (/^[\p{M}\p{Cf}]+$/u.test(segment) ? previous : undefined)
    if (!rect) continue
    let line = last
    if (!line || Math.abs(rect.top - line.chars[0]!.rect.top) > 1) {
      line = { start: index, end: index, chars: [] }
      lines.push(line)
    }
    line.end = index + segment.length
    let at = index
    for (const char of segment) {
      // a soft hyphen has a box of its own only where the line breaks and it shows
      const shownHyphen = char.codePointAt(0) === 0xad && measured
      line.chars.push({ at, char: shownHyphen ? '-' : (shown?.[at] ?? char), rect })
      at += char.length
    }
    // the browser puts that gap inside this character's box: the word keeps its glyphs
    const next = context.text.codePointAt(offset + index + segment.length)
    if (gap > 0 && next !== undefined && autospaced(segment.codePointAt(0)!, next)) {
      const trimmed = DOMRect.fromRect({ ...rectFields(rect), width: rect.width - gap })
      for (const char of line.chars) if (char.rect === rect) char.rect = trimmed
    }
  }
  const out: Piece[] = []
  for (const line of lines) {
    // UBA resolves the entire paragraph, then reorders this wrapped line. PDF content
    // is emitted in logical order; the browser's rectangles provide visual placement.
    // a left-to-right paragraph without right-to-left text is one run (resolving it
    // again for every line of a long paragraph was a tenth of the text read)
    const runs =
      context.rtl || context.direction === 'rtl'
        ? bidiRuns(context.text, context.direction, offset + line.start, offset + line.end).sort(
            (a, b) => a.start - b.start,
          )
        : [{ start: offset + line.start, end: offset + line.end, direction: 'ltr' as const }]
    const keepSpaces = context.rtl
    // joined scripts keep their words whole: their letters shape together
    const split = perCharacter && !context.rtl
    for (const run of runs) {
      let piece: Piece | null = null
      let clusterRect: DOMRect | undefined
      let lastFit: Fit | undefined
      for (const { at, char, rect } of line.chars) {
        if (offset + at < run.start || offset + at >= run.end) continue
        const separateSpace = /\s/u.test(char) && !keepSpaces
        if (separateSpace || /[\r\n]/.test(char)) {
          piece = null
          if (char !== ' ' && char !== '\u00a0') continue
        }
        // a grapheme's code points share one rect: only a new cluster starts a piece
        if (split && rect !== clusterRect) piece = null
        const fit = split ? undefined : fitOf(char, rect.width, square)
        if (fit !== lastFit || fit === 'start' || fit === 'end') piece = null
        lastFit = fit
        clusterRect = rect
        const left = rect.left - origin.left
        const right = rect.right - origin.left
        if (!piece) {
          piece = {
            text: '',
            direction: run.direction,
            x: left,
            top: rect.top - origin.top,
            height: rect.height,
            width: 0,
            edges: [],
            fit,
          }
          out.push(piece)
        }
        const oldRight = piece.x + piece.width
        piece.x = Math.min(piece.x, left)
        piece.width = Math.max(oldRight, right) - piece.x
        piece.text += char
        // one edge per code point: "ß" becomes "SS" in the box the browser gave it
        for (const _ of char) piece.edges.push([left, right])
        // Explicit spaces preserve copied text without moving the adjacent words.
        if (separateSpace) piece = null
      }
    }
  }
  return out
}

/**
 * The gap text-autospace puts between ideographs and other letters or digits: 1/8 em,
 * added to the advance of the character before the boundary (Chromium).
 */
function autospaceGap(style: CSSStyleDeclaration): number {
  const value = style.getPropertyValue('text-autospace')
  if (!value || value === 'no-autospace') return 0
  return (parseFloat(style.fontSize) || 0) / 8
}

const IDEOGRAPH = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}]/u
/** letters and digits other than ideographs and full- or half-width forms (Hangul is wide) */
const ALNUM = /[\p{L}\p{Nd}]/u
const WIDE = /[\p{Script=Hangul}\uff00-\uffef]/u

function autospaceClass(codePoint: number): 'ideograph' | 'alnum' | null {
  const char = String.fromCodePoint(codePoint)
  if (IDEOGRAPH.test(char)) return /[\p{L}\p{N}]/u.test(char) ? 'ideograph' : null
  return ALNUM.test(char) && !WIDE.test(char) ? 'alnum' : null
}

/** Whether text-autospace spaces the boundary between these two characters. */
function autospaced(before: number, after: number): boolean {
  const a = autospaceClass(before)
  const b = autospaceClass(after)
  return a !== null && b !== null && a !== b
}

/** The box around the boxes that have a width, as a range's bounding rect. */
function bounds(boxes: DOMRect[]): DOMRect | undefined {
  const shown = boxes.filter((box) => box.width > 0)
  if (!shown.length) return undefined
  const left = Math.min(...shown.map((box) => box.left))
  const top = Math.min(...shown.map((box) => box.top))
  const right = Math.max(...shown.map((box) => box.right))
  const bottom = Math.max(...shown.map((box) => box.bottom))
  return DOMRect.fromRect({ x: left, y: top, width: right - left, height: bottom - top })
}

function rectFields(rect: DOMRect) {
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

/** Whether `style` makes its element the containing block of positioned descendants. */
function holdsPositioned(style: CSSStyleDeclaration, fixed: boolean): boolean {
  const set = (value: string | undefined) => !!value && value !== 'none'
  return (
    (!fixed && !!style.position && style.position !== 'static') ||
    set(style.transform) ||
    set(style.filter) ||
    set(style.perspective) ||
    /\b(?:paint|layout|strict|content)\b/.test(style.contain ?? '')
  )
}

/**
 * Where overflow-clipping ancestors cut the element, in page px. A positioned
 * box only meets the clips from its containing block up: a page-anchored box
 * in a column window escapes the window's clip, as the browser draws it.
 */
function clipOf(element: Element, page: Element, view: Window, origin: DOMRect): Rect | null {
  let clip: Rect | null = null
  // set while walking from an absolute/fixed box up to its containing block
  let escaping: 'absolute' | 'fixed' | null = null
  for (let e: Element | null = element; e && e !== page; e = e.parentElement) {
    const style = view.getComputedStyle(e)
    if (escaping && e !== element) {
      if (!holdsPositioned(style, escaping === 'fixed')) continue
      escaping = null
    }
    if (style.position === 'absolute' || style.position === 'fixed') escaping = style.position
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
    const r = e.getBoundingClientRect()
    const box = {
      left: r.left - origin.left,
      top: r.top - origin.top,
      right: r.right - origin.left,
      bottom: r.bottom - origin.top,
    }
    clip = clip
      ? {
          left: Math.max(clip.left, box.left),
          top: Math.max(clip.top, box.top),
          right: Math.min(clip.right, box.right),
          bottom: Math.min(clip.bottom, box.bottom),
        }
      : box
  }
  return clip
}

/** `rgb(…)` / `rgba(…)` → 0–1 channels and alpha. */
export function rgba(value: string): [number, number, number, number] | null {
  const m = /rgba?\(([^)]+)\)/.exec(value)
  if (!m) return null
  const parts = m[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number)
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null
  return [parts[0]! / 255, parts[1]! / 255, parts[2]! / 255, parts[3] ?? 1]
}
