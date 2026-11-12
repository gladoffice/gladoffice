// SPDX-License-Identifier: Apache-2.0
// The artboard document model without the editor: types, `.glad` files, rich-text
// runs, templates as documents, crop geometry and ids, and what the visual-style engine
// reads (roles, look keys, Lucide line weights). No Svelte, so PPTX import and export,
// the style engine and other tools can use it outside the editor.
export * from './types'
export { parseGladOfficeFile, serializeDoc } from './export/gladoffice-file'
export { normalizeText, resolveStyle, styleRange, textParagraphs } from './text/runs'
export {
  createDocument,
  createPage,
  createText,
  createImage,
  createShape,
  createLine,
  createFormControl,
  docFromTemplate,
} from './utils/factory'
export {
  CHART_PALETTES,
  comboLayout,
  applyChartStyle,
  createChart,
  sampleChart,
} from './chart/data'
export { createMedia, mediaExtension, MEDIA_TYPES } from './media/media'
export { withPageNumber } from './text/field'
export { connectionSites, connectorBox, connectorEnds } from './utils/connectors'
export { ADJUSTABLE, adjustmentsOf, ROUNDED_RECT_ADJ, roundedRectRadius } from './data/adjust'
export { graphics, layoutGraphics, masterGraphicsFor, propagateMasters } from './masters/masters'
export { deriveTheme, mastersForExport, withMasters } from './masters/derive'
export { sectionRanges } from './sections/sections'
export { NUMBER_STYLES, paragraphMarkers } from './text/list'
export { effectsOf } from './animation/effects'
export { buildTimeline, pageContext, paragraphBuild } from './animation/timeline'
export { effectOf } from './animation/effects/index'
export { slamSide } from './animation/effects/block-slam'
export { TRANSITIONS } from './animation/effects/transitions'
export { documentSeed } from './animation/random'
export { marksAsRuns } from './animation/parts'
export { cutoutDepths } from './animation/depth'
export { smartArt, SMARTART_LAYOUTS } from './smartart/smartart'
export { absoluteCommands, scalePath } from './utils/pathCommands'
export {
  drawnGeometry,
  drawnToneColor,
  isLayeredKind,
  simplifyDrawn,
  type DrawnStroke,
} from './utils/drawn'
export {
  DRAWN_DEFAULTS,
  DRAWN_FOOTPRINT,
  type DrawnGeometry,
  type DrawnLayer,
  type DrawnTone,
} from './utils/drawnKinds'
export { cropGeometry } from './utils/crop'
export { LOOK_KEYS, markImported } from './utils/custom'
export { LUCIDE_STROKE } from './icons/lucide-stroke'
export { ELEMENT_ROLES, type ElementRole } from './roles'
export { recolorFilter, validRecolor } from './utils/recolor-filter'
export { safeLinkUrl } from './utils/links'
export { uid } from './utils/id'
export { createEmbed, embedAsTextBox, isEmbedError, parseEmbedCode } from './embed/embed'
export { SHAPES, isShapeId, shapeById, shapeForPreset, shapeGeometry } from './data/shapes'
export { MASKS, imageMask, maskOutline } from './utils/mask'
export {
  applyTableStyle,
  cellBoxes,
  cellText,
  createTable,
  mergeCells,
  setCellText,
} from './utils/table'
export { textureFill, tileColour } from './textures/procedural'
export { addRamp, makeRamp } from './utils/ramp'
export { warpDrawn, warpGlyphwise } from './text/warp'
export { applyTheme, THEMES } from './utils/theme'
export { textCopies } from './keep/copies'
export {
  backdropOf,
  firstColour,
  isPicture,
  keptElements,
  pageInScheme,
  placedElements,
  roleOfColour,
  schemeMap,
  shownSet,
  useScheme,
  type Placed,
} from './utils/scheme'
export {
  createModel3d,
  fitCamera,
  isPosterStale,
  MODEL3D_MIME,
  MODEL3D_VIEWS,
  orbitEye,
  orbitOf,
  posterKey,
  type Model3dView,
} from './model3d/camera'
export { glbBounds, glbBytes, glbJson } from './model3d/glb'
