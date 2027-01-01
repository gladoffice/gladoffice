// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommentInfo, SectionInfo } from '@gladoffice/docx-engine'
import { decodeEntities } from '@gladoffice/docx-engine'
import {
  anchorShiftPx,
  columnLayoutSpecs,
  columnPlaces,
  outerTableRows,
  sectionVertical,
  splitIndent,
  windowSelector,
  verticalBlockShift,
  verticalExtentPx,
  verticalFloatCarriers,
  verticalTextSpecs,
  besideBoxes,
  type BlockBox,
  type FloatBox,
  type PageSlice,
  type PageTablePiece,
  type SectionGeom,
} from '@gladoffice/docs-core/pagination'
import { flowRects } from '@gladoffice/docs-core/upright-rects'

import type { EditorView } from '@tiptap/pm/view'
import {
  anchorPointFor,
  revGroupsOf,
  visiblePointNear,
  type AnchorBlock,
  type AnchorPoint,
} from '@gladoffice/docs-core/editor/margin-annotations'

/**
 * Word's print-markup geometry (measured against Word for Mac PDF output):
 * the sheet is laid out on a virtual page widened by a markup strip, the whole
 * thing is scaled uniformly to fit the paper width and centered vertically,
 * and balloons keep their anchor's unscaled Y. On A4 that comes out to
 * k ≈ 0.745 with the gray strip running from the content's right edge.
 */
export const MARKUP_EXTRA_W = 272

export const MARKUP_BAND_GUTTER = 8

export const BUBBLE_ENTRY = 40

export const BUBBLE_RIGHT_PAD = 24

export const BUBBLE_STACK_GAP = 8

const BUBBLE_FONT_PX = 12

export const BUBBLE_LINE_H = 16

const BUBBLE_PAD_H = 12

/** revision balloons (.pv-rev-bubble): 11px/14px text, 2px padding, 1px border */
const REV_FONT_PX = 11

export const REV_LINE_H = 14

export const REV_PAD_H = 6

export const REV_STACK_GAP = 3

export const REV_TEXT_MAX = 300

/** an open comment thread's anchor, in clone flow coordinates; `no` is the
 *  Word print number (document order over all open threads — including
 *  balloon-suppressed ones, which still consume their number) */
export type CommentSpot = { id: string; no: number; top: number; endX: number; endY: number }

/** a tracked revision that lives in a balloon (deletion / format change), in
 *  clone flow coordinates; the leader leaves the revision point (endX, endY) */
export type RevSpot = {
  key: string
  kind: 'del' | 'fmt'
  text: string
  top: number
  endX: number
  endY: number
}

/** one comment-range marker in the parsed block list: owning block, offset in
 *  its XML (document order within the block), and whether it sits inside a
 *  w:tbl (depth-aware — the block may be an SDT-wrapped table or a paragraph
 *  hosting a textbox table) */
type MarkerSpot = { docxIndex: number; off: number; inTbl: boolean }

/**
 * Range markers per comment id, from one scan over the parsed blocks. `start`
 * prefers w:commentRangeStart (falling back to the bare reference), `end`
 * prefers w:commentRangeEnd, matching where Word aligns the balloon and drops
 * the leader.
 */
function scanCommentMarkers(
  blocks: AnchorBlock[] | undefined,
): Map<string, { start?: MarkerSpot; end?: MarkerSpot; ref?: MarkerSpot }> {
  const map = new Map<string, { start?: MarkerSpot; end?: MarkerSpot; ref?: MarkerSpot }>()
  if (!blocks) return map
  const re = /<w:tbl[\s>]|<\/w:tbl>|<w:comment(RangeStart|RangeEnd|Reference)\b[^>]*w:id="([^"]+)"/g
  for (const b of blocks) {
    if (b.docxIndex == null || !b.originalXml) continue
    re.lastIndex = 0
    let depth = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(b.originalXml)) !== null) {
      if (m[0].startsWith('</w:tbl')) depth = Math.max(0, depth - 1)
      else if (m[0].startsWith('<w:tbl')) depth += 1
      else {
        const id = m[2]
        const kind = m[1] === 'RangeStart' ? 'start' : m[1] === 'RangeEnd' ? 'end' : 'ref'
        const entry = map.get(id) ?? {}
        if (!entry[kind]) {
          entry[kind] = { docxIndex: b.docxIndex, off: m.index, inTbl: depth > 0 }
          map.set(id, entry)
        }
      }
    }
  }
  return map
}

/**
 * Open comment threads → print spots, measured against the neutralized canvas.
 * In-paragraph ranges anchor to their .doc-comment spans; ranges without a
 * mark (cross-paragraph, image blocks, table cells) fall back to the marker's
 * block. Numbering and stacking follow document order of the range start,
 * like Word — a geometric sort inverts same-line neighbors (the tie would
 * break on the range END), and dropped threads would shift later numbers.
 */
