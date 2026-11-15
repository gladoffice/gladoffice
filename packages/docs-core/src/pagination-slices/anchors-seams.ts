// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, PageSlice, SectionGeom } from '../pagination-types'
import { sectionFirstPages } from './page-lookup'

/**
 * Page owning a page-pinned float: the page its anchor lands on (anchorTop and
 * slices share gapless virtual coordinates); out-of-range anchors clamp.
 */
export function pinnedFloatPage(slices: PageSlice[], anchorTop: number): number {
  const idx = slices.findIndex((s) => anchorTop >= s.start && anchorTop < s.end)
  if (idx >= 0) return idx
  return anchorTop < (slices[0]?.start ?? 0) ? 0 : Math.max(0, slices.length - 1)
}

/**
 * Vertical shift keeping an anchor-shifted box inside its page's window
 * [winStart, winEnd] (Word keeps a box on its anchor's page): a box above the
 * window top comes down onto it, one past the window bottom moves up, never
 * above the top.
 */
export function anchorBoxLift(
  top: number,
  bottom: number,
  winStart: number,
  winEnd: number,
): number {
  if (top < winStart) return winStart - top
  if (bottom > winEnd) return Math.max(winEnd - bottom, winStart - top)
  return 0
}

/** one CSS pixel of preview window given or taken at a table seam: shaved when
 *  the next page opens with a table (its 2px margin-top keeps the shaved row in
 *  margin space), added when a page break cuts a table so the collapsed border
 *  straddling the cut shows whole on both pages, and moved from the next page
 *  to the previous one when a page ends on a table's bottom edge */
export const TABLE_SEAM_PX = 1

/** preview window adjustments at table seams (px): `lift` opens this page's
 *  window above its start (negative: below it), `extend` grows its bottom */
export function seamWindow(
  slice: PageSlice,
  next: PageSlice | undefined,
): { lift: number; extend: number } {
  const lift = slice.cutTable
    ? TABLE_SEAM_PX
    : slice.tailTable && !slice.liftTop
      ? -TABLE_SEAM_PX
      : 0
  const extend = next?.leadTable
    ? -TABLE_SEAM_PX
    : next?.cutTable || next?.tailTable
      ? TABLE_SEAM_PX
      : 0
  return { lift, extend }
}

/** open each page's clip window above its start by the part of a lifted block
 *  (negative text-relative w:tblpY table) that hangs above the page's first block */
export function applyLiftTops(slices: PageSlice[], blocks: BlockBox[]): void {
  const lifted = blocks.filter((b) => b.liftPx)
  if (lifted.length === 0) return
  for (const s of slices) {
    const lift = Math.max(
      0,
      ...lifted
        .filter((b) => b.top < s.start && b.top + b.liftPx! >= s.start)
        .map((b) => s.start - b.top),
    )
    if (lift > 0) s.liftTop = lift
  }
}

/** leading of the last line placed before `end` that runs past `bottom`
 *  (bounded by that block's lead); undefined when nothing spills */
function leadSpillAt(blocks: BlockBox[], end: number, bottom: number): number | undefined {
  if (end <= bottom + 0.5) return undefined
  let lo = 0
  let hi = blocks.length - 1
  let k = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (blocks[mid].top < end - 0.5) {
      k = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  for (; k >= 0; k--) {
    const b = blocks[k]
    if (b.floated || b.floatTable) continue
    const textBottom = b.top + b.height - (b.spaceAfterPx ?? 0)
    const spill = Math.min(b.lineLeadPx ?? 0, textBottom - bottom)
    return spill > 0.5 ? spill : undefined
  }
  return undefined
}

/** how far each page's (or column's) last line box runs past its content bottom
 *  because its paragraph was kept by its single-spacing extent */
export function applyLeadSpills(
  slices: PageSlice[],
  blocks: BlockBox[],
  geoms: SectionGeom[],
): void {
  const firsts = sectionFirstPages(slices)
  slices.forEach((s, i) => {
    delete s.leadSpill
    const g = geoms[Math.max(0, Math.min(s.section, geoms.length - 1))]
    // vertical-text pages fill sideways: their spill is not a window height
    if (g?.vertical) return
    if (s.regions) {
      for (const r of s.regions)
        for (const c of r.columns) {
          delete c.leadSpill
          const spill = leadSpillAt(
            blocks,
            c.end,
            c.start + r.height - (c.repeatHeader?.height ?? 0),
          )
          if (spill !== undefined) c.leadSpill = spill
        }
      return
    }
    const cap = (firsts[i] ? g?.firstContentHeight : undefined) ?? g?.contentHeight
    if (!cap) return
    const spill = leadSpillAt(blocks, s.end, s.start + cap - (s.repeatHeader?.height ?? 0))
    if (spill !== undefined) s.leadSpill = spill
  })
}

/**
 * Flag single-flow pages that open with a native table (leadTable), inside one
 * (cutTable) or right on one's bottom edge (tailTable). A window edge exactly on
 * a table's top edge lets Chromium pixel-snap the collapsed top border onto the
 * page before it, where Word draws nothing; a window edge on a row seam leaves
 * each page half of that border, while Word draws the cut row's bottom border
 * on the outgoing page and the next row's top border on the incoming one (probe
 * 2026-09-05). A window edge on the table's bottom edge (the next block has no
 * top margin) puts the outer half of the collapsed bottom border, which lies
 * outside the table box, on the incoming page as a hairline; Word paints the
 * whole border with the table.
 */
export function markTableSeamSlices(slices: PageSlice[], blocks: BlockBox[]): void {
  let bi = 0
  for (let i = 1; i < slices.length; i++) {
    const s = slices[i]
    if (s.regions) continue
    while (bi < blocks.length && blocks[bi].top < s.start - 0.5) bi++
    const lead = blocks[bi]
    if (lead?.el?.tagName === 'TABLE' && Math.abs(lead.top - s.start) < 0.5) {
      s.leadTable = true
      continue
    }
    const prev = blocks[bi - 1]
    if (prev?.el?.tagName !== 'TABLE') continue
    if (prev.top + prev.height > s.start + 0.5) {
      s.cutTable = true
      continue
    }
    // the inter-block gap was folded into the table's height as spaceAfterPx
    const boxBottom = prev.top + prev.height - (prev.spaceAfterPx ?? 0)
    if (Math.abs(boxBottom - s.start) <= 0.5) s.tailTable = true
  }
}
