// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { rangeSlot } from '../dom-range'
import { linesDown } from '../upright-rects'

const lineRange = rangeSlot()
const charRange = rangeSlot()
const anchorRange = rangeSlot()

/**
 * In-block text lines (first rect of each line): offset is the virtual in-block Y
 * after subtracting inline gaps; left/top are screen coordinates; node is the text
 * node owning the line's first rect (DOM anchor for viewport-independent positioning),
 * or an in-flow inline image element when the line holds no text (picture-only lines).
 * Text inside gaps (e.g. footnotes) doesn't count as lines.
 */
type DomLineRect = {
  offset: number
  /** virtual in-block Y of the line's lowest ink (same space as offset) */
  bottom: number
  left: number
  top: number
  node: Text | Element
}

export type DomLineRectsFn = (el: HTMLElement, zoomFactor: number) => DomLineRect[]

/**
 * Per-pass memo for domLineRects: one remeasure can query hundreds of cut anchors
 * against the same block, and each query re-walks every text rect (forced layout
 * reads). Scope the cache to a single pass — DOM/scroll are stable within it.
 */
export function createLineRectsCache(): DomLineRectsFn {
  const memo = new Map<HTMLElement, DomLineRect[]>()
  return (el, zoomFactor) => {
    let lines = memo.get(el)
    if (!lines) {
      lines = domLineRects(el, zoomFactor)
      memo.set(el, lines)
    }
    return lines
  }
}

/** In normal flow inside el (no floated/absolutely-positioned ancestor): only such
 *  content forms text lines — overlays and wrap-floats don't consume flow height. */
function inFlowWithin(node: Element, el: HTMLElement): boolean {
  for (let e: Element | null = node; e && e !== el; e = e.parentElement) {
    const cs = getComputedStyle(e)
    // jsdom leaves unset properties '' — treat as in flow
    if ((cs.float && cs.float !== 'none') || cs.position === 'absolute' || cs.position === 'fixed')
      return false
  }
  return true
}

