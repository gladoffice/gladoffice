// SPDX-License-Identifier: Apache-2.0
// The artboard design editor (from artboard, Apache-2.0, same author) and its gallery components.
// Import `@gladoffice/artboard/styles.css` once wherever any of these components is shown.

// the editor contract (also at `@gladoffice/artboard/mount`)
export {
  mountEditor,
  oabFileName,
  OAB_MIME,
  type ArtboardEditorContext,
  type ArtboardEditorHandle,
  type HostCommand,
  type Theme,
} from './mount'
export type { TemplateLibrary, EditorStorage } from './components/config'

// document model
export type {
  ArtboardDocument,
  CanvasElement,
  DocKind,
  Page,
  Template,
  TemplateMeta,
} from './types'

// documents & files
export { createDocument, docFromTemplate } from './utils/factory'
export { inlineTemplateImages } from './utils/inlineImages'
export { pageHeight } from './utils/pages'
export { serializeDoc, parseOab } from './export/oab'
export { SIZE_PRESETS } from './data/presets'

// gallery components for the host (Home template strip, template gallery, recent files)
export { default as TemplateGallery } from './gallery/TemplateGallery.svelte'
export { default as TemplateStrip } from './gallery/TemplateStrip.svelte'
export { default as TemplateCard } from './gallery/TemplateCard.svelte'
export { default as DocThumb } from './gallery/DocThumb.svelte'
export { pickShelf, pickOnePerCategory } from './gallery/shelves'
export { getCatalogSearch, prefetchCatalogSearch } from './gallery/catalogSearch'

// read-only renderers (previews, the template render tool)
export { default as PageRenderer } from './components/canvas/PageRenderer.svelte'
export { default as PageThumbnail } from './components/canvas/PageThumbnail.svelte'
export { ensureDocumentFonts, setFontsBase } from './fonts/loader'

// language and theme of every artboard surface (the editor handle forwards to these)
export { setLang, t, locale, localized } from './i18n'
export { setTheme } from './components/host.svelte'

// template catalog search
export {
  buildTemplateSearch,
  buildTemplateSearchAsync,
  type SearchResources,
  type TemplateSearch,
} from './search/templateSearch'
