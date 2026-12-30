// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, LineBox } from '../pagination-types'
import { blockNotes, heightOf, leastOf, lineNotes, type Note } from './notes'
import type { Column } from './pages'

/** a paragraph as placed in one column: its height and line boxes at that column's width */
export type ParaView = { block: BlockBox; lineBoxes: LineBox[] | null }

/** Puts what must not be cut into the first column from here that has room for it. */
function put(col: Column, h: number, notes: Note[] | undefined, y: number, lead: number) {
  while (!col.fits(h - lead, leastOf(notes)) && !col.stuck()) col.turn(y)
  col.place(h, notes)
}

/**
 * Place a paragraph block (with widowControl). Every turn asks again what the open column holds:
 * its lines may be other ones there, and its room is only known once it is open.
 * With lineBoxes = null, degrades to F1 block-level placement.
 */
export function placePara(
  col: Column,
  block: BlockBox,
  index: number,
  view: () => ParaView,
  multiCol: boolean,
  forcePage: (y: number) => void,
  forceCol: (y: number) => void,
) {
  const { spaceBeforePx = 0, spaceAfterPx = 0 } = block
  if (placeBrokenPara(col, view(), index, multiCol, forcePage, forceCol)) return
  for (;;) {
    const { block: own, lineBoxes } = view()
    const notes = blockNotes(own, index)
    const textH = own.height - heightOf(notes)
    // the page's last line only needs its single-spacing extent (Word)
    const lead = own.lineLeadPx ?? 0
    const inkH = textH - spaceAfterPx - lead

    // Trailing space doesn't consume capacity (Word breaks by text only; it may overflow into
    // the bottom margin)
    if (col.fits(inkH, heightOf(notes))) return col.place(textH, notes, spaceAfterPx)

    if (!lineBoxes?.length) {
      // a block over one page without line data is placed directly: the next block turns the
      // page. Short columns can see a run of them, which starts each from a fresh column so
      // that they do not all stack in one.
      const pushes = own.height <= col.fresh(notes.length > 0) || multiCol
      if (!pushes || col.stuck() || col.fits(inkH, leastOf(notes)))
        return col.place(textH, notes, spaceAfterPx)
      col.turn(own.top)
      continue
    }

    const count = lineBoxes.length
    const marked = lineNotes(notes, lineBoxes)
    const widow = own.widowControl !== false && count >= 2
    if (own.height > col.fresh(notes.length > 0)) {
      // Word's orphan minimum still gates the first cut of an over-page paragraph:
      // fewer than two lines fitting here start it on the next page (a photo pair
      // whose turned second picture fills a page moves as a whole); float-pushed
      // lead is not a line to keep
      const two = spaceBeforePx + lineBoxes[0].height + (lineBoxes[1]?.height ?? 0) - lead
      if (
        widow &&
        !lineBoxes[0].lead &&
        !col.stuck() &&
        !col.fits(two, heightOf(marked[0]) + leastOf(marked[1]))
      ) {
        col.turn(own.top)
        continue
      }
      return hardCutLines(col, own, index, lineBoxes)
    }

    // The last line can share the page with just the start of its note.
    let sumH = spaceBeforePx
    let sumNotes = 0
    let split = lineBoxes.findIndex((line, i) => {
      sumH += line.height
      if (!col.fits(sumH - lead, sumNotes + leastOf(marked[i]))) return true
      sumNotes += heightOf(marked[i])
      return false
    })
    if (split === -1) return col.place(textH, notes, spaceAfterPx)
    if (widow) {
      // at least 2 lines at page bottom and 2 at page top: a widow takes a line along (Word)
      if (count - split === 1) split -= 1
      if (split < 2) split = 0
    }
    if (split <= 0) {
      if (col.stuck()) return hardCutLines(col, own, index, lineBoxes)
      col.turn(own.top)
      continue
    }
    if (spaceBeforePx > 0) col.place(spaceBeforePx, undefined, spaceBeforePx)
    for (let li = 0; li < split; li++) col.place(lineBoxes[li].height, marked[li])
    // line offsets are element-relative: they start after the space-before
    const yOf = (li: number) => own.top + spaceBeforePx + lineBoxes[li].offsetInBlock
    col.turn(yOf(split))
    for (let li = split; li < count; li++)
      put(col, lineBoxes[li].height, marked[li], yOf(li), lead)
    if (spaceAfterPx > 0) col.place(spaceAfterPx, undefined, spaceAfterPx)
    return
  }
}

