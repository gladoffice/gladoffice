// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { rangeSlot } from '../dom-range'
import { footnoteMarks } from '../pagination-measure'
import type {
  BlockBox,
  NoteBand,
  RowCellBox,
  RowSplitPatch,
  TableRowBox,
} from '../pagination-types'
import { linesDown } from '../upright-rects'
import { tileBoxes } from './line-boxes'

const rowRange = rangeSlot()

/** Table block: one line box per tr, heights tiling the block height (borders folded into first/last rows).
 *  In-table page gaps (table-break decoration rows) don't count as rows; their height is subtracted from the offsets of rows below */
/** the outer table's real rows: nested-table trs are in-row content, and
 *  decoration rows (page gaps / repeated tblHeader clones) are not page-split
 *  units — counting them would add phantom boundaries and shift the
 *  tableRowFlags index alignment */
export function outerTableRows(el: HTMLElement): HTMLElement[] {
  return Array.from(el.querySelectorAll<HTMLElement>('tr')).filter(
    (tr) =>
      !tr.closest('.doc-nested-table') &&
      !tr.classList.contains('page-gap') &&
      !tr.classList.contains('page-repeat-header'),
  )
}

/** Preview rules for Word-style split rows: stamp each split tr (data-pv-split, cloned
 *  with the block) and, on the page each fragment lands on, translate / clip / hide
 *  the cells' children so only that fragment's lines show, at its top, while the
 *  clone stays a plain clip of the canvas flow */
export function rowSplitCss(
  splits: RowSplitPatch[],
  blocks: BlockBox[],
  slices: Array<{ start: number }>,
): string {
  const root = blocks[0]?.el?.parentElement
  for (const el of root?.querySelectorAll('[data-pv-split]') ?? [])
    el.removeAttribute('data-pv-split')
  const pageOf = (y: number) => {
    let pg = 0
    while (pg + 1 < slices.length && slices[pg + 1].start <= y + 0.5) pg++
    return pg
  }
  const px = (v: number) => `${v.toFixed(1)}px`
  const out: string[] = []
  splits.forEach((split, n) => {
    const block = blocks.find((b) => b.tableRows && Math.abs(b.top - split.blockTop) < 0.5)
    const tr = block?.el ? outerTableRows(block.el)[split.row] : undefined
    if (!tr) return
    tr.dataset.pvSplit = String(n)
    const vertical = tr.closest('.doc-vert-block')
    const left = vertical?.classList.contains('doc-vert-btLr')
    for (const r of split.rules) {
      let decl = 'visibility:hidden'
      if (r.dy !== undefined)
        decl = vertical
          ? `transform:translateX(${px(left ? r.dy : -r.dy)})`
          : `transform:translateY(${px(r.dy)})`
      else if (r.clipTop !== undefined || r.clipBottom !== undefined) {
        const a = px((left ? r.clipBottom : r.clipTop) ?? 0)
        const b = px((left ? r.clipTop : r.clipBottom) ?? 0)
        decl = `clip-path:inset(${vertical ? `0 ${a} 0 ${b}` : `${a} 0 ${b} 0`})`
      }
      out.push(
        `.pv-page[data-pv-page="${pageOf(r.from)}"] .pv-content tr[data-pv-split="${n}"] > :nth-child(${r.cell + 1}) > :nth-child(${r.tail ? 'n+' : ''}${r.child + 1}){${decl}}`,
      )
    }
  })
  return out.join('\n')
}

/** Charge each footnote's height to the row holding its reference (bands and
 *  refs are both in document order); a count mismatch keeps the block-level
 *  reservation placed after the table */
export function applyRowNotes(
  el: HTMLElement,
  rows: TableRowBox[],
  bands: Array<{ heightPx: number }>,
): void {
  const refs = footnoteMarks(el)
  if (refs.length !== bands.length) return
  const trs = outerTableRows(el)
  refs.forEach((ref, i) => {
    const ri = trs.findIndex((tr) => tr.contains(ref))
    if (ri >= 0 && rows[ri]) rows[ri].notesPx = (rows[ri].notesPx ?? 0) + bands[i].heightPx
  })
}

/** Tells a table's footnote marks the row and cell they stand in. */
export function placeRowMarks(el: HTMLElement, marks: NoteBand[]): void {
  const refs = footnoteMarks(el)
  if (refs.length !== marks.length) return
  const trs = outerTableRows(el)
  refs.forEach((ref, i) => {
    const row = trs.findIndex((tr) => tr.contains(ref))
    const cells = Array.from(trs[row]?.children ?? []).filter((c) => c.matches('td, th'))
    const cell = cells.findIndex((c) => c.contains(ref))
    if (cell >= 0) marks[i].at = { row, cell }
  })
}

