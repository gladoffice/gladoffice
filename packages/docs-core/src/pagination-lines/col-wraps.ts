// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { blockInlineExtraPx } from '../pagination-sections'
import { columnLineSplits, pageAt, type SliceResume } from '../pagination-slices'
import type {
  BlockBox,
  ColWrapRequest,
  ColWrapTable,
  PageSlice,
  SectionGeom,
  SliceOutputs,
} from '../pagination-types'
import { lineSampleFontEpoch } from './line-boxes'
import { domLineRects, lineBreakBoundaries } from './anchors'

/**
 * Two-pass slicing: slice by block first, then collect DOM line-box boundaries for
 * blocks crossing page bounds and re-slice. Only blocks that cross a page or exceed
 * one page get line collection (at most one per page, negligible cost).
 * metaOf: docxIndex → parse-layer pagination constraints (keepNext/widow/table row flags).
 */
/**
 * Resume a pass from the first page whose slicing can differ from the previous
 * pass: the pages above it are taken over unchanged and only the blocks from
 * that page on are sliced (Word starts repagination at the changed page too).
 */
export interface PassResume {
  /** the previous pass's slicing before parity blanks (SliceOutputs.preParity) */
  prevSlices: PageSlice[]
  /** index into prevSlices of the first page to slice again */
  page: number
  /** index into blocks of that page's first block (its top is the page start) */
  block: number
  /** the previous pass's outputs: patches for blocks above the page are kept */
  prevOut?: SliceOutputs
}

const PATCH_KEYS = [
  'rowFills',
  'rowSplits',
  'floatVShifts',
  'floatFlows',
  'floatSplits',
  'oversizeClips',
] as const

/**
 * Carry the previous pass's line/row samples onto the freshly measured blocks
 * of a streaming open's pass (gladoffice#526): only the appended tail can
 * change layout, and fillLineBoxes skips blocks that already carry samples, so
 * the unchanged prefix pays no DOM sampling at all — the sampler's own
 * per-element cache still charges a full subtree signature per block per pass.
 *
 * Gated on pure appends: `dirty` is the first top-level index the pass was
 * triggered for, `lastPassChildCount` the document's child count at the last
 * pass. An edit below the append frontier (dirty < lastPassChildCount)
 * disables the carry outright — a same-height edit would keep stale line
 * boxes the height gate cannot see; an edit above it sits beyond the element
 * identity prefix and never matches. A webfont load reaches the pass with
 * dirty = null, so the gate drops the carry there too (line boxes shift
 * without height). Caller passes `pending` (a phased open is streaming) so
 * this module stays decoupled from the phased-open state.
 */
export function carryStreamedSamples(
  blocks: BlockBox[],
  lastBlocks: BlockBox[],
  opts: { pending: boolean; dirty: number | null; lastPassChildCount: number },
): void {
  if (!opts.pending || lastBlocks.length === 0) return
  if (opts.dirty === null || opts.dirty < opts.lastPassChildCount) return
  const n = Math.min(blocks.length, lastBlocks.length)
  for (let i = 0; i < n; i++) {
    const b = blocks[i]
    const p = lastBlocks[i]
    // element identity is the append frontier: once it diverges (user
    // insert/delete, remount), the arrays no longer align
    if (!b.el || b.el !== p.el) break
    if (Math.abs(b.height - p.height) > 0.01) continue
    if ((b.spaceAfterPx ?? 0) !== (p.spaceAfterPx ?? 0)) continue
    if ((b.widthPx ?? -1) !== (p.widthPx ?? -1)) continue
    if (p.lineBoxes) b.lineBoxes = p.lineBoxes
    if (p.tableRows) b.tableRows = p.tableRows
    if (p.lineLeadPx !== undefined) b.lineLeadPx = p.lineLeadPx
    if (p.colWraps) b.colWraps = p.colWraps
    if (p.oversizeLineH !== undefined) b.oversizeLineH = p.oversizeLineH
  }
}

/**
 * Whether a pass can resume at page `page` of a previous slicing: a page of its
 * own (a blank sharing its start with the page before it is re-created by the
 * first block's extra breaks, so resuming there would double it) that opens
 * neither inside a table, nor under a lifted block, nor with the rest of a note.
 */
export function isResumePage(prev: PageSlice[], page: number): boolean {
  const p = prev[page]
  if (page < 1 || !p || p.end <= p.start + 0.01) return false
  if (prev[page - 1].start >= p.start - 0.5) return false
  if (p.notes?.[0]?.onward || p.hides) return false
  return !p.repeatHeader && !p.liftTop
}

/**
 * Where a pass may go on when block `changed` is the first that is not as it was: the page and the
 * block it begins with. Where a page begins depends on the blocks before it, on its first one, and
 * on what those look ahead to: a paragraph kept with the next one goes where the whole run and the
 * block behind it have room, an empty one and a floating table by what follows them. A page in
 * columns that was laid out again for a footnote may have lost its mark to the page after it.
 */
