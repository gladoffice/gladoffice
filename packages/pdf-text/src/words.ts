// SPDX-License-Identifier: Apache-2.0
/**
 * The words of a laid-out page (docs/spec/editors.md, Sheets, Formats and output): where
 * the browser put each word, its font, size and colour. The text read is then hidden, so
 * a picture of the page keeps everything else and `pdf.ts` draws the words over it as
 * real PDF text. Text no embeddable face can draw, rotated text and text in SVG stays in
 * the picture.
 */

/** A face the PDF can embed: a TTF file of our own origin. */
export interface FaceSource {
  url: string
  bold: boolean
  italic: boolean
}

/** One word to draw, in CSS px from the page's top left. */
export interface Word {
  text: string
  x: number
  /** the line box of the word's characters */
  top: number
  height: number
  width: number
  /** font size in page px (the print scale applied) */
  size: number
  color: [number, number, number, number]
  face: FaceSource
  /** synthetic bold for a face without a bold style */
  fakeBold: boolean
  clip: Rect | null
}

interface Rect {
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
 * Reads the words of `page` that show on it and hides the text it read (each text node
 * wrapped in a transparent span). Words outside the page or cut away by an overflow
 * clip are neither read nor hidden: drawn as text, search and copy would still find
 * them. Returns the words in page px.
 */
export async function readWords(
  page: HTMLElement,
  choose: FaceChooser,
  load: FaceLoader,
): Promise<Word[]> {
  const doc = page.ownerDocument
  const view = doc.defaultView!
  const origin = page.getBoundingClientRect()
  const words: Word[] = []
  const hide: Text[] = []
  const walker = doc.createTreeWalker(page, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data
    if (!text.trim()) continue
    const element = node.parentElement
    if (!element || element.closest('svg')) continue
    const style = view.getComputedStyle(element)
    if (style.visibility !== 'visible' || !upright(element, page, view)) continue
    const color = rgba(style.color)
    if (!color || color[3] === 0) continue
    const clip = clipOf(element, page, view, origin)
    // pieces as laid out: a word wrapped mid-word or right-to-left text splits further
    const pieces = measureWords(node, origin).filter((word) => showsOnPage(word, clip, origin))
    if (!pieces.length) continue
    // a piece no face can draw leaves the whole node in the page picture
    const faces = await facesFor(
      pieces.map((word) => word.text),
      choose(style),
      load,
    )
    if (!faces) continue
    const scale = element.offsetWidth
      ? element.getBoundingClientRect().width / element.offsetWidth
      : 1
    const size = parseFloat(style.fontSize) * (Number.isFinite(scale) && scale > 0 ? scale : 1)
    const bold = Number(style.fontWeight) >= 600
    for (const word of pieces) {
      const face = faces.get(word.text)
      if (!face) continue
      words.push({
        ...word,
        size,
        color,
        face,
        fakeBold: bold && !face.bold,
        clip,
      })
    }
    hide.push(node)
  }
  for (const node of hide) {
    const span = doc.createElement('span')
    span.style.cssText = 'color:transparent!important;-webkit-text-fill-color:transparent!important'
    node.replaceWith(span)
    span.append(node)
  }
  return words
}

/** Some of the word lies inside both the page and its clip. */
function showsOnPage(
  word: { x: number; top: number; width: number; height: number },
  clip: Rect | null,
  page: DOMRect,
): boolean {
  const left = Math.max(clip?.left ?? 0, 0)
  const top = Math.max(clip?.top ?? 0, 0)
  const right = Math.min(clip?.right ?? page.width, page.width)
  const bottom = Math.min(clip?.bottom ?? page.height, page.height)
  return (
    word.x < right &&
    word.x + word.width > left &&
    word.top < bottom &&
    word.top + word.height > top
  )
}

/** No rotation or skew between the element and the page (a scale is fine). */
function upright(element: Element, page: Element, view: Window): boolean {
  for (let e: Element | null = element; e && e !== page; e = e.parentElement) {
    const style = view.getComputedStyle(e)
    if (style.writingMode && !style.writingMode.startsWith('horizontal')) return false
    const t = style.transform
    if (t && t !== 'none') {
      const m = /matrix\(([^)]+)\)/.exec(t)?.[1]?.split(',').map(Number)
      if (!m || Math.abs(m[1]!) > 1e-6 || Math.abs(m[2]!) > 1e-6) return false
    }
  }
  return true
}

/** For each piece of text, the face that draws all its characters; null when one has none. */
async function facesFor(
  pieces: string[],
  sources: FaceSource[],
  load: FaceLoader,
): Promise<Map<string, FaceSource> | null> {
  const out = new Map<string, FaceSource>()
  for (const piece of pieces) {
    if (out.has(piece)) continue
    let found: FaceSource | null = null
    for (const source of sources) {
      const face = await load(source)
      if (face && Array.from(piece).every((c) => face.has(c.codePointAt(0)!))) {
        found = source
        break
      }
    }
    if (!found) return null
    out.set(piece, found)
  }
  return out
}

/** The node's words as the browser laid them out, split where a line wraps. */
function measureWords(
  node: Text,
  origin: DOMRect,
): { text: string; x: number; top: number; height: number; width: number }[] {
  const range = node.ownerDocument.createRange()
  const out: { text: string; x: number; top: number; height: number; width: number }[] = []
  const text = node.data
  let current: { text: string; x: number; top: number; height: number; right: number } | null = null
  const flush = () => {
    if (current?.text)
      out.push({
        text: current.text,
        x: current.x - origin.left,
        top: current.top - origin.top,
        height: current.height,
        width: current.right - current.x,
      })
    current = null
  }
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i)!
    const length = cp > 0xffff ? 2 : 1
    const char = text.slice(i, i + length)
    if (/\s/.test(char)) {
      flush()
      i += length
      continue
    }
    range.setStart(node, i)
    range.setEnd(node, i + length)
    const rect = range.getClientRects()[0]
    i += length
    if (!rect || rect.width === 0) {
      // a combining mark has no advance of its own: it draws over the letter before it
      if (current && /\p{M}/u.test(char)) current.text += char
      continue
    }
    // a new line, or a gap the layout put in (justified text)
    if (current && (Math.abs(rect.top - current.top) > 1 || rect.left < current.right - 1)) flush()
    if (!current) current = { text: '', x: rect.left, top: rect.top, height: rect.height, right: 0 }
    current.text += char
    current.right = rect.right
  }
  flush()
  return out
}

/** Where overflow-clipping ancestors cut the element, in page px. */
function clipOf(element: Element, page: Element, view: Window, origin: DOMRect): Rect | null {
  let clip: Rect | null = null
  for (let e: Element | null = element; e && e !== page; e = e.parentElement) {
    const style = view.getComputedStyle(e)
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