/** tr attributes are live editor state (repeat header / cantSplit toggles change no text or
 *  geometry, so the sample cache would otherwise keep the stale flags) */
export function overlayLiveRowFlags(el: HTMLElement, rows: TableRowBox[]): void {
  const trs = outerTableRows(el)
  rows.forEach((row, i) => {
    const tr = trs[i]
    if (!tr) return
    if (tr.hasAttribute('data-repeat-header'))
      row.isHeader = tr.getAttribute('data-repeat-header') === '1'
    if (tr.hasAttribute('data-cant-split'))
      row.cantSplit = tr.getAttribute('data-cant-split') === '1'
  })
}

export function domTableRows(
  el: HTMLElement,
  blockHeight: number,
  zoomFactor: number,
): TableRowBox[] {
  const gaps = Array.from(el.querySelectorAll('.page-gap-inline')).map((g) =>
    g.getBoundingClientRect(),
  )
  const gapAbove = (top: number) => gaps.reduce((s, g) => (g.top <= top ? s + g.height : s), 0)
  const elTop = el.getBoundingClientRect().top
  const trs = outerTableRows(el)
  const tops: number[] = []
  const turn = linesDown(el)
  // skip trs[0]: the first row starts at box 0 by definition — its measured
  // offset is just the collapsed-border half-width (1px at w:sz=12), and
  // letting it through creates a phantom row that shifts the trs[i] pairing
  for (const tr of trs.slice(1)) {
    const trTop = turn(tr.getBoundingClientRect()).top
    const off = (trTop - elTop - gapAbove(trTop)) / zoomFactor
    if (off > 0.5) tops.push(off)
  }
  return tileBoxes(tops, blockHeight).map((b, i) => {
    if (!trs[i]) return { height: b.height }
    const { cuts, contentBottom, cells } = rowCutYs(
      trs[i],
      b.offsetInBlock,
      b.height,
      elTop,
      gapAbove,
      zoomFactor,
      turn,
    )
    const splitExtra = parseFloat(trs[i].dataset.splitExtra ?? '')
    return {
      height: b.height,
      contentBottom,
      ...(trs[i].hasAttribute('data-repeat-header')
        ? { isHeader: trs[i].getAttribute('data-repeat-header') === '1' }
        : {}),
      ...(trs[i].hasAttribute('data-cant-split')
        ? { cantSplit: trs[i].getAttribute('data-cant-split') === '1' }
        : {}),
      ...(cuts.length > 0 ? { cutYs: cuts } : {}),
      ...(cells ? { cells } : {}),
      ...(splitExtra > 0 ? { splitExtra } : {}),
    }
  })
}

const PARA_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, .doc-li'

/** In-row safe cut points (relative to row top, px, ascending): line-level candidates
 *  per cell (Word breaks between any two lines), rejecting cuts that would cross a
 *  line box in another cell. Also reports the lowest content-band bottom and, for
 *  multi-cell rows, each cell's own line geometry (per-cell Word-style splitting). */
