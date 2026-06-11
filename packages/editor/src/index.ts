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
} from './types'

// factories & files
export { createDocument, createPage, createText, createImage, createShape, createLine } from './utils/factory'
export { serializeDoc, parseOab, downloadBlob, safeFileName } from './export/oab'
export { rasterizePage } from './export/rasterize'
export { exportPdf } from './export/pdf'

// read-only renderers (galleries, previews)
export { PageRenderer, PageThumbnail } from './components/canvas/renderers'

// fonts
export { ensureFont, ensureDocumentFonts, ensurePreviewFont } from './fonts/loader'
export { FONT_CATALOG, fontInfo, fontAvailability } from './fonts/catalog'

// data
export { SIZE_PRESETS } from './data/presets'
export { SHAPES, SHAPE_GROUPS, shapeById } from './data/shapes'

// store access for advanced hosts
export { useEditor, useSelectedElements, useCurrentPage } from './store/editorStore'
