// SPDX-License-Identifier: Apache-2.0
// The artboard editor's context and handle types; mount.ts re-exports them.
import type {
  EditorContext,
  EditorHandle,
  FontSubstitution,
  ImportSummary,
} from '@gladoffice/platform'
import type { Framework } from '@gladoffice/platform/github-place'
import type { EditorConfig, TemplateLibrary } from './components/config'
import type { DesignService } from './restyle/service'
import type { StylePickerService } from './stylepicker/types'
import type { SemanticAsk } from './export/semantic'
import type { ReadObjects } from './store/slideClipboard'
import type { ArtboardDocument, DocKind } from './types'
import type { ConvertedFormat } from './export/formats'
import type { ConversionProgress } from './pptx/conversionProgress'

/** What `fromPptx` returns: the deck, what its import found, and how to save it onto
 * the file it came from (pptx-mapping.md, Saving onto the original). */
export interface PptxImport {
  doc: ArtboardDocument
  report: ImportSummary
  /** the fonts the deck names that draw here in another face (fonts.md, Font substitution notice) */
  fonts?: FontSubstitution[]
  /** the deck as the editor loaded it: what later saves compare with */
  loaded(doc: ArtboardDocument): void
  /** the deck as .pptx bytes, written onto the file as it was opened, and what it loses that no
   * save before (a recovery copy's too) has named; `skipped` counts
   * the objects or changes the file could not hold, `effects` names the elements whose
   * animations PowerPoint plays as others or leaves out, `workbooks` counts the changed
   * charts written without their old workbook, `pictures` the equations and embedded
   * objects that are now pictures in the file */
  save(doc: ArtboardDocument): Promise<{
    bytes: Uint8Array
    skipped: number
    effects?: string[]
    workbooks?: number
    pictures?: number
    /** slide show settings the file could not take, by their labels */
    settings?: string[]
  }>
  /** the same for a changed copy, written onto the file as it was opened; `save` never hears of it */
  saveCopy?: PptxImport['save']
  /** what the objects on copied slides take along to another deck */
  objects?: ReadObjects
}

/**
 * Visio and Publisher, which open as a new design through the office converter
 * (docs/spec/viewers.md, More formats): the drawing comes back as a presentation
 */
export type DrawingFormat = 'vsdx' | 'vsd' | 'pub'

export type Theme = 'light' | 'dark'
export type HostCommand = 'save' | 'save-as' | 'open'

/**
 * The shared `EditorContext` plus what the artboard needs. Fields marked "spec" are in
 * the architecture contract but not yet in `@gladoffice/platform`'s type.
 */
export interface ArtboardEditorContext extends EditorContext {
  /** spec: current chrome theme (default light) */
  theme?: Theme
  /** spec: ask the host to run a command it owns (Ctrl/Cmd+S sends `save`) */
  request?: (command: HostCommand) => void
  /** PowerPoint export of a deck (the island provides it) */
  toPptx?: EditorConfig['toPptx']
  /**
   * PowerPoint import (the island provides it): a `.pptx` file opens as a deck;
   * `progress` hears each slide imported, `n` of `count`
   */
  fromPptx?: (
    bytes: Uint8Array,
    name: string,
    progress?: (n: number, count: number) => void,
  ) => Promise<PptxImport>
  /**
   * `.ppt`, `.odp` and `.key` as `.pptx` through the office converter (the island
   * provides it, loading it on use); throws `ConverterUnavailable` where it cannot run
   */
  convertToPptx?: (
    bytes: Uint8Array,
    from: 'ppt' | 'odp' | 'key' | DrawingFormat,
    options: { signal?: AbortSignal; onProgress?: ConversionProgress['update'] },
  ) => Promise<Uint8Array>
  /** whether the office converter can write `to` here (the island asks it) */
  canConvertFromPptx?: (to: ConvertedFormat) => Promise<boolean>
  /** a deck's `.pptx` bytes as `.ppt` or `.odp` through the office converter */
  convertFromPptx?: (
    bytes: Uint8Array,
    to: ConvertedFormat,
    options: { signal?: AbortSignal; onProgress?: ConversionProgress['update'] },
  ) => Promise<Uint8Array>
  /** the user's AI provider, for "Generate semantic code" (the island provides it) */
  askAi?: (request: SemanticAsk, at?: number, signal?: AbortSignal) => Promise<string>
  /** template catalog for the Templates panel and for `template` below */
  templates?: TemplateLibrary
  /**
   * the design-item engine, loaded by the host on first use (docs/spec/editors.md,
   * Changing design items); design commands are hidden without it
   */
  design?: DesignService
  /**
   * the picker data (docs/spec/editors.md, Design panel): each item's options and their
   * previews; the Design panel shows only with it and `design`
   */
  stylePicker?: StylePickerService
  /**
   * When `file` is absent: create the design from this template id (needs `templates`).
   * Its images are copied into the document, so the saved file is self-contained.
   */
  template?: string
  /**
   * the 3D editor's model library browser, loaded by the host on use (docs/spec/scene3d-embed.md,
   * Insert and properties): the model the user picked, or null; "From the model library" is
   * hidden without it
   */
  pickLibraryModel?: () => Promise<{ name: string; bytes: Uint8Array } | null>
  /**
   * a new blank's size, name and kind, and the style it starts in (editors.md, Start blank in
   * a style); with `template`, only its name, the shell's "Untitled …" of the template's kind,
   * and the project a new website is for (site-content.md, 1)
   */
  blank?: {
    width: number
    height: number
    name?: string
    kind?: DocKind
    style?: string
    project?: Framework
  }
}

export interface ArtboardEditorHandle extends EditorHandle {
  focus(): void
  setLang(lang: string): Promise<void>
  setTheme(theme: Theme): void
  setAi(available: boolean, pictures?: boolean): void
  setOutsideAi(names: string[]): void
}