export function domLineRects(el: HTMLElement, zoomFactor: number): DomLineRect[] {
  const gaps = Array.from(el.querySelectorAll('.page-gap-inline')).map((g) =>
    g.getBoundingClientRect(),
  )
  const gapAbove = (top: number) => gaps.reduce((s, g) => (g.top <= top ? s + g.height : s), 0)
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = lineRange()
  const rects: Array<{ r: DOMRect; node: Text | Element }> = []
  const raised: Array<{ r: DOMRect; node: Text }> = []
  const turn = linesDown(el)
  // the lines of a horizontal box beside vertical text are none of the text's
  const skip = `.page-gap, .page-float-host, .doc-box-in-text${el.matches('.doc-vert-block') ? ', .doc-textbox' : ''}`
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest(skip)) continue
    const isRaised = !!n.parentElement?.closest(RAISED_RUN)
    range.selectNodeContents(n)
    for (const r of range.getClientRects()) {
      if (!(r.height > 0 && r.width > 0)) continue
      ;(isRaised ? raised : rects).push({ r: turn(r), node: n as Text })
    }
  }
  // in-flow inline pictures form lines too (a picture-only paragraph has no text
  // rect at all, which used to leave over-page image stacks without break points)
  for (const im of Array.from(el.querySelectorAll('img'))) {
    if (im.closest('.page-gap, .page-float-host, .doc-box-in-text')) continue
    if (!inFlowWithin(im, el)) continue
    const r = im.getBoundingClientRect()
    if (r.height > 0 && r.width > 0) rects.push({ r: turn(r), node: im })
  }
  if (rects.length === 0) rects.push(...raised.splice(0))
  rects.sort((a, b) => a.r.top - b.r.top)
  const elTop = el.getBoundingClientRect().top
  const lines: DomLineRect[] = []
  let lineBottom = -Infinity
  for (const { r, node } of rects) {
    // glyph boxes taller than the line pitch (Batang-class KR faces: 1.45em
    // content area under a 1.3029 line) overlap the next line by a few px; a
    // rect the open line covers less than half of starts a new line
    const overlap = lineBottom - r.top
    if (overlap <= 1 || overlap < r.height / 2) {
      lines.push({
        offset: (r.top - elTop - gapAbove(r.top)) / zoomFactor,
        bottom: (r.bottom - elTop - gapAbove(r.top)) / zoomFactor,
        left: r.left,
        top: r.top,
        node,
      })
      lineBottom = r.bottom
    } else {
      lineBottom = Math.max(lineBottom, r.bottom)
      const last = lines[lines.length - 1]
      if (last) {
        last.bottom = Math.max(last.bottom, (r.bottom - elTop - gapAbove(r.top)) / zoomFactor)
        if (r.left < last.left) last.left = r.left
        // text anchors the line whenever it has any (image rects only stand in
        // on text-less lines; char anchors keep RTL/offset resolution exact)
        if (last.node instanceof Element && !(node instanceof Element)) {
          last.node = node
          last.top = r.top
        } else if (
          !(node instanceof Element) &&
          node.compareDocumentPosition(last.node) & node.DOCUMENT_POSITION_FOLLOWING
        )
          // the rects come by their tops: a space in a font with a taller box comes before
          // the line's first word, which a page turn at the space left on the page before
          last.node = node
      }
    }
  }
  // a raised or lowered run (a footnote mark) belongs to the line its middle is in, and
  // its ink widens that line: by the top alone a superscript joined the line above, and
  // a page turn between the two cut the mark in half
  for (const { r } of raised) {
    const off = (y: number) => (y - elTop - gapAbove(r.top)) / zoomFactor
    const mid = off((r.top + r.bottom) / 2)
    let line = lines[0]
    for (const ln of lines) if (ln.offset <= mid) line = ln
    if (!line) continue
    line.offset = Math.min(line.offset, off(r.top))
    line.bottom = Math.max(line.bottom, off(r.bottom))
  }
  return lines
}

/** runs drawn above or below the baseline: line-height 0 in the page CSS (doc-style-css.ts) */
const RAISED_RUN =
  'sup, sub, [style*="vertical-align:super"], [style*="vertical-align: super"], [style*="vertical-align:sub"], [style*="vertical-align: sub"]'

/**
 * Convert DOM text-rect lines into safe line-break boundaries.
 *
 * The first rect is the glyph box inside the first line box, so its top can be
 * a few pixels below the block top. Treating it as a boundary creates a phantom
 * first line and lets pagination clip through glyphs. Only subsequent line
 * starts are valid page-break positions.
 *
 * A boundary sits midway between the previous line's ink bottom and the next
 * line's ink top (like cellCutYs), not at the ink top itself: a cut at the ink
 * top leaves zero clearance, and print rasterization (PDF y quantizes to
 * device pixels) slices the next line's glyph tops onto the page bottom
 * (prod100r4 088/099/049). Overlapping ink keeps the old ink-top cut.
 */
export function lineBreakBoundaries(lines: Array<{ offset: number; bottom: number }>): number[] {
  return lines
    .slice(1)
    .map((ln, i) => Math.min(ln.offset, (lines[i].bottom + ln.offset) / 2))
    .filter((off) => off > 0.5)
}

/** DOM anchor of a line start: the line's first text node + character offset within it
 *  (feed to view.posAtDOM), or the line's inline image element on text-less lines. */
export interface LineAnchor {
  node: Text | Element
  charOffset: number
  /** a page turn no line starts at (an element anchor only): its Y, px at 100 % zoom
   *  below the element's top; drawn as a cut overlay (syncCutOverlays) */
  dy?: number
}