export function measureCommentSpots(
  pm: HTMLElement,
  comments: CommentInfo[],
  blocks: AnchorBlock[] | undefined,
  origin: number,
  factor: number,
  pmContentLeft: number,
): CommentSpot[] {
  // a thread marked across differently-formatted runs spans several
  // .doc-comment elements: the balloon aligns to the first one, the leader
  // leaves the last one (Word connects at the range end)
  const firstSpanOf = new Map<string, HTMLElement>()
  const lastSpanOf = new Map<string, HTMLElement>()
  for (const span of pm.querySelectorAll<HTMLElement>('.doc-comment')) {
    for (const id of (span.dataset.commentIds ?? '').split(' ')) {
      if (!id) continue
      if (!firstSpanOf.has(id)) firstSpanOf.set(id, span)
      lastSpanOf.set(id, span)
    }
  }
  const markers = scanCommentMarkers(blocks)
  const blockElOf = (spot: MarkerSpot | undefined): HTMLElement | null =>
    spot ? pm.querySelector<HTMLElement>(`[data-idx="${String(spot.docxIndex)}"]`) : null
  type Measured = CommentSpot & {
    spanEl: HTMLElement | null
    orderEl: HTMLElement
    /** range-start offset in the order block's XML; +Infinity until a session
     *  thread (no parsed marker) is interpolated among its block's file threads */
    pos: number
    balloon: boolean
  }
  const measured: Measured[] = []
  const read = flowRects(pm)
  for (const c of comments) {
    if (c.parentId || c.done) continue
    const mk = markers.get(c.id)
    const startSpot = mk?.start ?? mk?.ref
    const endSpot = mk?.end ?? mk?.ref
    const spanEl = firstSpanOf.get(c.id) ?? null
    let el = spanEl
    let endEl = lastSpanOf.get(c.id) ?? el
    let balloon = true
    if (!el) {
      const startEl = blockElOf(startSpot)
      if (!startEl) continue
      el = startEl
      endEl = blockElOf(endSpot) ?? startEl
      // Word prints no balloon when the range touches table cells, but the
      // thread still consumes its number
      balloon = !(startSpot?.inTbl || endSpot?.inTbl)
    }
    const rects = [...el.getClientRects()].filter((r) => r.height > 0)
    if (rects.length === 0) continue
    const endRects = [...(endEl?.getClientRects() ?? [])].filter((r) => r.height > 0)
    const first = read(rects[0])
    const last = read(endRects[endRects.length - 1] ?? rects[rects.length - 1])
    // order key = owning block + range-start offset in its XML (exact document
    // order); session threads have no marker and group under their span's block
    const orderEl =
      blockElOf(startSpot) ?? spanEl?.closest<HTMLElement>('[data-idx]') ?? (el as HTMLElement)
    measured.push({
      id: c.id,
      no: 0,
      top: (first.top - origin) / factor,
      endX: (last.right - pmContentLeft) / factor,
      endY: (last.bottom - origin) / factor - 1,
      spanEl,
      orderEl,
      pos: startSpot?.off ?? Number.POSITIVE_INFINITY,
      balloon,
    })
  }
  const domBefore = (a: HTMLElement, b: HTMLElement) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  // session threads take a position interpolated among the same block's
  // marker-backed threads (span DOM order is range-start order): a pairwise
  // block-vs-span comparison instead would rank the ancestor block first —
  // and mixing keys per pair breaks the sort's transitivity
  for (const m of measured) {
    if (Number.isFinite(m.pos) || !m.spanEl) continue
    let prev = Number.NEGATIVE_INFINITY
    let next = Number.POSITIVE_INFINITY
    let pin = Number.POSITIVE_INFINITY
    // provable bounds: file threads whose own span orders against this one;
    // a shared first span (overlapping ranges on one mark) pins the session
    // range start at that span's document position
    for (const o of measured) {
      if (o === m || o.orderEl !== m.orderEl || !Number.isFinite(o.pos) || !o.spanEl) continue
      if (o.spanEl === m.spanEl) pin = Math.min(pin, o.pos)
      else if (domBefore(o.spanEl, m.spanEl)) prev = Math.max(prev, o.pos)
      else next = Math.min(next, o.pos)
    }
    if (Number.isFinite(pin)) {
      // just after the pinning thread: its loaded Word number stays stable,
      // and markers later in the block XML stay after the session thread
      m.pos = pin + 0.5
      continue
    }
    // spanless fallbacks it cannot be ordered against: keep their Word
    // numbers stable by sorting after them, within the provable window
    for (const o of measured) {
      if (o === m || o.orderEl !== m.orderEl || !Number.isFinite(o.pos) || o.spanEl) continue
      if (o.pos < next) prev = Math.max(prev, o.pos)
    }
    if (Number.isFinite(prev) && Number.isFinite(next)) m.pos = (prev + next) / 2
    else if (Number.isFinite(prev)) m.pos = prev + 0.5
    else if (Number.isFinite(next)) m.pos = next - 0.5
  }
  measured.sort((a, b) => {
    if (a.orderEl !== b.orderEl) return domBefore(a.orderEl, b.orderEl) ? -1 : 1
    if (a.pos !== b.pos) return a.pos - b.pos
    if (a.spanEl && b.spanEl && a.spanEl !== b.spanEl) return domBefore(a.spanEl, b.spanEl) ? -1 : 1
    return a.top - b.top || a.endX - b.endX
  })
  measured.forEach((m, i) => {
    m.no = i + 1
  })
  return measured
    .filter((m) => m.balloon)
    .map(({ id, no, top, endX, endY }) => ({ id, no, top, endX, endY }))
}

