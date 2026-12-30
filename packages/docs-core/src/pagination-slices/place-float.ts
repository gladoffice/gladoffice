// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, SliceOutputs } from '../pagination-types'
import { blockNotes, heightOf, leastOf } from './notes'
import type { Column, Pages } from './pages'
import { floatLeadHeight, placeTable } from './place-table'

/**
 * A floating table or picture stands where the flow has it, and tells the page of each of its
 * parts. One that does not fit splits at row boundaries (Word): the parts before the last fill
 * their pages alone (the anchor paragraph moves with the last one), so they charge the column like
 * in-flow rows; the last part is the float proper and charges nothing: the wrapping text beside it
 * carries the extent. Only a row taller than a page defeats that: report the table for in-flow
 * rendering, where the row itself page-breaks (a zero-height float would clip everything past the
 * first page).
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
  // the preview draws no pieces in the columns of vertical text
  const pieces = !vertical || s.colCount === 1
  const flowing =
    !!block.floatTable &&
    !!out?.floatFlows &&
    blockH > s.contentH + 0.01 &&
    !!block.tableRows?.some((r) => !r.vMergeContinue && r.height > s.contentH + 0.01)
  if (flowing) out!.floatFlows!.push({ blockTop: block.top })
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
  const textY = Math.min(block.top, flow.textTop(bi))
  const pageY = (y: number) =>
    y - block.top + (pieces ? flow.floatY(bi) : flow.pageY(block.top))
  /** whether `h` px of it from flow Y `y` have room on the page above `notesPx` more of footnotes */
  const fitsAt = (y: number, h: number, notesPx = 0) => {
    const used = pageY(y) - s.regionTop - s.used
    return col.fits(used + h, notesPx)
  }
  const atTop = () => col.stuck() && pageY(block.top) <= 0.5
  // a page takes the leading header rows and the first other one, or none of it
  const leadH = rows ? floatLeadHeight(rows, s.contentH) : blockH
  const leadNotesPx = leastOf(notes.filter(({ offset }) => offset < leadH))
  while (!fitsAt(block.top, leadH, leadNotesPx) && !atTop()) col.turn(textY)

  // page/margin-anchored w:tblpY: shift the float to its target Y on the
  // page it lands on. Never up past content already placed (flow position
  // is the floor, like the X clamp keeping floats on the page) — except at
  // a page top, where the table may hang into the top margin like Word's
  // page-anchored cover blocks. A table about to flow gets no shift: the
  // flowed pass could not strip it and would not re-run.
  const shift = () => {
    if (block.pageRelVyPx === undefined || flowing) return 0
    const flowY = pageY(block.top)
    const down = pageRelTarget(block) - flowY
    if (down >= 0) return down
    const topPx = flow.geomOf(s.section).topPx ?? 0
    const floor = block.pageRelVAnchor === 'page' ? -topPx - flowY : -flowY
    return flow.blank() ? Math.max(down, floor) : 0
  }
  let dy = shift()
  // as far down as the page has room for it
  if (dy > 0 && !fitsAt(block.top + dy, leadH, leadNotesPx)) {
    const down = pageY(block.top) - s.regionTop - s.used
    dy = Math.min(dy, Math.max(0, col.room(leadNotesPx) - down - leadH))
  }
  if (block.pageRelVyPx !== undefined && !flowing)
    out?.floatVShifts?.push({ blockTop: block.top, dyPx: dy })
  const top = block.top + dy
  const bottom = top + blockH
  const stands = (from: number, to: number) => {
    if (!pieces) {
      s.boxBottom = Math.max(s.boxBottom, bottom)
      return
    }
    const { y, repeatHeader } = flow.lastRegion().entries.at(-1)!
    const later = from > top + 0.5
    const header = later && repeatHeader && y === from ? { repeatHeader } : {}
    const at = later ? flow.pageY(from) : pageY(from)
    const apart = later || Math.abs(at - flow.pageY(from)) > 0.5
    flow.stands({ block: bi, from, to, y: at, apart, ...header })
  }

  if (!rows || fitsAt(top, blockH, heightOf(notes))) {
    stands(top, bottom)
    flow.shifted(bi, dy)
    col.place(0, notes)
    return
  }
  const { used, touched } = s
  const cuts: number[] = []
  let from = top
  s.used = pageY(top) - s.regionTop
  const turn: Column['turn'] = (y, headerH, headerTop) => {
    if (y > from + 0.5) stands(from, y)
    from = y
    col.turn(y > top + 0.5 ? y : textY, headerH, headerTop)
    cuts.push(y)
  }
  placeTable({ ...col, turn }, { ...block, top }, bi, rows, vertical, flow.save)
  const entry = flow.lastRegion().entries.at(-1)!
  const headerPx = cuts.length > 0 && pieces ? (entry.repeatHeader?.height ?? 0) : 0
  stands(from, bottom)
  // the last portion stands below its repeated header, the text beside it at the page's top
  if (headerPx) flow.dropHeader()
  s.used = cuts.length > 0 ? (pieces ? 0 : (entry.repeatHeader?.height ?? 0)) : used
  s.touched = cuts.length > 0 ? false : touched
  flow.shifted(bi, dy)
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
