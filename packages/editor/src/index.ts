// Artboard — open-source design editor
// https://artboard.com · https://github.com/artboard/artboard
// What the web app (and the template tooling) use of the editor.

export { default as Editor } from './Editor.svelte'
export type { EditorConfig } from './components/config'

// document model
export type {
  ArtboardDocument,
  CanvasElement,
  Page,
  Template,
  TemplateMeta,
} from './types'

// documents & files
export { createDocument, docFromTemplate } from './utils/factory'
export { inlineTemplateImages } from './utils/inlineImages'
export { pageHeight } from './utils/pages'
export { serializeDoc, parseOab, downloadBlob, safeFileName } from './export/oab'
export { SIZE_PRESETS } from './data/presets'

// read-only renderers (galleries, previews, the template render tool)
export { default as PageRenderer } from './components/canvas/PageRenderer.svelte'
export { default as PageThumbnail } from './components/canvas/PageThumbnail.svelte'
export { inView } from './components/inView'
export { ensureDocumentFonts } from './fonts/loader'
export { fontAvailability } from './fonts/catalog'

// i18n
export { LOCALES, registerLocaleDict, t, locale, setLocale, localized } from './i18n'

// template catalog: search, languages, color families
export {
  buildTemplateSearch,
  buildTemplateSearchAsync,
  type SearchResources,
  type TemplateSearch,
} from './search/templateSearch'
export { languageName, rankByLanguage, catalogLanguages } from './utils/lang'
export { luminance, chroma, hue } from './utils/color'

// toasts & dialogs — the web app mounts the host once and uses them on its pages too
export { default as OverlayHost } from './components/OverlayHost.svelte'
export { toast, confirmDialog } from './components/overlays.svelte'