/**
 * Balloon revisions (All Markup print view: deletions and format changes have
 * left the text flow) → print spots. Marked text comes from the editor
 * document, anchored where the hidden run sat; protected blocks (TOC entries,
 * field results) carry no marks, so their deleted runs come from the XML,
 * anchored at the block's last line.
 */
export function measureRevisionSpots(
  view: EditorView | null,
  pm: HTMLElement,
  blocks: AnchorBlock[] | undefined,
  origin: number,
  factor: number,
  pmContentLeft: number,
): RevSpot[] {
  const spots: RevSpot[] = []
  const read = flowRects(pm)
  const inFlow = (p: AnchorPoint | null) =>
    p && read({ ...p, right: p.left, width: 0, height: p.bottom - p.top } as DOMRect)
  if (view) {
    for (const g of revGroupsOf(view.state.doc)) {
      const p = inFlow(anchorPointFor(view, pm, g.from))
      if (!p) continue
      spots.push({
        key: `m${g.from}`,
        kind: g.kind,
        text: g.text,
        top: (p.top - origin) / factor,
        endX: (p.left - pmContentLeft) / factor,
        endY: (p.bottom - origin) / factor - 1,
      })
    }
  }
  for (const b of blocks ?? []) {
    if (b.type !== 'passthrough' || b.docxIndex == null || !b.originalXml?.includes('<w:delText'))
      continue
    const el = pm.querySelector<HTMLElement>(`[data-idx="${String(b.docxIndex)}"]`)
    if (!el) continue
    const rects = [...el.getClientRects()].filter((r) => r.height > 0)
    // a collapsed (fully deleted) block anchors where it sat, like a deleted paragraph
    const p = inFlow(
      rects.length > 0
        ? {
            top: rects[0].top,
            bottom: rects[rects.length - 1].bottom,
            left: rects[rects.length - 1].right,
          }
        : visiblePointNear(el, pm),
    )
    if (!p) continue
    const text = Array.from(
      b.originalXml.matchAll(/<w:delText(?:\s[^>]*)?>([\s\S]*?)<\/w:delText>|<w:tab\/>/g),
      (m) => (m[1] === undefined ? ' ' : m[1]),
    ).join('')
    spots.push({
      key: `x${b.docxIndex}`,
      kind: 'del',
      text: decodeEntities(text.trim()),
      top: (p.top - origin) / factor,
      endX: (p.left - pmContentLeft) / factor,
      endY: (p.bottom - origin) / factor - 1,
    })
  }
  spots.sort((a, b) => a.top - b.top || a.endX - b.endX)
  return spots
}

type BubbleMetrics = { fontPx: number; lineH: number; padH: number }

const COMMENT_METRICS: BubbleMetrics = {
  fontPx: BUBBLE_FONT_PX,
  lineH: BUBBLE_LINE_H,
  padH: BUBBLE_PAD_H,
}

export const REV_METRICS: BubbleMetrics = {
  fontPx: REV_FONT_PX,
  lineH: REV_LINE_H,
  padH: REV_PAD_H,
}

/** width-weighted wrap estimate: bubbles are absolutely stacked before layout */
export function estimateBubbleHeight(text: string, innerW: number, m = COMMENT_METRICS): number {
  let w = 0
  let lines = 1
  for (const ch of text) {
    const wide = (ch.codePointAt(0) ?? 0) > 0x2e7f
    const cw = ch === '\n' ? Infinity : wide ? m.fontPx : m.fontPx * 0.55
    if (w + cw > innerW) {
      lines += 1
      w = ch === '\n' ? 0 : cw
    } else {
      w += cw
    }
  }
  return lines * m.lineH + m.padH
}

/** one balloon to stack on a page */
export type BalloonItem = {
  key: string
  /** anchor line top on the page (page coordinates) */
  anchorTop: number
  /** stacking position (see mergeBalloonLists) */
  seq: number
  endX: number
  height: number
  /** height once the page is crowded (one line, text clipped); absent = never compacts */
  compactHeight?: number
  /** always prints; non-sticky balloons are the ones Word routes to its overflow pane */
  sticky: boolean
}