function rowCutYs(
  tr: Element,
  rowTop: number,
  rowHeight: number,
  elTop: number,
  gapAbove: (top: number) => number,
  zoomFactor: number,
  turn: (r: DOMRect) => DOMRect,
): { cuts: number[]; contentBottom: number; cells?: RowCellBox[] } {
  const cells = Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH')
  const range = rowRange()
  const cellBands: Array<Array<[number, number]>> = []
  const paraBands: Array<Array<[number, number]>> = []
  const cellBoxes: RowCellBox[] = []
  const vertical = tr.closest('.doc-vert-block')
  // exact-height clip boxes and sideways cells are not line-splittable content
  let cellsOk =
    cells.length >= 2 && !tr.querySelector(':scope > * > .cell-clip, :scope > * > .cell-vert')
  let paraSeq = 0
  for (const cell of cells) {
    const bands: Array<[number, number]> = []
    const byPara = new Map<Element, Array<[number, number]>>()
    const paraIds = new Map<Element, number>()
    const entries: Array<{ band: [number, number]; child: number; para: number }> = []
    const toBand = (box: DOMRect): [number, number] => {
      const r = turn(box)
      return [
        (r.top - elTop - gapAbove(r.top)) / zoomFactor - rowTop,
        (r.bottom - elTop - gapAbove(r.bottom)) / zoomFactor - rowTop,
      ]
    }
    const childIndexOf = (node: Node | null): number => {
      let e: Node | null = node
      while (e && e.parentNode !== cell) e = e.parentNode
      return e ? Array.prototype.indexOf.call(cell.children, e) : -1
    }
    const paraIdOf = (para: Element | null, child: number) => {
      if (!para) return -1 - child
      let id = paraIds.get(para)
      if (id === undefined) {
        id = paraSeq++
        paraIds.set(para, id)
      }
      return id
    }
    const addEntry = (band: [number, number], node: Node, para: Element | null) => {
      const child = childIndexOf(node)
      if (child < 0) cellsOk = false
      else entries.push({ band, child, para: paraIdOf(para, child) })
    }
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement
      if (parent?.closest('.page-gap, .page-float-host')) continue
      const para = parent?.closest(PARA_SELECTOR) ?? null
      range.selectNodeContents(n)
      for (const r of range.getClientRects()) {
        if (r.height <= 0 || r.width <= 0) continue
        const band = toBand(r)
        bands.push(band)
        addEntry(band, n, para)
        if (para) {
          const list = byPara.get(para) ?? []
          list.push(band)
          byPara.set(para, list)
        }
      }
    }
    for (const obj of cell.querySelectorAll('img, svg, canvas')) {
      // in-cell gap decorations may carry header/footer images: not row content
      if (obj.closest('.page-gap, .page-float-host')) continue
      const r = obj.getBoundingClientRect()
      if (r.height > 0 && r.width > 0) {
        const band = toBand(r)
        bands.push(band)
        addEntry(band, obj, obj.closest(PARA_SELECTOR))
      }
    }
    // empty paragraphs above the cell's content are lines Word breaks between;
    // trailing empty marks stay band-less (they drive the over-page tail fill)
    const contentB = bands.reduce((m, [, b]) => Math.max(m, b), -Infinity)
    for (const para of cell.querySelectorAll(PARA_SELECTOR)) {
      if (byPara.has(para) || para.closest('.page-gap, .page-float-host')) continue
      if (para.textContent?.trim() || para.querySelector('img, svg, canvas')) continue
      const r = para.getBoundingClientRect()
      if (r.height <= 0 || r.width <= 0) continue
      const band = toBand(r)
      if (band[0] >= contentB - 0.5) continue
      bands.push(band)
      byPara.set(para, [band])
      addEntry(band, para, para)
    }
    if (bands.length > 0) cellBands.push(bands)
    for (const list of byPara.values()) paraBands.push(list)
    if (cellsOk) cellBoxes.push(cellBoxOf(cell as HTMLElement, entries, toBand))
  }
  const contentBottom = cellBands.reduce(
    (max, bands) => bands.reduce((m, [, b]) => Math.max(m, b), max),
    0,
  )
  return {
    cuts: cellCutYs(cellBands, rowHeight, vertical ? undefined : paraBands),
    contentBottom,
    ...(cellsOk && cellBoxes.some((c) => c.lines.length > 0) ? { cells: cellBoxes } : {}),
  }
}

/** Per-cell line geometry in top-aligned coordinates: a middle/bottom-aligned cell's
 *  content is measured where the canvas centered it, so the alignment offset is
 *  removed here (Word aligns within each row fragment, not the whole row) */
function cellBoxOf(
  cell: HTMLElement,
  entries: Array<{ band: [number, number]; child: number; para: number }>,
  toBand: (r: DOMRect) => [number, number],
): RowCellBox {
  const va = cell.style.verticalAlign
  let alignDy = 0
  let alignFrac = 0
  const first = cell.firstElementChild
  if ((va === 'middle' || va === 'bottom') && first && entries.length > 0) {
    alignFrac = va === 'middle' ? 0.5 : 1
    // rects are zoomed (toBand undoes it), computed lengths are not
    const cs = getComputedStyle(cell)
    const off =
      toBand(first.getBoundingClientRect())[0] -
      toBand(cell.getBoundingClientRect())[0] -
      (parseFloat(getComputedStyle(first).marginBlockStart) || 0) -
      (parseFloat(cs.paddingBlockStart) || 0) -
      (parseFloat(cs.borderBlockStartWidth) || 0)
    alignDy = Math.max(0, off)
  }
  const shifted = alignDy
    ? entries.map((e) => ({
        ...e,
        band: [e.band[0] - alignDy, e.band[1] - alignDy] as [number, number],
      }))
    : entries
  const childBox = Array.from(cell.children, (ch): [number, number] => {
    const [t, b] = toBand(ch.getBoundingClientRect())
    return [t - alignDy, b - alignDy]
  })
  return { ...cellLinesOf(shifted), childBox, alignDy, alignFrac }
}