/** whether `mark`, which comes right before the anchor in `el`, stands on the anchor's line */
export function isOnLine(mark: Element, { node, charOffset }: LineAnchor, el: HTMLElement) {
  const range = charRange()
  if (node instanceof Element) range.selectNode(node)
  else {
    range.setStart(node, charOffset)
    range.setEnd(node, Math.min(charOffset + 1, node.length))
  }
  const turn = linesDown(el)
  const { top } = turn(range.getBoundingClientRect())
  return inFlowWithin(mark, el) && turn(mark.getBoundingClientRect()).bottom > top + 1
}

/** Element an anchor hangs off (the element itself, or the text node's parent). */
export function anchorElement(a: LineAnchor): Element | null {
  return a.node instanceof Element ? a.node : a.node.parentElement
}

/**
 * Character offset within a text node where the line whose top is lineTop begins.
 * Uses per-character Range rects (layout data, not viewport hit-testing), so it works
 * for lines scrolled outside the viewport — posAtCoords/caretRangeFromPoint do not:
 * off-screen coordinates resolve to degenerate document positions, which used to drop
 * in-table cut markers before the table's first row where they inflate the canvas
 * table by an anonymous-row line-height and skew all pagination measurement below.
 */
function lineStartCharOffset(node: Text, lineTop: number, turn: (r: DOMRect) => DOMRect): number {
  const len = node.length
  if (len === 0) return 0
  const range = charRange()
  const topAt = (i: number): number => {
    range.setStart(node, i)
    range.setEnd(node, i + 1)
    for (const r of range.getClientRects()) if (r.height > 0) return turn(r).top
    // collapsed characters (e.g. wrap-point whitespace) have no rect: treat as belonging to an earlier line
    return -Infinity
  }
  // first character at/below the line top (character tops are non-decreasing in flowing text)
  let lo = 0
  let hi = len - 1
  let ans = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (topAt(mid) >= lineTop - 1) {
      ans = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }
  return ans
}

const toAnchor = (ln: { node: Text | Element; top: number }, el: HTMLElement): LineAnchor =>
  ln.node instanceof Element
    ? { node: ln.node, charOffset: 0 }
    : { node: ln.node, charOffset: lineStartCharOffset(ln.node, ln.top, linesDown(el)) }

/**
 * DOM anchor of the line start matching an in-block virtual Y (offsetInBlock)
 * (used to position mid-paragraph page-break decorations).
 * Returns null when no matching line is found (non-text block / hard pixel cut point).
 */
export function lineStartAnchor(
  el: HTMLElement,
  offsetInBlock: number,
  zoomFactor: number,
  rectsOf: DomLineRectsFn = domLineRects,
): LineAnchor | null {
  for (const ln of rectsOf(el, zoomFactor)) {
    if (Math.abs(ln.offset - offsetInBlock) < 1.5) return toAnchor(ln, el)
  }
  return null
}

/**
 * DOM anchor of the text a page or column break inside el opens, when that text's ink top
 * is offsetInBlock: measureBlocks reports such a cut (innerBreaks) at the first rect after the
 * break, which can sit below the line's top when a taller run (a big tab, a superscript)
 * shares the line, so lineStartAnchor finds no line there. Null when no break matches.
 */
export function breakLineAnchor(
  el: HTMLElement,
  offsetInBlock: number,
  zoomFactor: number,
): LineAnchor | null {
  const gaps = Array.from(el.querySelectorAll('.page-gap-inline')).map((g) =>
    g.getBoundingClientRect(),
  )
  const gapAbove = (top: number) => gaps.reduce((s, g) => (g.top <= top ? s + g.height : s), 0)
  const elTop = el.getBoundingClientRect().top
  const range = lineRange()
  for (const br of Array.from(el.querySelectorAll('.doc-page-br, .doc-col-br'))) {
    if (br.closest('td, th, .doc-textbox')) continue
    range.setStartAfter(br)
    range.setEnd(el, el.childNodes.length)
    const line = Array.from(range.getClientRects?.() ?? []).find((r) => r.height > 0 && r.width > 0)
    if (!line) continue
    const first = linesDown(el)(line)
    const off = (first.top - elTop - gapAbove(first.top)) / zoomFactor
    if (Math.abs(off - offsetInBlock) >= 1.5) continue
    // the first text after the break that lays out: the page turn goes before it
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    walker.currentNode = br
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement?.closest('.page-gap, .page-float-host')) continue
      range.selectNodeContents(n)
      if (Array.from(range.getClientRects?.() ?? []).some((r) => r.height > 0 && r.width > 0))
        return { node: n as Text, charOffset: 0 }
    }
  }
  return null
}

