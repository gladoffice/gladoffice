// SPDX-License-Identifier: Apache-2.0
// The artboard document model without the editor: types, `.gladoffice` files, rich-text
// runs, templates as documents, crop geometry and ids. No Svelte, so PPTX import and
// export and other tools can use it outside the editor.
export * from './types'
export { parseGladOfficeFile, serializeDoc } from './export/gladoffice-file'
export { baseStyle, normalizeText, resolveStyle, styleRange, textParagraphs } from './text/runs'
export {
  createDocument,
  createPage,
  createText,
  createImage,
  createShape,
  createLine,
  docFromTemplate,
} from './utils/factory'
export {
  CHART_PALETTES,
  comboLayout,
  CHART_STYLES,
  applyChartStyle,
  CHART_TYPES,
  changeChartType,
  createChart,
  isPie,
  resizeChartData,
  sampleChart,
} from './chart/data'
export { createMedia, mediaExtension, MEDIA_TYPES } from './media/media'
export { withPageNumber } from './text/field'
export { connectionSites, connectorBox, connectorEnds } from './utils/connectors'
export { ADJUSTABLE, adjustableFor } from './data/adjust'
export { layoutOfPage, mastersOf, propagateMasters } from './masters/masters'
export { sectionRanges } from './sections/sections'
export { BULLETS, NUMBER_STYLES, formatNumber, listMarker } from './text/list'
export { animationKind, effectsOf, setEffects } from './animation/effects'
export { paragraphBuild } from './animation/timeline'
export { smartArt, SMARTART_LAYOUTS } from './smartart/smartart'
export { absoluteCommands, type PathCommand } from './utils/pathCommands'
export { cropGeometry } from './utils/crop'
export { recolorFilter, validRecolor } from './utils/recolor-filter'
export { safeLinkUrl } from './utils/links'
export { uid } from './utils/id'
export { SHAPES, shapeById, shapeForPreset, shapeGeometry } from './data/shapes'
export {
  applyTableStyle,
  cellBoxes,
  cellText,
  createTable,
  mergeCells,
  setCellText,
  type CellBox,
} from './utils/table'
export { TEXTURES, textureFill, type TextureId } from './utils/textures'
export { warpDrawn, warpGlyphwise } from './text/warp'
export { applyTheme, OFFICE_THEME, THEMES, themeOf } from './utils/theme'
