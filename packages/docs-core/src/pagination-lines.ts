// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// DOM line-box sampling for page-crossing blocks (cached per element), the
// line-split re-slice, table row cut positions and line anchors.

export {
  carryStreamedSamples,
  isResumePage,
  resumeAt,
  fillColWraps,
  splitFloatStyle,
  probeColWrap,
} from './pagination-lines/col-wraps'
export type { PassResume } from './pagination-lines/col-wraps'
export {
  sliceWithLineSplit,
  bumpLineSampleFontEpoch,
  fillLineBoxes,
} from './pagination-lines/line-boxes'
export {
  outerTableRows,
  rowSplitCss,
  windowSelector,
  placeRowMarks,
  overlayLiveRowFlags,
  cellLinesOf,
  cellCutYs,
} from './pagination-lines/rows'
export {
  createLineRectsCache,
  lineBreakBoundaries,
  anchorElement,
  breakLineAnchor,
  isOnLine,
  lineStartAnchor,
  nextLineAnchor,
  singleCutCell,
} from './pagination-lines/anchors'
export type { DomLineRectsFn, LineAnchor } from './pagination-lines/anchors'
