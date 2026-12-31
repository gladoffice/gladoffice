// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, PageSlice, SectionGeom } from '../pagination-types'

/** minimum room a bandKeep block needs on the page (its anchor line, px):
 *  with less, the anchor itself moves to the next page like any line */
export const BAND_KEEP_MIN_H = 14

export function computePageSlices(
  blocks: BlockBox[],
  contentHeight: number,
  totalHeight: number,
): PageSlice[] {
  return computeSectionedSlices(blocks, [{ contentHeight, forceBreak: false }], totalHeight)
}

/**
 * Line-level cut point for a page-crossing block: the last line boundary before the
 * page limit that satisfies widow/orphan constraints. Constraints: when the block
 * starts on this page, keep ≥ splitMinLines lines at the head; keep ≥ splitMinLines
 * lines in the tail after the cut. Returns null when there are no line boundaries or
 * the constraints fail (caller pushes the whole block / falls back to pixel cut).
 */
function lineCut(block: BlockBox, pageStart: number, limit: number): number | null {
  const offs = block.lineOffsets
  if (!offs || offs.length === 0) return null
  const minLines = block.splitMinLines ?? 1
  const headMinIdx = block.top >= pageStart ? minLines - 1 : 0
  const tailMaxIdx = offs.length - minLines
  let cut: number | null = null
  for (let k = headMinIdx; k <= tailMaxIdx; k++) {
    const y = block.top + offs[k]
    if (y > limit) break
    if (y > pageStart) cut = y
  }
  return cut
}

export function computeSectionedSlices(
  blocks: BlockBox[],
  geoms: SectionGeom[],
  totalHeight: number,
): PageSlice[] {
  const total = Math.max(totalHeight, 0)
  // see computeSectionedSlicesF2: block-less sections (lone sectPr chips)
  // still claim their own pages ahead of true page starts
  const sectionHasBlocks = new Set<number>()
  for (const b of blocks) sectionHasBlocks.add(b.section ?? 0)
  const firstSection = blocks[0]?.section ?? 0
  if (geoms.length === 0 || geoms.every((g) => g.contentHeight <= 0)) {
    return [{ start: 0, end: total, section: firstSection }]
  }
  const geomOf = (s: number) => geoms[Math.max(0, Math.min(s, geoms.length - 1))]
  const emptySectionClaimsPage = (s: number) => {
    // only true page starts keep a blank page for an empty preceding section;
    // a promoted nextColumn (single-column, n#750255) or a continuous size
    // change absorbs it (Word skips the blank first page there)
    const st = geomOf(s).startType
    return (
      (st === undefined || st === 'nextPage' || st === 'evenPage' || st === 'oddPage') &&
      !sectionHasBlocks.has(s - 1)
    )
  }
  const initSection = firstSection > 0 && emptySectionClaimsPage(1) ? 0 : firstSection

  const starts: Array<{ y: number; section: number }> = [{ y: 0, section: initSection }]
  let pageStart = 0
  let curSection = initSection
  let contentH = Math.max(geomOf(curSection).contentHeight, 1)
  let pendingBreak = false
  const newPage = (y: number, section: number) => {
    pageStart = y
    starts.push({ y, section })
    contentH = Math.max(geomOf(section).contentHeight, 1)
  }
  for (const block of blocks) {
    const bSection = block.section ?? curSection
    if (bSection !== curSection) {
      let claimed = false
      for (let s = curSection + 1; s <= bSection; s++) {
        const gs = geomOf(s)
        if (gs.forceBreak && (block.top > pageStart || emptySectionClaimsPage(s))) {
          newPage(block.top, s)
          claimed = true
        }
      }
      curSection = bSection
      // a page is laid out with the geometry of the section it begins in (Word):
      // a continuous section starting mid-page keeps the page's capacity, one
      // starting on a page that overflow opened takes the page over
      if (!claimed && block.top <= pageStart + 0.01) {
        starts[starts.length - 1].section = bSection
        contentH = Math.max(geomOf(bSection).contentHeight, 1)
      }
    }
    if ((pendingBreak || block.breakBefore) && block.top > pageStart) {
      newPage(block.top, curSection)
    }
    pendingBreak = false
    const bottom = block.top + block.height
    // page-crossing block: with line boundaries, cut in place (with widow/orphan
    // constraints); if not cuttable, push the whole block (or the cuttable block's
    // start) to the next page; blocks with no line boundaries taller than a page fall back to hard pixel cuts
    while (bottom > pageStart + contentH) {
      const cut = lineCut(block, pageStart, pageStart + contentH)
      if (cut !== null) {
        newPage(cut, curSection)
      } else if (block.top > pageStart && (block.height <= contentH || block.lineOffsets?.length)) {
        newPage(block.top, curSection)
      } else {
        newPage(pageStart + contentH, curSection)
      }
    }
    if (block.breakAfter) pendingBreak = true
  }
  if (pendingBreak) newPage(Math.max(total, pageStart), curSection)

  const end = Math.max(total, pageStart)
  return starts.map((s, i) => ({
    start: s.y,
    end: i + 1 < starts.length ? starts[i + 1].y : end,
    section: s.section,
  }))
}

/**
 * Start slicing at a page of a previous run instead of at the document top:
 * `blocks` are then the blocks from that page on, and the slicer opens its
 * first page exactly as the previous run did (position, section, titlePg
 * capacity, continuous-break state).
 */
export interface SliceResume {
  /** place of the first sliced block among all blocks */
  block?: number
  /** page start (absolute flow Y) */
  y: number
  section: number
  /** the page is its section's first page (firstContentHeight applies) */
  firstOfSection: boolean
  /** the section began mid-page earlier (continuous break) */
  continued: boolean
}
