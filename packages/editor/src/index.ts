// Artboard — open-source design editor
// https://artboard.com · https://github.com/artboard/artboard

export { Artboard, type ArtboardProps } from './Artboard'
export type { EditorConfig } from './components/config'

// document model
export type {
  ArtboardDocument,
  Page,
  CanvasElement,
  TextElement,
  ImageElement,
  ShapeElement,
  LineElement,
  GroupElement,
  Fill,
  GradientFill,
  Template,
  TemplateMeta,
  SizePreset,
  ElementLink,
  ElementAnimation,
  AnimationEffect,
  PageTransition,
  DocKind,
} from './types'

// factories & files
export {
  createDocument,
  createPage,
  docFromTemplate,
  createText,
  createImage,
  createShape,
  createLine,
} from './utils/factory'
export { inlineTemplateImages } from './utils/inlineImages'
export { docKindFor, forEachElement, pageHeight, remapPageLinks } from './utils/pages'
export { serializeDoc, parseOab, downloadBlob, safeFileName } from './export/oab'
export { rasterizePage } from './export/rasterize'
export { exportPdf } from './export/pdf'
export { buildHtmlFiles, exportHtml, resolveKind } from './export/html/bundle'
export { exportSvg, pageToSvg } from './export/svg'
export { measureTextLines } from './export/measureText'

// read-only renderers (galleries, previews)
export { PageRenderer, PageThumbnail } from './components/canvas/renderers'

// fonts
export { ensureFont, ensureDocumentFonts, ensurePreviewFont } from './fonts/loader'
export { FONT_CATALOG, fontInfo, fontAvailability } from './fonts/catalog'
export { CJK_STYLES, CJK_STYLE_LABELS, cjkStyleOf, type CjkStyle } from './fonts/cjkStyles'

// i18n
export {
  LOCALES,
  type Locale,
  registerLocaleDict,
  tr,
  useT,
  useLocale,
  useLocaleStore,
  localized,
} from './i18n'

// search (shared by the gallery and the editor's templates panel)
export {
  buildTemplateSearch,
  buildTemplateSearchAsync,
  foldDiacritics,
  tokenize,
  type SearchExtra,
  type SearchResources,
  type TemplateSearch,
} from './search/templateSearch'

// data
export { SIZE_PRESETS } from './data/presets'
export { SHAPES, SHAPE_GROUPS, shapeById } from './data/shapes'

// store access for advanced hosts
export { useEditor, useSelectedElements, useCurrentPage } from './store/editorStore'

// overlays (toasts, dialogs) — hosts can reuse the editor's look outside it
export {
  OverlayHost,
  toast,
  confirmDialog,
  choiceDialog,
  alertDialog,
  type DialogChoice,
} from './components/overlays'

// catalog helpers
export {
  languageName,
  preferredLang,
  rankByLanguage,
  catalogLanguages,
  sameAspect,
} from './utils/lang'
export { parseColor, colorKey, luminance, chroma, hue } from './utils/color'

// layout-aware resizing and bulk data
export { resizedCopy, resizePageContent } from './utils/resize'
export { parseCsv, pageFields, bulkPages } from './utils/bulk'
export {
  ANIMATION_CSS,
  ANIMATION_EFFECTS,
  buildTimeline,
  oabPlayer,
  PLAYER_SOURCE,
  type Step,
  type Timeline,
} from './animation'