/** Pure core of cellBoxOf: rect entries → clustered lines (same overlap rule as
 *  clusterLineBands), each line keeping the child index / paragraph id of its
 *  topmost rect */
export function cellLinesOf(
  entries: Array<{ band: [number, number]; child: number; para: number }>,
): Pick<RowCellBox, 'lines' | 'childOf' | 'paraOf'> {
  const sorted = [...entries].sort((a, b) => a.band[0] - b.band[0])
  const lines: Array<[number, number]> = []
  const childOf: number[] = []
  const paraOf: number[] = []
  for (const e of sorted) {
    const [top, bottom] = e.band
    const last = lines[lines.length - 1]
    const overlap = last ? last[1] - top : 0
    const minH = last ? Math.min(last[1] - last[0], bottom - top) : 0
    if (last && overlap > 1 && overlap > 0.4 * minH) last[1] = Math.max(last[1], bottom)
    else {
      lines.push([top, bottom])
      childOf.push(e.child)
      paraOf.push(e.para)
    }
  }
  return { lines, childOf, paraOf }
}

/** Rects sharing vertical overlap collapse into one line interval. Same-line rects
 *  overlap near-fully; adjacent tight table rows merely graze (line boxes 1-2px
 *  taller than the row pitch), and chain-merging them would swallow a whole
 *  nested table into one cut-less band (fdo48718), so a merge needs substantial
 *  overlap relative to the smaller band. */
function clusterLineBands(bands: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...bands].sort((a, b) => a[0] - b[0])
  const lines: Array<[number, number]> = []
  for (const [top, bottom] of sorted) {
    const last = lines[lines.length - 1]
    const overlap = last ? last[1] - top : 0
    const minH = last ? Math.min(last[1] - last[0], bottom - top) : 0
    if (last && overlap > 1 && overlap > 0.4 * minH) last[1] = Math.max(last[1], bottom)
    else lines.push([top, bottom])
  }
  return lines
}

/** Pure core of rowCutYs (testable without DOM): per-cell rect bands → safe cut ys.
 *  Candidates are midpoints between a cell's consecutive lines (a zero gap still
 *  counts); a candidate falling inside any cell's line box is unsafe (0.5px
 *  tolerance for sub-pixel jitter). paraBands (per-paragraph line bands across
 *  all cells) add Word's widow/orphan rule to in-row breaks: a cut through a
 *  paragraph must leave at least two of its lines on each side, else the whole
 *  row pushes (Word pushes a row whose 2-line cell would split, prod100r4/32+47). */
export function cellCutYs(
  cellBands: Array<Array<[number, number]>>,
  rowHeight: number,
  paraBands?: Array<Array<[number, number]>>,
): number[] {
  const cellLines = cellBands.map(clusterLineBands)
  const paraLines = (paraBands ?? []).map(clusterLineBands)
  const candidates: number[] = []
  for (const lines of cellLines) {
    for (let i = 0; i + 1 < lines.length; i++) {
      candidates.push((lines[i][1] + lines[i + 1][0]) / 2)
    }
  }
  candidates.sort((a, b) => a - b)
  const cuts: number[] = []
  for (const y of candidates) {
    if (y <= 2 || y >= rowHeight - 2) continue
    // 2px tolerance: grazing line boxes of tight table rows overlap their row
    // boundary by ~1px, and the between-rows midpoint must stay a legal cut
    if (cellLines.some((lines) => lines.some(([t, b]) => y > t + 2 && y < b - 2))) continue
    if (
      paraLines.some((lines) => {
        const above = lines.filter(([, b]) => b <= y + 2).length
        const below = lines.filter(([t]) => t >= y - 2).length
        // the cut is inside this paragraph only when lines exist on both sides
        return above > 0 && below > 0 && (above < 2 || below < 2)
      })
    )
      continue
    if (cuts.length > 0 && y - cuts[cuts.length - 1] < 1) continue
    cuts.push(y)
  }
  return cuts
}