/** DOM anchor of the first line at or after (≥) a given in-block Y: used by in-row cut points (cuts in inter-line gaps) to locate the next page's first line */
export function nextLineAnchor(
  el: HTMLElement,
  offsetInBlock: number,
  zoomFactor: number,
  rectsOf: DomLineRectsFn = domLineRects,
): LineAnchor | null {
  for (const ln of rectsOf(el, zoomFactor)) {
    if (ln.offset >= offsetInBlock - 1.5) return toAnchor(ln, el)
  }
  return null
}

/** Screen top of a cut anchor's line (the char rect at the anchor, else its parent box) */
function anchorLineTop(a: LineAnchor): number | null {
  if (a.node instanceof Element) return a.node.getBoundingClientRect().top
  if (a.node.length > 0) {
    const range = anchorRange()
    range.setStart(a.node, Math.min(a.charOffset, a.node.length - 1))
    range.setEnd(a.node, Math.min(a.charOffset + 1, a.node.length))
    // jsdom has no Range.getClientRects: fall through to the parent box
    for (const r of range.getClientRects?.() ?? []) if (r.height > 0) return r.top
  }
  return a.node.parentElement?.getBoundingClientRect().top ?? null
}

/** Bottom (screen px) of a cell's content boxes (direct block children, pagination
 *  widgets excluded); -Infinity when the cell has no measurable content.
 *  Text-less blocks holding only spacer-gif struts (≤2px in one dimension, the
 *  HTML-era invisible layout filler) don't count as content. */
function cellContentBottom(cell: Element): number {
  let bottom = -Infinity
  for (const child of Array.from(cell.children)) {
    if (
      child.classList.contains('page-gap') ||
      child.classList.contains('page-gap-cut') ||
      child.classList.contains('page-float-host')
    )
      continue
    if ((child.textContent ?? '').trim() === '' && !child.querySelector('table, svg')) {
      const imgs = Array.from(child.querySelectorAll('img'))
      const isStrut = (im: Element) => {
        const r = im.getBoundingClientRect()
        return r.width <= 2.5 || r.height <= 2.5
      }
      // img-less empty blocks are NOT skipped: they still take real height
      // (an empty every() would be vacuously true) — measure them below
      if (imgs.length > 0 && imgs.every(isStrut)) continue
    }
    const r = child.getBoundingClientRect()
    if (r.height > 0 || r.width > 0) bottom = Math.max(bottom, r.bottom)
  }
  return bottom
}

/** In-row cut decoration policy: a single-cell row can host a real inline gap band
 *  (one cell spans the whole cut) — returns that cell. A multi-cell row can too when
 *  every other cell's content ends above the cut (nothing at the band's y to
 *  misalign — HTML→docx layout tables put whole articles in one cell next to
 *  spacer-gif sliver cells); otherwise the zero-height cut marker stays (same-y
 *  bands across cells are not modeled) — returns null. */
export function singleCutCell(row: Element | null, anchor?: LineAnchor | null): Element | null {
  const cells = row
    ? Array.from(row.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH')
    : []
  if (cells.length === 1) return cells[0]
  if (cells.length === 0 || !anchor) return null
  const anchorCell = anchorElement(anchor)?.closest('td, th')
  const host = anchorCell && cells.find((c) => c === anchorCell || c.contains(anchorCell))
  if (!host) return null
  const cutTop = anchorLineTop(anchor)
  if (cutTop === null) return null
  for (const c of cells) {
    if (c !== host && cellContentBottom(c) > cutTop + 1) return null
  }
  return host
}