export function resumeAt(prev: PageSlice[], blocks: BlockBox[], changed: number) {
  const { top } = blocks[Math.min(changed, blocks.length - 1)]
  const dirtyPage = pageAt(prev, top + 0.5) - 1
  for (let page = dirtyPage - 1; page > 0; page--) {
    if (!isResumePage(prev, page)) continue
    const block = blocks.findIndex(({ top }) => Math.abs(top - prev[page].start) < 0.5)
    if (block < 0 || blocks[block].floated) continue
    const { start, regions = [] } = prev[page - 1]
    if (top < regions.reduce((y, { height, columns }) => y + height * columns.length, start))
      continue
    let ahead = block
    const looksAhead = ({ keepNext, emptyPara, floated }: BlockBox) =>
      keepNext || emptyPara || floated
    while (ahead < changed && looksAhead(blocks[ahead])) ahead++
    if (ahead < changed) return { page, block }
  }
  return null
}

export function resumeSeed(prev: PageSlice[], page: number): SliceResume {
  const p = prev[page]
  const continued = !!p.continuedSection
  return {
    y: p.start,
    section: p.section,
    firstOfSection: !continued && (page === 0 || prev[page - 1].section !== p.section),
    continued,
  }
}

/** patches of the previous pass for blocks above `y` stay; the resumed run only produced the rest */
export function keepPatchesAbove(outs: SliceOutputs, prev: SliceOutputs, y: number): void {
  type Patches = Record<string, Array<{ blockTop: number }> | undefined>
  const o = outs as Patches
  const p = prev as Patches
  for (const key of PATCH_KEYS) {
    const kept = p[key]?.filter((patch) => patch.blockTop < y - 0.5)
    if (kept?.length) o[key] = [...kept, ...(o[key] ?? [])]
  }
}

/** Balance requests plus the tables every line-cut paragraph between unequal
 *  columns needs for its split shape (tail height at the second width). */
export function colWrapRequestsOf(
  blocks: BlockBox[],
  slices: PageSlice[],
  geoms: SectionGeom[],
  out: SliceOutputs,
): ColWrapRequest[] {
  const reqs = [...(out.colWrapRequests ?? [])]
  const colWidthsOf = (s: number) => geoms[Math.max(0, Math.min(s, geoms.length - 1))]?.colWidths
  for (const sp of columnLineSplits(blocks, slices, colWidthsOf)) {
    if (sp.tailBottom !== undefined) continue
    reqs.push({
      blockTop: blocks[sp.bi].top,
      headWidthPx: sp.headWidthPx,
      tailWidthPx: sp.tailWidthPx,
    })
  }
  return reqs
}

const colWrapCache = new WeakMap<HTMLElement, { sig: string; tables: ColWrapTable[] }>()

/** Formatting the probe depends on: the paragraph's own text properties and the
 *  markup of its runs (inline sizes, indents); pagination widgets (the split
 *  float, in-block gaps) are layout state, not formatting. Width and height are
 *  deliberately absent: the split itself changes both. */
function colWrapSig(el: HTMLElement, zoomFactor: number): string {
  const cs = getComputedStyle(el)
  const props = [
    cs.fontFamily,
    cs.fontSize,
    cs.lineHeight,
    cs.textIndent,
    cs.textAlign,
    cs.letterSpacing,
    cs.wordSpacing,
    cs.paddingLeft,
    cs.paddingRight,
    cs.paddingTop,
    cs.paddingBottom,
    cs.marginLeft,
    cs.marginRight,
    cs.direction,
  ].join('|')
  let h = 5381
  for (const n of Array.from(el.childNodes)) {
    if (
      n instanceof Element &&
      (n.classList.contains('doc-col-split-float') || n.classList.contains('page-gap'))
    )
      continue
    const text = n instanceof Element ? n.outerHTML : (n.textContent ?? '')
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  }
  return `${lineSampleFontEpoch}:${Math.round(zoomFactor * 1000)}:${props}:${h}`
}

const sameWraps = (t: { headWidthPx: number; tailWidthPx: number }, r: ColWrapRequest) =>
  Math.abs(t.headWidthPx - r.headWidthPx) < 0.5 && Math.abs(t.tailWidthPx - r.tailWidthPx) < 0.5

/**
 * Attach the requested ColWrapTables (probeColWrap, cached per element and text
 * until the text or fonts change). Returns whether any block gained a table (the
 * caller re-slices).
 */
export function fillColWraps(
  blocks: BlockBox[],
  requests: ColWrapRequest[],
  zoomFactor: number,
  probe: typeof probeColWrap = probeColWrap,
): boolean {
  let changed = false
  for (const req of requests) {
    const b = blocks.find((x) => x.el && Math.abs(x.top - req.blockTop) < 0.5)
    if (!b?.el) continue
    if (b.colWraps?.some((t) => sameWraps(t, req))) continue
    const sig = colWrapSig(b.el, zoomFactor)
    let entry = colWrapCache.get(b.el)
    if (!entry || entry.sig !== sig) {
      entry = { sig, tables: [] }
      colWrapCache.set(b.el, entry)
    }
    let table = entry.tables.find((t) => sameWraps(t, req))
    if (!table) {
      const probed = probe(b.el, req.headWidthPx, req.tailWidthPx, zoomFactor)
      if (!probed) continue
      table = probed
      entry.tables.push(table)
    }
    b.colWraps = [...(b.colWraps ?? []), table]
    changed = true
  }
  return changed
}

