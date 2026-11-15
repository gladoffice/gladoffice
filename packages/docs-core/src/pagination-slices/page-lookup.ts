// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { BlockIndex } from '../pagination-index'
import type { BlockBox, PageSlice, SectionGeom, ColumnLineSplit } from '../pagination-types'

/**
 * evenPage/oddPage sections: insert a zero-height blank page slice when the section's
 * first page has the wrong physical parity. Parity is approximated by physical
 * page order (1-based) — exact when page numbers run from 1.
 */
export function insertParityBlanks(slices: PageSlice[], geoms: SectionGeom[]): PageSlice[] {
  if (!geoms.some((g) => g.startType === 'evenPage' || g.startType === 'oddPage')) return slices
  const out: PageSlice[] = []
  for (const s of slices) {
    const prev = out[out.length - 1]
    if (prev && s.section !== prev.section) {
      const st = geoms[Math.max(0, Math.min(s.section, geoms.length - 1))]?.startType
      const ordinal = out.length + 1
      if ((st === 'evenPage' && ordinal % 2 === 1) || (st === 'oddPage' && ordinal % 2 === 0)) {
        out.push({ start: s.start, end: s.start, section: prev.section, parityBlank: true })
      }
    }
    out.push(s)
  }
  return out
}

/** Whether each page is the first page of its section (for section-level titlePg) */
export function sectionFirstPages(slices: PageSlice[]): boolean[] {
  let prev = -1
  return slices.map((s) => {
    const first = s.section !== prev && !s.continuedSection
    prev = s.section
    return first
  })
}

/** Page containing content-area Y (1-based) */
export function pageAt(slices: PageSlice[], y: number): number {
  let page = 1
  for (let i = 1; i < slices.length; i++) {
    if (y >= slices[i].start) page = i + 1
  }
  return page
}

/**
 * Pages the user can see: an even/odd-section parity blank shares its start with the
 * neighbouring slice and draws no page, so NUMPAGES, the status bar, and the gap
 * header/footer widgets all count only distinct slice starts (up to `upTo` slices).
 */
export function visiblePageCount(slices: PageSlice[], upTo = slices.length): number {
  let n = 0
  for (let i = 0; i < Math.min(upTo, slices.length); i++) {
    // a zero-height predecessor is a deliberate blank page (leading/double w:br,
    // even/odd parity): the page after it is still its own visible page
    if (
      i === 0 ||
      slices[i].start !== slices[i - 1].start ||
      slices[i - 1].end === slices[i - 1].start
    )
      n++
  }
  return n
}

/**
 * Index of each non-first-page page-leading block (a page gap should be inserted before it).
 * Hard pixel-cut boundaries (inside over-page big blocks, with no matching block) are skipped.
 */
export function pageStartBlocks(blocks: BlockBox[], slices: PageSlice[]): number[] {
  const starts: number[] = []
  const index = new BlockIndex(blocks)
  for (const slice of slices.slice(1)) {
    const i = index.firstAtTop(slice.start)
    if (i >= 0) starts.push(i)
  }
  return starts
}

/**
 * Paragraphs cut at a line boundary between two consecutive column windows of
 * different widths (balanced or overflowing, within a region, across stacked
 * regions or across a page turn): the head keeps the first window's width and
 * the tail rewraps at the second's (ColumnBlockPlacement.split). The cut is
 * matched against the block's ColWrapTable when it has one, else against its
 * measured line boxes; a block spanning three windows gets one split only.
 */
export function columnLineSplits(
  blocks: BlockBox[],
  slices: PageSlice[],
  colWidthsOf: (section: number) => number[] | undefined,
): ColumnLineSplit[] {
  const out: ColumnLineSplit[] = []
  type Win = { start: number; w?: number }
  const wins: Win[] = []
  for (const slice of slices) {
    if (!slice.regions) {
      wins.push({ start: slice.start })
      continue
    }
    for (const region of slice.regions) {
      const ws = colWidthsOf(region.section)
      region.columns.forEach((col, c) => wins.push({ start: col.start, w: ws?.[c] }))
    }
  }
  const seen = new Set<number>()
  let bi = 0
  for (let i = 0; i + 1 < wins.length; i++) {
    const wc = wins[i].w
    const wn = wins[i + 1].w
    if (wc === undefined || wn === undefined || Math.abs(wc - wn) < 0.5) continue
    const cut = wins[i + 1].start
    while (bi < blocks.length && blocks[bi].top + blocks[bi].height <= cut + 0.5) bi++
    let idx = -1
    for (let j = bi; j < blocks.length && blocks[j].top < cut - 0.5; j++) {
      const x = blocks[j]
      if (x.floated || x.tableRows || x.fixedWidthPx !== undefined || !x.el) continue
      if (cut < x.top + x.height - 0.5) {
        idx = j
        break
      }
    }
    if (idx < 0 || seen.has(idx)) continue
    const b = blocks[idx]
    const off = cut - b.top
    const table = b.colWraps?.find(
      (t) => Math.abs(t.headWidthPx - wc) < 0.5 && Math.abs(t.tailWidthPx - wn) < 0.5,
    )
    // a balance cut comes from the table; an overflow cut from the measured
    // line boxes (the two can disagree while the DOM still wraps at another width)
    let k = -1
    if (table) {
      for (let m = 1; m < table.n; m++) {
        if (Math.abs(table.headH[m] - off) < 1.5) {
          k = m
          break
        }
      }
    }
    const fromTable = k >= 1
    if (!fromTable && b.lineBoxes) {
      k = b.lineBoxes.findIndex((lb, m) => m >= 1 && Math.abs(lb.offsetInBlock - off) < 1.5)
    }
    if (k < 1) continue
    seen.add(idx)
    out.push({
      bi: idx,
      line: k,
      headWidthPx: wc,
      tailWidthPx: wn,
      cutY: off,
      ...(fromTable && table ? { tailBottom: table.tailBottom[k], shapeY: table.shapeY[k] } : {}),
    })
  }
  return out
}