/**
 * Mid-paragraph page breaks (w:br type=page with text on both sides): the text
 * before each break is placed like a paragraph of its own, the page turns at
 * the break's line, and the rest continues at the new page top (Word). Breaks
 * snap to the line box holding them so the segments tile the line list; the
 * first segment keeps the space-before, the last the space-after and notes.
 * Returns false when no break falls inside the text (plain placement applies).
 */
function placeBrokenPara(
  col: Column,
  { block, lineBoxes }: ParaView,
  index: number,
  multiCol: boolean,
  forcePage: (y: number) => void,
  forceCol: (y: number) => void,
): boolean {
  if (!block.innerBreaks?.length && !block.innerColBreaks?.length) return false
  const { spaceBeforePx = 0, spaceAfterPx = 0 } = block
  const footnoteExtra = block.footnoteExtraPx ?? 0
  const textH = block.height - spaceBeforePx - spaceAfterPx - footnoteExtra
  const snap = (y: number): number => {
    const lb = lineBoxes?.find((l) => l.offsetInBlock <= y && y < l.offsetInBlock + l.height)
    return lb ? lb.offsetInBlock : y
  }
  const snapped = [...new Set((block.innerBreaks ?? []).map(snap))]
  // a column break's cut moves to the next column; a page break's at the same
  // line wins (it turns the page anyway)
  const colCuts = new Set(
    (block.innerColBreaks ?? []).map(snap).filter((y) => !snapped.includes(y)),
  )
  const cuts = [...snapped, ...colCuts]
    .filter((y) => y > 0.5 && y < textH - 0.5)
    .sort((a, b) => a - b)
  // a cut inside the first line box (a leading break line the sampler did not
  // see) still turns the page: before the whole block
  if (snapped.some((y) => y <= 0.5) && !col.stuck()) forcePage(block.top)
  if (cuts.length === 0) return false
  let segStart = 0
  const turnAt = new Map(cuts.map((y, i) => [i + 1, colCuts.has(y) ? forceCol : forcePage]))
  cuts.push(textH)
  cuts.forEach((segEnd, i) => {
    const first = i === 0
    const last = i === cuts.length - 1
    const segLines = lineBoxes
      ?.filter((l) => l.offsetInBlock >= segStart - 0.5 && l.offsetInBlock < segEnd - 0.5)
      .map((l) => ({ offsetInBlock: l.offsetInBlock - segStart, height: l.height }))
    const bands = block.noteBands
      ?.map((b, mark) => ({ ...b, mark, offset: b.offset - segStart }))
      .filter((b) => b.offset >= 0 && (last || b.offset < segEnd - segStart))
    // the page-bottom note reservation rides with the referencing lines
    const segNotes = block.noteBands
      ? (bands ?? []).reduce((sum, b) => sum + b.height, 0)
      : last
        ? footnoteExtra
        : 0
    const sb = first ? spaceBeforePx : 0
    const sa = last ? spaceAfterPx : 0
    const seg: BlockBox = {
      ...block,
      top: block.top + (first ? 0 : spaceBeforePx + segStart),
      height: sb + (segEnd - segStart) + sa + segNotes,
      spaceBeforePx: sb,
      spaceAfterPx: sa,
      innerBreaks: undefined,
      innerColBreaks: undefined,
      lineBoxes: segLines?.length ? segLines : undefined,
      noteBands: bands?.length ? bands : undefined,
      footnoteExtraPx: segNotes || undefined,
    }
    segStart = segEnd
    if (!first && !col.stuck()) turnAt.get(i)!(seg.top)
    // a leading break's own line stays below the text before it, fitting or not:
    // Word never opens a blank page for it (use_of_force_technical_report_fr p. 14)
    if (first && block.leadingBreakCut && !col.stuck())
      return col.place(seg.height - segNotes, blockNotes(seg, index))
    const view = { block: seg, lineBoxes: seg.lineBoxes ?? null }
    placePara(col, seg, index, () => view, multiCol, forcePage, forceCol)
  })
  return true
}

/** Hard-cut lines: a paragraph that exceeds one page. */
export function hardCutLines(col: Column, block: BlockBox, index: number, lineBoxes: LineBox[]) {
  const { spaceBeforePx = 0, spaceAfterPx = 0, lineLeadPx = 0 } = block
  const marked = lineNotes(blockNotes(block, index), lineBoxes)
  lineBoxes.forEach(({ height, lead, offsetInBlock }, li) => {
    // the space before a paragraph never stands on a page alone
    const [h, y] = li ? [height, spaceBeforePx + offsetInBlock] : [spaceBeforePx + height, 0]
    if (lead) col.place(h, marked[li])
    else put(col, h, marked[li], block.top + y, lineLeadPx)
  })
  if (spaceAfterPx > 0) col.place(spaceAfterPx, undefined, spaceAfterPx)
}