/** Hidden probe copy of the canvas page: same classes/inline vars as the
 *  ProseMirror root (so the clone inherits every page rule), measuring state,
 *  zero-height overflow box that contains the probe's oversized float. */
function probeHost(pm: HTMLElement): HTMLElement | null {
  const parent = pm.parentElement
  if (!parent) return null
  const wrap = document.createElement('div')
  wrap.className = `${pm.className} measuring-columns doc-col-probe`
  const style = pm.getAttribute('style')
  if (style) wrap.setAttribute('style', style)
  const dir = pm.getAttribute('dir')
  if (dir) wrap.setAttribute('dir', dir)
  wrap.setAttribute('aria-hidden', 'true')
  Object.assign(wrap.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    boxSizing: 'border-box',
    width: `${pm.offsetWidth}px`,
    height: '0',
    overflow: 'hidden',
    visibility: 'hidden',
    pointerEvents: 'none',
    columnCount: 'auto',
  })
  parent.appendChild(wrap)
  return wrap
}

/** The float that rewraps part of a straddling paragraph (same element in the
 *  probe and on the canvas, see setColumnLayout) */
export function splitFloatStyle(
  floatPx: number,
  heightPx: number,
  insetPx: number,
  rtl: boolean | undefined,
): string {
  const r = (n: number) => Math.round(n * 100) / 100
  return `float:${rtl ? 'left' : 'right'};width:${r(floatPx)}px;height:${r(heightPx)}px;shape-outside:inset(${r(insetPx)}px 0 0 0)`
}

const PROBE_FLOAT_H = 1e5

/**
 * Measure a paragraph split between two columns of different widths: a clone at
 * the wider width carries the same leading float shape the canvas will use, so
 * for every head line count k the probe reads the cut Y (lines wrapped at the
 * head width) and the bottom of the remaining lines rewrapped at the tail width.
 * Null when the paragraph has no measurable lines.
 */
export function probeColWrap(
  el: HTMLElement,
  headWidthPx: number,
  tailWidthPx: number,
  zoomFactor: number,
): ColWrapTable | null {
  const pm = el.parentElement
  if (!pm) return null
  const rtl = getComputedStyle(el).direction === 'rtl'
  const wrap = probeHost(pm)
  if (!wrap) return null
  try {
    const clone = el.cloneNode(true) as HTMLElement
    clone.removeAttribute('data-col-patch')
    clone.removeAttribute('data-idx')
    for (const g of Array.from(
      clone.querySelectorAll('.page-gap, .page-gap-inline, .page-float-host, .doc-col-split-float'),
    ))
      g.remove()
    clone.classList.add('doc-col-block')
    const wide = Math.max(headWidthPx, tailWidthPx)
    clone.style.setProperty('--col-w', `${Math.max(0, wide - blockInlineExtraPx(el))}px`)
    const fl = document.createElement('span')
    fl.className = 'doc-col-split-float'
    clone.insertBefore(fl, clone.firstChild)
    wrap.appendChild(clone)
    const cs = getComputedStyle(clone)
    const padTop = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.borderTopWidth) || 0)
    const padBottom = (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0)
    const contentBottom = () => clone.getBoundingClientRect().height / zoomFactor - padBottom
    const headNarrow = headWidthPx < tailWidthPx
    const floatPx = Math.abs(headWidthPx - tailWidthPx)
    const setFloat = (heightPx: number, insetPx: number) => {
      fl.style.cssText = splitFloatStyle(floatPx, heightPx, insetPx, rtl)
    }
    setFloat(headNarrow ? PROBE_FLOAT_H : 0, 0)
    const headLines = domLineRects(clone, zoomFactor)
    const n = headLines.length
    if (n === 0) return null
    const bounds = lineBreakBoundaries(headLines)
    if (bounds.length !== n - 1) return null
    const headH = [0, ...bounds, contentBottom()]
    // the float edge must not touch the line box on the other side of the cut
    const shapeY = headH.map((_, k) =>
      k === 0 ? 0 : k === n ? headH[n] : headNarrow ? headLines[k - 1].bottom : headLines[k].offset,
    )
    const tailH: number[] = new Array(n + 1).fill(0)
    const tailBottom: number[] = new Array(n + 1).fill(headH[n])
    for (let k = 0; k < n; k++) {
      const at = Math.max(shapeY[k] - padTop, 0)
      if (headNarrow) setFloat(at, 0)
      // WebKit keeps the old lines when shape-outside alone changes, so the height does too
      else setFloat(PROBE_FLOAT_H + at, at)
      const bottom = contentBottom()
      tailBottom[k] = bottom
      tailH[k] = Math.max(bottom - headH[k], 0)
    }
    return { headWidthPx, tailWidthPx, n, headH, tailH, tailBottom, shapeY }
  } finally {
    wrap.remove()
  }
}