/**
 * One stacking sequence from two lists that are each already in Word's order
 * (comments: document order; revisions: anchor order): merge by `orderTop`
 * (a monotonic stacking Y, so the lists' own order is kept), same-line ties
 * left to right, and number the result. Comparing positions across the two
 * lists would otherwise be arbitrary on a shared line.
 */
export function mergeBalloonLists<T extends { orderTop: number; endX: number }>(
  a: T[],
  b: T[],
): Array<T & { seq: number }> {
  const out: Array<T & { seq: number }> = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const x = a[i]
    const y = b[j]
    const takeA =
      !y || (!!x && (x.orderTop < y.orderTop || (x.orderTop === y.orderTop && x.endX <= y.endX)))
    const it = takeA ? a[i++] : b[j++]
    out.push({ ...it, seq: out.length })
  }
  return out
}

/**
 * Word's balloon stack: each balloon sits at its anchor or below the previous
 * one, then the stack is pulled up from the bottom so it ends inside the
 * content band (balloons may float above their anchor, leaders slant down).
 * A stack that still overflows compacts its compactable balloons, then drops
 * non-sticky ones from the end.
 */
export function stackBalloons<T extends BalloonItem>(
  items: T[],
  bandTop: number,
  bandBottom: number,
  gapOf: (it: T) => number,
): Array<T & { top: number; compact: boolean }> {
  let sorted = [...items].sort((a, b) => a.seq - b.seq)
  const layout = (compact: boolean) => {
    const hs = sorted.map((it) =>
      compact && it.compactHeight != null ? it.compactHeight : it.height,
    )
    const tops: number[] = []
    let prevBottom = -Infinity
    sorted.forEach((it, i) => {
      const top = Math.max(it.anchorTop, prevBottom + gapOf(it))
      tops.push(top)
      prevBottom = top + hs[i]
    })
    let limit = bandBottom
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (tops[i] + hs[i] > limit) tops[i] = limit - hs[i]
      limit = tops[i] - gapOf(sorted[i])
    }
    return { tops, hs, fits: sorted.length === 0 || tops[0] >= bandTop }
  }
  let compact = false
  let res = layout(false)
  if (!res.fits) {
    compact = true
    res = layout(true)
  }
  while (!res.fits) {
    const drop = sorted.map((it) => it.sticky).lastIndexOf(false)
    if (drop < 0) break
    sorted = sorted.filter((_, i) => i !== drop)
    res = layout(true)
  }
  // only sticky balloons left and still too tall: keep them stacked from the band top
  const shift = res.fits ? 0 : bandTop - res.tops[0]
  return sorted.map((it, i) => ({
    ...it,
    top: res.tops[i] + shift,
    compact: compact && it.compactHeight != null,
  }))
}

/** Snapshot of one top-level canvas block for pruned per-page clones (virtual gapless coordinates, layout px) */
export interface CloneChild {
  html: string
  vTop: number
  vBottom: number
  /** CSS margins (layout px): spacer heights must exclude them to keep flow positions exact */
  mt: number
  mb: number
  /** zero-height marker (hidden bookmarks etc.): always kept, never worth pruning */
  zero: boolean
  vertical?: boolean
  /** the blocks after it start where they would without it */
  float?: boolean
}

/** The canvas's blocks as clones, `origin` being where its flow begins on the screen. */
export function cloneChildren(pm: HTMLElement, origin: number, factor: number): CloneChild[] {
  const kids: CloneChild[] = []
  let gapAccum = 0
  const read = flowRects(pm)
  for (const [index, el] of (Array.from(pm.children) as HTMLElement[]).entries()) {
    const rect = read(el.getBoundingClientRect())
    if (el.classList.contains('page-gap') || el.classList.contains('page-float-host')) {
      gapAccum += rect.height
      continue
    }
    let innerGap = 0
    for (const g of el.querySelectorAll('.page-gap-inline'))
      innerGap += g.getBoundingClientRect().height
    const cs = window.getComputedStyle(el)
    const vTop = (rect.top - anchorShiftPx(el) * factor - origin - gapAccum) / factor
    const h = (rect.height - innerGap) / factor
    // a CSS float's in-table gaps grow only the float's own box (measureBlocks)
    const float =
      (el.classList.contains('doc-table-float-left') ||
        el.classList.contains('doc-table-float-right')) &&
      !el.classList.contains('doc-table-float-flow')
    if (!float) gapAccum += innerGap
    kids.push({
      html: cloneBlockHtml(el, index),
      vTop,
      vBottom: vTop + h,
      mt: el.matches('.doc-vert-block:not(.doc-vert-lead)') ? 0 : parseFloat(cs.marginTop) || 0,
      mb: parseFloat(cs.marginBottom) || 0,
      zero: rect.height <= 0,
      vertical: el.classList.contains('doc-vert-block'),
      ...(float ? { float } : {}),
    })
  }
  extendVerticalClones(kids)
  return kids
}

