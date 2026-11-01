// SPDX-License-Identifier: Apache-2.0
// The artboard design editor (from artboard, Apache-2.0, same author). The shell mounts it
// through `island.ts`; the gallery is at `@gladoffice/artboard/gallery` and the document
// model without Svelte at `@gladoffice/artboard/model`.

// the editor contract (also at `@gladoffice/artboard/mount`)
export {
  mountEditor,
  gladofficeFileName,
  GLADOFFICE_MIME,
  type ArtboardEditorContext,
  type ArtboardEditorHandle,
  type HostCommand,
  type Theme,
} from './mount'

// what the template library (packages/templates) builds on
export type {
  PictureChoice,
  PictureHit,
  PictureLibrary,
  PictureOptions,
  PictureSlot,
  PictureSlotText,
  TemplateLibrary,
} from './components/config'
export type { CanvasElement, Page, Template, TemplateMeta, UseNames } from './types'
export type { SearchResources } from './search/templateSearch'
