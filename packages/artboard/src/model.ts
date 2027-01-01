// SPDX-License-Identifier: Apache-2.0
// The artboard document model without the editor: types, `.glad` files, rich-text
// runs, templates as documents, crop geometry and ids, and what the visual-style engine
// reads (roles, look keys, Lucide line weights). No Svelte, so PPTX import and export,
// the style engine and other tools can use it outside the editor.
export * from './types'
// the host's template catalog and image library (`@gladoffice/templates` implements them)
export type {
  CategoryEntry,
  CategoryGroup,
  PictureBrowseOptions,
  PictureBrowsePage,
  PictureChoice,
  PictureHit,
  PictureKind,
  PictureLibrary,
  PictureOptions,
  PictureSlot,
  PictureSlotText,
  TemplateCatalog,
  TemplateLibrary,
  TemplateSummary,
} from './host/catalog-types'
export type { SearchResources } from './search/templateSearch'
export { parseGladOfficeFile, serializeDoc } from './export/gladoffice-file'
export { PLATE_SHAPES } from './export/glad-names'
// button and badge plates: stylepick's shape corners and design_check's style check share them
export { plateKind, platesOf } from './agent/plates'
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
export { HANGUL, keepsWords } from './text/korean'
export { connectionSites, connectorBox, connectorEnds, routeConnectors } from './utils/connectors'
export { ADJUSTABLE, adjustmentsOf, ROUNDED_RECT_ADJ, roundedRectRadius } from './data/adjust'
export {
  graphics,
  hidesGraphics,
  inheritedBackground,
  isFooterBox,
  layoutGraphics,
  masterGraphicsFor,
  masterOf,
  onLayoutBackground,
  propagateMasters,
} from './masters/masters'
export { deriveTheme, mastersForExport, withMasters } from './masters/derive'
export { sectionRanges } from './sections/sections'
export { LIST_INDENT, NUMBER_STYLES, paragraphMarkers } from './text/list'
export { effectsOf, setEffects } from './animation/effects'
export { clicksOnly } from './animation/slide-clicks'
export { buildTimeline, pageContext, paragraphBuild, toChain } from './animation/timeline'
export { effectOf } from './animation/effects/index'
export { slamSide } from './animation/effects/block-slam'
export { TRANSITIONS } from './animation/effects/transitions'
export { documentSeed } from './animation/random'
export { marksAsRuns } from './animation/parts'
export { cutoutDepths } from './animation/depth'
export { smartArt, SMARTART_LAYOUTS } from './smartart/smartart'
export { editDiagram, syncDiagramText } from './smartart/element'
export { isDiagram, type DiagramGroup } from './smartart/find'
export { absoluteCommands, scalePath } from './utils/pathCommands'
export { thereAndBack } from './utils/winding'
export {
  drawnGeometry,
  drawnToneColor,
  isLayeredKind,
  simplifyDrawn,
  type DrawnStroke,
} from './utils/drawn'
export { shapeSketch } from './utils/sketchFill'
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
export { hrefLink, linkHref, safeLinkUrl } from './utils/links'
export { uid } from './utils/id'
export { createEmbed, embedAsTextBox, isEmbedError, parseEmbedCode } from './embed/embed'
export { hasTextRect, presetFor } from './data/shape-preset'
export { shapeTextBox, textInShape } from './utils/shape-text'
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
export { SHADER_PAIR, shaderColours, shaderLoop } from './animation/shader-fill'
export { findElement, wcagScale } from './utils/pages'
export { sampleId } from './utils/sample'
export { cleanStates, DEFAULT_STATES, isEasing, STATE_RANGES } from './utils/states'
export { createModel3d, MODEL3D_MIME, orbitEye, orbitOf, posterKey } from './model3d/camera'
export { glbBounds, glbBytes } from '@gladoffice/scene3d-core/embed'
