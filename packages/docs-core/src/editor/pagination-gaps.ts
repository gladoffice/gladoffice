// SPDX-License-Identifier: Apache-2.0; Modified by GladOffice.
// Modified by GladOffice.

export {
  LayoutBatch,
  PaginationGapsExtension,
  RowFillsExtension,
  rowFillAttrs,
  setRowFills,
  setOversizeClips,
  FloatVShiftsExtension,
  floatFlowChangedMeta,
  insideFloatTable,
  setFloatVShifts,
} from './pagination-gaps/gap-plugins'
export {
  GAP_BAND,
  makeGapEl,
  setMeasuringNatural,
  setPageGaps,
  syncCutOverlays,
} from './pagination-gaps/page-gaps'
export type { GapMetrics, GapKind, PageGapSpec } from './pagination-gaps/page-gaps'
export {
  aroundStrips,
  pageBorderArtStripStyle,
  pageBorderStyleOf,
  pageBorderStyles,
  pageFramesFromGaps,
  syncPageBorders,
} from './pagination-gaps/page-borders'
export type {
  PageBorderSideName,
  PageBorderSide,
  PageBorderArtStrip,
  PageBorderStyle,
  PageFrame,
} from './pagination-gaps/page-borders'
export {
  syncColumnSeparators,
  syncPageSheets,
  syncPhantomRowspans,
  syncFloatShifts,
  markRareBlocks,
  syncAnchorBands,
  clampCellBoxTops,
  clampCellImageTops,
  alignTableGapFills,
  alignGapHfStrips,
  clearFloatShifts,
} from './pagination-gaps/sync'
