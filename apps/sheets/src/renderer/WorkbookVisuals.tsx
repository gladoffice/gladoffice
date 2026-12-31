// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Floating workbook visuals (charts, shapes, pictures, OLE frames, slicers,
 * sparklines, in-cell images) drawn over the Univer grid.
 *
 * Sheets loads this module only for a workbook that has visuals
 * (visuals-loader.ts); the code lives in ./workbook-visuals/ and is reachable
 * only through this file, so it stays out of the initial chunk.
 */
export type { ChartDialogKind, ChartEditData, ChartVectorRead } from './panel-models'

export {
  shapeTextKeyAction,
  isEditableShape,
  isEditableAddedImage,
  isEditableFileVisual,
  keepSizes,
  installWorkbookVisuals,
  installSparklines,
  installCellImages,
} from './workbook-visuals/install'
export { cellImagesNow } from './workbook-visuals/cell-images-now'
export type { ShapeEditChanges, SparklineGroupState } from './workbook-visuals/install'
export { mirrorCornerX, floatDomLayout } from './workbook-visuals/editable-frame'
export { clampExplicitTo, keptAnchor } from './workbook-visuals/editable-frame'
export { ImageVisual } from './workbook-visuals/shape-image'
export { BarChart } from './workbook-visuals/bar-chart'
export {
  lineStroke,
  lineSegments,
  legendUsesLineSwatches,
  comboLineIndices,
  comboBarIndices,
  comboCategorySeries,
  legendSwatchColor,
  categoryTickLines,
  categoryTickStride,
} from './workbook-visuals/chart-parts'
export { formatAxisValue, formatPiePercent } from './workbook-visuals/chart-numbers'
export { LineChart } from './workbook-visuals/line-charts'
export { ScatterChart } from './workbook-visuals/scatter-pie'