/** On a sheet a vertical block reaches as far as its room (verticalPageCss), whatever its margins. */
export function extendVerticalClones(kids: CloneChild[]): void {
  let last = -1
  kids.forEach((kid, i) => {
    if (kid.zero) return
    const end = kid.vTop - kid.mt
    if (last >= 0) Object.assign(kids[last], { vBottom: end, mb: 0 })
    if (last >= 0)
      for (const marker of kids.slice(last + 1, i))
        Object.assign(marker, { vTop: end, vBottom: end, mt: 0, mb: 0 })
    last = kid.vertical ? i : -1
  })
}

/**
 * Per-page full-document clones cost pages × doc DOM: Blink pays for every element of
 * every sheet's clone. A 300+-page document ran the renderer out of memory ("Promise was
 * collected"), a 112-page report of 87k elements carried 9.7 M nodes, and full clones of
 * a 38-page report (141k elements over its sheets) took 1.5 s of its 5.3 s PDF export.
 * Past this many cloned elements, pages switch to pruned clones: blocks outside the page
 * window collapse into fixed-height spacers (docs/spec/docs-pdf-export.md, Speed).
 */
const CLONE_PRUNE_ELEMENT_BUDGET = 100_000

/** window slack around a page (px): keeps neighbours whose floats/overflow bleed into the page */
export const CLONE_PRUNE_PAD = 2000

/** Per-page clones of the whole document are affordable only within the element budget. */
export function shouldPruneClones(pages: number, elements: number): boolean {
  return pages * elements >= CLONE_PRUNE_ELEMENT_BUDGET
}

/**
 * Canvas block → clone HTML. Phantom table rows (page-gap / repeated-header
 * widgets) are removed and rowspans restored to their source values
 * (data-base-rowspan): the canvas grows rowspans to bridge the phantom rows,
 * but the clone hides/drops them, so the grown spans would swallow real rows.
 */
export function cloneBlockHtml(el: HTMLElement, index: number): string {
  // the same block on every sheet, for the PDF's tags (document-accessibility.md, Part B)
  return blockHtml(el).replace(/^<[\w-]+/, (tag) => `${tag} data-pv-block="${index}"`)
}

function blockHtml(el: HTMLElement): string {
  if (
    !el.querySelector('tr.page-gap, tr.page-repeat-header, [data-base-rowspan], .doc-box-in-text')
  ) {
    return el.outerHTML
  }
  const tmp = el.cloneNode(true) as HTMLElement
  // Read as HTML, a block in the box would end the paragraph, and the words after it would lose its
  // width and format. The parser keeps that inside an applet, otherwise an unknown element today
  // (an object would do too, but browsers clip one).
  for (const box of Array.from(tmp.querySelectorAll('.doc-box-in-text'))) {
    const holder = document.createElement('applet')
    for (const { name, value } of Array.from(box.attributes)) holder.setAttribute(name, value)
    holder.append(...Array.from(box.childNodes))
    box.replaceWith(holder)
  }
  for (const tr of Array.from(tmp.querySelectorAll('tr.page-gap, tr.page-repeat-header'))) {
    tr.remove()
  }
  for (const td of Array.from(tmp.querySelectorAll('[data-base-rowspan]'))) {
    td.setAttribute('rowspan', td.getAttribute('data-base-rowspan')!)
  }
  return tmp.outerHTML
}

/** pruned clone for one page window: blocks intersecting [from-pad, to+pad] verbatim, pruned runs as spacers */
export function prunedCloneHtml(kids: CloneChild[], from: number, to: number): string {
  const lo = from - CLONE_PRUNE_PAD
  const hi = to + CLONE_PRUNE_PAD
  const parts: string[] = []
  // how far down the flow the kept blocks and the spacers reach
  let flowY = 0
  let pruned = false
  for (const [i, c] of kids.entries()) {
    if (!c.zero && (c.vBottom <= lo || c.vTop >= hi)) {
      pruned = true
      continue
    }
    if (pruned) {
      // spacer replaces the pruned run; its height re-derives the next block's
      // border-box top from the previous kept block's margin edge (spacers
      // suppress margin collapse, so both adjacent margins apply in full)
      const next = c.float ? kids.find((kid, k) => k > i && !kid.float) : undefined
      const top = Math.min(c.vTop - c.mt, next ? next.vTop - next.mt : Infinity)
      const h = Math.max(0, top - flowY)
      flowY += h
      parts.push(
        `<div class="pv-prune-spacer" style="margin:0;border:0;padding:0;height:${h}px"></div>`,
      )
      pruned = false
    }
    parts.push(c.html)
    // zero-height markers anchor positions too: skipping them here made every
    // following marker's spacer re-span the full distance from the last real
    // block, inflating the clone flow (blank pages past the drift)
    if (!c.float) flowY = c.vBottom + c.mb
  }
  return parts.join('')
}

