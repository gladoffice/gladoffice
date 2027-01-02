// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Plain-DOM header/footer rendering for the canvas page gaps (M4 always-on
 * pagination). Mirrors HeaderFooterArea's read-only display: same classes,
 * same PAGE_MARK / NUMPAGES substitution — but built imperatively because page gaps
 * are ProseMirror widget decorations, not React children.
 */

export {
  paraBorderCss,
  paraBorderPadding,
  paraBorderPaddingDecls,
  borderLineCss,
  hfCellGeometry,
  hfRowStyle,
  hfParaIndentStyle,
  hfCellParaStyle,
} from './hf-dom/cell-style'
export type { ParaBorderPadding, HfCellGeometry } from './hf-dom/cell-style'
export {
  hfTabSegments,
  hfTabLines,
  hfTabOverflowPx,
  hfTabLeadNeedsStrut,
  hfCellTabLines,
  hfCellSegStyle,
  hfSegLeftCss,
  hfLeadIndentCss,
  hfParaLineHeightCss,
  hfDeclaredStrutPt,
} from './hf-dom/tabs'
export type { HfTabSegment, HfTabLayout, HfCellTabOpts } from './hf-dom/tabs'
export {
  hfUsesLegacyHash,
  hfHasMark,
  hfHasPageField,
  hfWithoutPageMarks,
  hfWithPageNumber,
  hfHasVisibleContent,
  bumpHfProbeFontEpoch,
  hfReservedHeightPx,
} from './hf-dom/reserved-height'
export {
  hfFloatPagePos,
  hfWashoutFilter,
  hfFloatTransform,
  wordArtSvgMarkup,
  wordArtSvgParts,
  makeHfFloatImgEl,
  hfStripGeom,
  hfTextBoxStyle,
  hfImageHangsOnPara,
  hfAnchoredImgStyle,
  hfBoxAnchorEl,
  hfTextBoxClass,
} from './hf-dom/floats'
export type { HfFloatBox, HfStripGeom } from './hf-dom/floats'
export { makeGapHfEl, hfStackedSpacingPx } from './hf-dom/gap-hf'
