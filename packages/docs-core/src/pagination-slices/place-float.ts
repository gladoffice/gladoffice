// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, SliceOutputs } from '../pagination-types'
import { blockNotes, heightOf, leastOf, ownHeight } from './notes'
import type { Column, Pages } from './pages'
import { floatLeadHeight, placeTable } from './place-table'

/** Only a row taller than a page defeats a floating table: it is drawn in the flow, where the row
 *  itself breaks. Asked of the section's pages, not of the open one, which may be another once the
 *  table is in the flow. */
export const flowsInText = ({ floatTable, tableRows }: BlockBox, pageH: number) =>
  !!floatTable && !!tableRows?.some((r) => !r.vMergeContinue && ownHeight(r) > pageH + 0.01)

/**
 * A floating table or picture stands where the flow has it, and tells the page of each of its
 * parts. One that does not fit splits at row boundaries (Word): the parts before the last fill
 * their pages alone (the anchor paragraph moves with the last one), so they charge the column like
 * in-flow rows; the last part is the float proper and charges nothing: the wrapping text beside it
 * carries the extent.
 */
export function placeFloat(
  flow: Pages,
  col: Column,
  block: BlockBox,
  bi: number,
  vertical: boolean,
  pageRelTarget: (block: BlockBox) => number,
  out?: SliceOutputs,
) {
  const { s } = flow
  const notes = blockNotes(block, bi)
  const blockH = block.height - heightOf(notes)
  // beside a table that is cut it stays where the flow has it, if it needs nothing more of that page
  const free = !notes.length && block.pageRelVyPx === undefined && s.colCount === 1
  if (free && flow.passed(bi, block.top, block.top + blockH)) return
  // the preview draws no pieces in the columns of vertical text
  const pieces = !vertical || s.colCount === 1
  const flowing =
    !!out?.floatFlows && flowsInText(block, flow.geomOf(block.section ?? s.section).contentHeight)
  // whole-row cuts only: an in-row cut would leave the continuation where
  // it is in the DOM, and the wrapping text follows the real box
  const rows =
    block.floatTable && !flowing && block.tableRows?.length
      ? block.tableRows.map(({ height, cantSplit, isHeader, vMergeContinue, minHPx }) => ({
          height,
          cantSplit,
          isHeader,
          vMergeContinue,
          minHPx,
        }))
      : undefined
  // the page that opens for it begins with the text beside it, which a table above may have left
  // further up
  const textY = flow.textTop(bi)
  /** px down the page of the block's flow position */
  let y = flow.floatY(bi)
  /** whether `h` px of it from `dy` px below that have room on the page above `notesPx` more of
   *  footnotes */
  const fitsAt = (dy: number, h: number, notesPx = 0) =>
    col.fits(y + dy + h - s.regionTop - s.used, notesPx)
  // a page takes the leading header rows and the first other one, or none of it
  const leadH = rows ? floatLeadHeight(rows, s.contentH) : blockH
  const leadNotesPx = leastOf(notes.filter(({ offset }) => offset < leadH))
  while (!fitsAt(0, leadH, leadNotesPx) && !(col.stuck() && y <= 0.5)) {
    col.turn(textY)
    y = flow.floatY(bi)
  }

  // page/margin-anchored w:tblpY: shift the float to its target Y on the
  // page it lands on. Never up past content already placed (flow position
  // is the floor, like the X clamp keeping floats on the page) — except at
  // a page top, where the table may hang into the top margin like Word's
  // page-anchored cover blocks. A table about to flow gets no shift: the
  // flowed pass could not strip it and would not re-run.
  const shift = () => {
    if (block.pageRelVyPx === undefined || flowing) return 0
    const down = pageRelTarget(block) - y
    if (down >= 0) return down
    const topPx = flow.geomOf(s.section).topPx ?? 0
    const floor = block.pageRelVAnchor === 'page' ? -topPx - y : -y
    return flow.blank() && s.stackBottom <= 0.01 ? Math.max(down, floor) : 0
  }
  let dy = shift()
  // as far down as the page has room for it
  if (dy > 0 && !fitsAt(dy, leadH, leadNotesPx))
    dy = Math.min(dy, Math.max(0, col.room(leadNotesPx) - (y - s.regionTop - s.used) - leadH))
  if (block.pageRelVyPx !== undefined && !flowing)
    out?.floatVShifts?.push({ blockTop: block.top, dyPx: dy })
  const top = block.top + dy
  const bottom = top + blockH
  const stands = (from: number, to: number) => {
    if (!pieces) {
      s.boxBottom = Math.max(s.boxBottom, bottom)
      s.stackBottom = y + dy + blockH
      return
    }
    const { repeatHeader } = flow.lastRegion().entries.at(-1)!
    const later = from > top + 0.5
    const header = later && repeatHeader ? { repeatHeader } : {}
    const at = later ? s.regionTop + (repeatHeader?.height ?? 0) : y + dy
    // in columns it may be wider than the column, whose window would cut it
    const wide = !!block.floatTable && s.colCount > 1
    const apart = later || wide || Math.abs(at - flow.pageY(from)) > 0.5
    flow.stands({ block: bi, from, to, y: at, apart, ...header })
  }

  if (!rows || fitsAt(dy, blockH, heightOf(notes))) {
    stands(top, bottom)
    col.place(0, notes)
    return
  }
  const { used, touched } = s
  const cuts: number[] = []
  let from = top
  s.used = y + dy - s.regionTop
  const turn: Column['turn'] = (y, headerH, headerTop) => {
    if (y > from + 0.5) stands(from, y)
    from = y
    // beside a table that is cut it stands further up in the flow than its page begins
    const start = Math.max(y, flow.lastRegion().entries.at(-1)!.y)
    col.turn(y > top + 0.5 ? start : textY, headerH, headerTop)
    cuts.push(y)
  }
  placeTable(
    { ...col, turn, beforeRow: undefined },
    { ...block, top },
    bi,
    rows,
    vertical,
    flow.save,
  )
  const entry = flow.lastRegion().entries.at(-1)!
  const headerPx = cuts.length > 0 && pieces ? (entry.repeatHeader?.height ?? 0) : 0
  stands(from, bottom)
  // the last portion stands below its repeated header, the text beside it at the page's top
  if (headerPx) flow.dropHeader()
  s.used = cuts.length > 0 ? (pieces ? 0 : (entry.repeatHeader?.height ?? 0)) : used
  s.touched = cuts.length > 0 ? false : touched
  if (cuts.length > 0) {
    out?.floatSplits?.push({
      blockTop: block.top,
      dyPx: dy,
      cutYs: cuts,
      carryPx: cuts[cuts.length - 1] - block.top,
      ...(headerPx ? { headerPx } : {}),
    })
  }
}