/**
 * Page-pinned boxes (cover art) ride the full-document clone onto every page at
 * the same page coordinates; only the copy on the owning page (data-pin-page,
 * stamped on the canvas wrapper before cloning) may stay visible. Expressed as
 * CSS rules keep the visibility stable when a clone's HTML is replaced.
 * visibility (not display): a stray-run wrapper carries flow height the slices
 * were measured with, and hidden ink must not emit glyphs into the PDF layer.
 */
/**
 * Flow window owning an anchor on its page and the hoisted box's content-area
 * Y: the page window on plain pages, the anchor's column on regioned pages
 * (column-relative X boxes in a multi-column region are left to the column).
 */
export function hoistWindow(
  slice: PageSlice,
  anchorTop: number,
): { start: number; end: number; dy: number; multiCol: boolean } | null {
  if (!slice.regions) {
    return { start: slice.start, end: slice.end, dy: anchorTop - slice.start, multiCol: false }
  }
  for (const region of slice.regions) {
    for (const col of region.columns) {
      if (anchorTop >= col.start && anchorTop < col.end) {
        return {
          start: col.start,
          end: col.end,
          dy: region.top + anchorTop - col.start,
          multiCol: region.columns.length > 1,
        }
      }
    }
  }
  return null
}

/** Word keeps a paragraph-relative box on the paper: one whose top would land
 *  above the page edge is pushed down to it (boxOffsets = box top - anchor top) */
export function hoistPaperClamp(dy: number, topPx: number, boxOffsets: number[]): number {
  const top = Math.min(...boxOffsets.map((o) => topPx + dy + o))
  return top < 0 ? dy - top : dy
}

/** horizontal slot of a floating box's inline position (hoist CSS corrects each slot from column to page) */
export function hoistSlotOf(f: { el: HTMLElement }): 'left' | 'center' | 'right' | null {
  const st = f.el.getAttribute('style') ?? ''
  if (/(?:^|;)\s*left:\s*-?[\d.]+px/.test(st)) return 'left'
  if (/(?:^|;)\s*left:\s*50%/.test(st)) return 'center'
  if (/(?:^|;)\s*right:\s*0(?:px)?\s*(?:;|$)/.test(st)) return 'right'
  return null
}

const idxSel = (el: HTMLElement) => `[data-idx="${el.dataset.idx}"]`

/**
 * Vertical-text pages: every window clone carries the canvas' own-page translate
 * (--col-dx/dy), so per-page rules re-place each block against THIS page's
 * start (a paragraph continued from the previous page gets a negative offset and
 * its already-shown lines are clipped away, like those that run on past this page)
 * and hide the ride-along copies that belong to other pages, on horizontal pages too:
 * a box is taller than its room in the flow.
 */
