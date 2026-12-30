// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The slicing engine: greedy page breaking of measured blocks into page slices
// (F2 model with table-row and line-level placement), plus page lookups.

import { computeSectionedSlicesF2 as slicePieces } from './pagination-pieces/flow'
import { computeSectionedSlicesF2 as sliceTotals } from './pagination-slices/flow'

export {
  pinnedFloatPage,
  anchorBoxLift,
  TABLE_SEAM_PX,
  seamWindow,
  applyLiftTops,
  applyLeadSpills,
  markTableSeamSlices,
} from './pagination-slices/anchors-seams'
export { computePageSlices, computeSectionedSlices } from './pagination-slices/sectioned'
export type { SliceResume } from './pagination-slices/sectioned'
/** Which slicer runs while both stand side by side (docs/spec/docs-page-pieces.md, Order of work). */
export const PAGE_PIECES = true
export const computeSectionedSlicesF2 = PAGE_PIECES ? slicePieces : sliceTotals
export { planRowSplit } from './pagination-slices/place-table'
export {
  insertParityBlanks,
  sectionFirstPages,
  pageAt,
  visiblePageCount,
  pageStartBlocks,
  columnLineSplits,
} from './pagination-slices/page-lookup'