export function verticalPageCss(
  blocks: BlockBox[],
  slices: PageSlice[],
  sections: SectionInfo[],
  geoms: SectionGeom[],
  floats: FloatBox[] = [],
): string {
  const rules: string[] = []
  const carriers = verticalFloatCarriers(floats, slices, geoms)
  // the canvas measured its rooms with the page gaps between the blocks: a sheet has none
  for (const { el, vertical } of verticalTextSpecs(blocks, slices, sections, geoms, floats))
    if (vertical)
      rules.push(
        `.pv-content > ${idxSel(el)}{--vert-mb:${vertical.marginBottomPx.toFixed(2)}px !important;}`,
      )
  const others = ['.doc-vert-block', ...Array.from(carriers.keys(), idxSel)].join(',')
  const draw = (slice: PageSlice, i: number, header: boolean, band = '') => {
    const si = Math.max(0, Math.min(slice.section, sections.length - 1))
    const mode = sectionVertical(sections[si]?.settings)
    const g = geoms[Math.min(si, geoms.length - 1)]
    const page = `.pv-page[data-pv-page="${i}"]${band}`
    if (!mode || !g || slice.regions) {
      rules.push(`${page} .pv-content > :is(${others}){visibility:hidden;}`)
      return
    }
    // the clip is the full body height (lines span it), so the window pad's
    // ride-along neighbours must not show: hide the addressable blocks and
    // reveal those intersecting this page (floated frames and other
    // horizontal blocks included; blocks without an index stay visible).
    // Canvas gap chrome (page / hf / notes gaps, cut marks, float hosts) has
    // no index and would paint inside the sheet: hide it too.
    const shift = slice.repeatHeader?.height ?? 0
    const content = `${page} .pv-content${header ? '.pv-repeat' : shift ? ':not(.pv-repeat)' : ''}`
    rules.push(
      `${content} > [data-idx],` +
        `${content} > :is([class*="page-gap"],.page-float-host){visibility:hidden;}`,
    )
    for (const b of blocks) {
      const bottom = b.top + b.height - (b.footnoteExtraPx ?? 0)
      if (!b.el || b.top >= slice.end - 0.5 || bottom <= slice.start + 0.5) continue
      const idx = b.el.dataset.idx
      if (idx === undefined || carriers.has(b.el)) continue
      const sel = `${content} > [data-idx="${idx}"]`
      if (!b.el.classList.contains('doc-vert-block')) {
        rules.push(`${sel}{visibility:visible;}`)
        continue
      }
      const { dx, dy } = verticalBlockShift(mode, g.contentHeight, b.top - slice.start, b)
      const x = mode === 'btLr' ? dx + shift : dx - shift
      // the lines of the pages before and after this one, at the box's start and end
      const from = b.top + (b.leadFoldPx ?? 0)
      const cut = [slice.start - from, from + verticalExtentPx(b) - slice.end].map((px) =>
        Math.max(0, px).toFixed(2),
      )
      if (mode === 'btLr') cut.reverse()
      const words = besideBoxes(b.el) ? `${sel} > .doc-textbox-stray` : sel
      // open along the lines, where a stop may hang at the end
      if (cut.some(Number))
        rules.push(`${words}{clip-path:inset(-1in ${cut[0]}px -1in ${cut[1]}px);}`)
      if (from < slice.start - 0.5) rules.push(`${sel} > .doc-textbox{visibility:hidden;}`)
      rules.push(
        `${sel}{visibility:visible;--pv-vdx:${x.toFixed(2)}px;--pv-vdy:${dy.toFixed(2)}px;}`,
      )
    }
    if (header) return
    for (const [el, carrier] of carriers)
      if (carrier.page === i)
        rules.push(`${content} > ${idxSel(el)}{visibility:visible;top:${carrier.dy.toFixed(2)}px;}`)
  }
  slices.forEach((slice, i) => {
    const { section } = slice
    const vertical = !!geoms[section].vertical
    const window = (part: PageSlice, band?: string) => {
      const h = part.repeatHeader
      if (h && vertical) draw({ start: h.top, end: h.top + h.height, section }, i, true, band)
      draw(part, i, false, band)
    }
    if (slice.regions && vertical)
      slice.regions[0].columns.forEach((col, c) =>
        window({ ...col, section }, ` .pv-col:nth-child(${c + 1})`),
      )
    else window(slice)
  })
  return rules.join('\n')
}

/** Moves the narrower part of right-to-left text cut between two columns to its column's left
 *  edge, as columnLayoutSpecs does on the canvas. */
export function splitIndentCss(
  blocks: BlockBox[],
  slices: PageSlice[],
  sections: SectionInfo[],
): string {
  const rules: string[] = []
  for (const { el, split } of columnLayoutSpecs(blocks, slices, sections)) {
    const block = split?.rtl && blocks.find((b) => b.el === el)
    if (!block) continue
    for (const { start, end } of slices.flatMap((slice) => columnPlaces(slice, sections))) {
      if (end <= block.top + 0.5 || start >= block.top + block.height - 0.5) continue
      const indent = splitIndent(split, start > block.top + 0.5 ? 'tail' : 'head')
      if (indent)
        rules.push(
          `${windowSelector(slices, start)} .pv-content > ${idxSel(el)}{position:relative;left:${-indent}px;}`,
        )
    }
  }
  return rules.join('\n')
}

/**
 * Glyph ink may overflow its line box (CJK or bold faces whose content area
 * exceeds a tight line height), so the block that opens the next page paints a
 * few pixels above its own top: inside the window of the page before it, which
 * ends exactly there. Word paints nothing of a page's first line on the page
 * before it. Hide that lead block on the preceding page (visibility keeps the
 * flow height); blocks further down cannot reach the window, straddling
 * blocks must stay visible, and floated / anchored carriers are left alone
 * because their boxes may own the page through the pin rules.
 */
export const EDGE_LEAK_PX = 12

/** The windows of a floating table shown apart: its repeated header, then its rows. */
export const tableWindows = ({ from, to, y, repeatHeader: header }: PageTablePiece) => [
  ...(header
    ? [{ from: header.top, to: header.top + header.height, top: y - header.height, isHeader: true }]
    : []),
  // the outer half of its last border
  { from, to: to + 1, top: y, isHeader: false },
]

/**
 * Floating tables that a page shows apart from the text beside them (PageSlice.tables): each in
 * windows of its own, where nothing else shows, and hidden in the text's.
 */
export function tablesApartCss(blocks: BlockBox[], slices: PageSlice[]): string {
  const rules: string[] = []
  const root = blocks[0]?.el?.parentElement
  for (const el of root?.querySelectorAll('[data-pv-apart]') ?? [])
    el.removeAttribute('data-pv-apart')
  const apart = new Set(slices.flatMap(({ hides = [] }) => hides))
  for (const block of apart) {
    const el = blocks[block].el
    if (!el) continue
    el.dataset.pvApart = String(block)
    rules.push(`.pv-content.pv-table-${block} > [data-pv-apart="${block}"]{visibility:visible;}`)
  }
  if (rules.length > 0) rules.unshift('.pv-content.pv-table > *{visibility:hidden;}')
  slices.forEach(({ hides = [] }, i) => {
    for (const block of hides)
      rules.push(
        `.pv-page[data-pv-page="${i}"] .pv-content:not(.pv-table) > [data-pv-apart="${block}"]{visibility:hidden;}`,
      )
  })
  return rules.join('\n')
}

export function leadLeakCss(blocks: BlockBox[], slices: PageSlice[]): string {
  const rules: string[] = []
  const pinCarrier = '[data-pin-page],[data-pv-hoist]'
  const root = blocks[0]?.el?.parentElement
  for (const el of root?.querySelectorAll('[data-pv-lead]') ?? [])
    el.removeAttribute('data-pv-lead')
  let leadRows = 0
  slices.forEach((slice, i) => {
    if (i === slices.length - 1 || slice.regions) return
    for (const b of blocks) {
      if (b.top < slice.end - 0.5 || b.top >= slice.end + EDGE_LEAK_PX) continue
      if (b.floated || b.floatTable || b.liftPx || b.pageRelVyPx !== undefined || b.isFloatSpill)
        continue
      const idx = b.el?.dataset.idx
      if (idx === undefined || b.el!.matches(pinCarrier) || b.el!.querySelector(pinCarrier))
        continue
      rules.push(
        `.pv-page[data-pv-page="${i}"] .pv-content > [data-idx="${idx}"]{visibility:hidden;}`,
      )
    }
    // a table cut at a row seam: the seam allowance keeps the collapsed border
    // whole and with it the next row's glyph tops; hide that row's cell
    // contents (its borders and fills stay for the seam)
    for (const [bi, b] of blocks.entries()) {
      if (!b.tableRows || !b.el || b.top >= slice.end - 0.5 || b.top + b.height <= slice.end + 0.5)
        continue
      if (slice.hides?.includes(bi)) continue
      // slice.end came from these same row heights: the nearest row top matches
      // exactly or the cut is mid-row
      let y = b.top
      let lead = -1
      b.tableRows.forEach((row, k) => {
        if (k > 0 && Math.abs(y - slice.end) <= 0.5) lead = k
        y += row.height
      })
      const tr = lead > 0 ? outerTableRows(b.el)[lead] : undefined
      if (!tr) continue
      tr.dataset.pvLead = String(leadRows)
      rules.push(
        `.pv-page[data-pv-page="${i}"] .pv-content tr[data-pv-lead="${leadRows}"] > * > *{visibility:hidden;}`,
      )
      leadRows++
    }
  })
  return rules.join('\n')
}

/**
 * Height of a page's (or column's) body window (px): the slice span capped at the
 * content height (`full` opens the whole capacity: last page, vertical text), grown by
 * the kept last line's spilled leading so its glyphs are not clipped — unless
 * footnotes own that band.
 */
export function bodyWindowHeight(
  slice: Pick<PageSlice, 'start' | 'end' | 'repeatHeader' | 'leadSpill'>,
  contentH: number,
  opts: { full: boolean; hasNotes: boolean; seamExtend: number },
): number {
  const cap =
    contentH - (slice.repeatHeader?.height ?? 0) + (opts.hasNotes ? 0 : (slice.leadSpill ?? 0))
  if (opts.full) return cap
  return Math.max(0, Math.min(slice.end - slice.start, cap) + opts.seamExtend)
}

export function pinnedCloneCss(pageCount: number): string {
  const rules: string[] = []
  for (let i = 0; i < pageCount; i++) {
    rules.push(
      `.pv-page[data-pv-page="${i}"] .doc-protected-pagepinned[data-pin-page]:not([data-pin-page="${i}"]){visibility:hidden;}`,
      // page-relative V boxes: same ride-along duplicates, stamped per box
      `.pv-page[data-pv-page="${i}"] [data-page-rel-v='1'][data-pin-page]:not([data-pin-page="${i}"]){visibility:hidden;}`,
      `.pv-page[data-pv-page="${i}"] [data-anchor-dy][data-pin-page]:not([data-pin-page="${i}"]){visibility:hidden;}`,
      // hoisted spill floats (data-pv-hoist wrappers): boxes escape the
      // pv-clip, so their ride-along copies need the same per-page hiding
      `.pv-page[data-pv-page="${i}"] [data-pv-hoist='1']:not([data-pin-page="${i}"]) > .doc-textbox,` +
        `.pv-page[data-pv-page="${i}"] [data-pv-hoist='1']:not([data-pin-page="${i}"]) > .doc-img-wrap{visibility:hidden;}`,
    )
  }
  return rules.join('\n')
}
