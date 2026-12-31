// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import { createContext } from 'svelte'
import type { AgentImage, LibraryId, LibraryOpenOptions, Platform } from '@gladoffice/platform'
import type { ArtboardDocument, DocKind } from '../types'
import type { EditorStorage, TemplateLibrary } from '../host/catalog-types'
import type { SemanticAsk } from '../export/semantic'

export type {
  TemplateLibrary,
  PictureChoice,
  PictureLibrary,
  PictureHit,
  EditorStorage,
} from '../host/catalog-types'

/** What the host provides to the editor: templates, storage and commands it owns. */
export interface EditorConfig {
  /**
   * hand an annotated page to the in-app AI (docs/spec/ai.md, Annotate for AI): the dock
   * sends it as the user's message; absent without an agent host
   */
  sendAnnotation?: (annotation: {
    instruction: string
    text: string
    display: string
    images: AgentImage[]
  }) => void
  /**
   * hand a request to the in-app AI: the dock sends it as the user's message (with copy
   * prompt it copies the prompt: docs/spec/ai-copy-prompt.md, 5); absent without an agent host
   */
  askAgent?: (instruction: string) => void
  /** template catalog shown in the Templates panel; the panel is empty without it */
  templates?: TemplateLibrary
  /**
   * file commands the host owns: the File menu, Ctrl/Cmd+S and the save indicator
   * ask the host to run them; all three are hidden when absent
   */
  request?: (command: 'open' | 'save' | 'save-as') => void
  /**
   * open one of the host's libraries (docs/spec/libraries.md, 5): plainly, or to insert the
   * chosen item here (`insertLibraryItem` of the handle); every library control is hidden
   * without it
   */
  openLibrary?: (library: LibraryId, options?: LibraryOpenOptions) => void
  /**
   * open a brand-new document the editor derived from the open one (e.g. "create
   * resized copies"). The copies feature is hidden when absent. `untitled`: a template's
   * New file, which the shell names "Untitled …" of its kind (shell.md, Names never come
   * from a template). `late`: a template the tab could no longer take, opening late: the
   * shell shows it only over a tab or Home (libraries.md, 3).
   */
  onCreateDocument?: (
    doc: ArtboardDocument,
    options?: { untitled?: boolean; late?: boolean },
  ) => void | Promise<void>
  /** the same as a .pptx, for a changed copy of a deck opened from a PowerPoint file */
  onCreatePptx?: (doc: ArtboardDocument) => Promise<void>
  /**
   * ask the user's AI provider (Website & App "Generate semantic code"); the button is
   * hidden without it, and by the host's AI gate until a provider is configured
   */
  askAi?: (request: SemanticAsk, at?: number, signal?: AbortSignal) => Promise<string>
  /**
   * save an export through the host (picker, download or desktop dialog); false when
   * the user closed the dialog
   */
  saveExport: (blob: Blob, name: string) => Promise<boolean>
  /** the host's question dialog, for the fonts an export replaces (font-embedding.md, 10) */
  confirm?: Platform['dialogs']['confirm']
  /** an export or a recording runs, in words, until the function given back: closing the tab would stop it */
  onBusy?: (message: string) => () => void
  /**
   * a deck as PowerPoint (`@gladoffice/pptx-artboard`, loaded by the host on demand);
   * `skipped` counts the elements the file could not hold, `effects` names those whose
   * animations it plays as others or leaves out, `workbooks` the charts whose own workbook gave
   * way to a new one, `scaled` that its pages were brought into the sizes PowerPoint opens,
   * `flyThroughLosses` what of a fly-through PowerPoint does not play, in words
   * (fly-through.md, 5). Hidden without it.
   */
  toPptx?: (
    doc: ArtboardDocument,
    left?: string[],
  ) => Promise<{
    bytes: Uint8Array
    skipped: number
    effects?: string[]
    workbooks?: number
    /** equations and embedded objects of a PowerPoint file that are now pictures in it */
    pictures?: number
    /** slide show settings a PowerPoint file could not take, by their labels */
    settings?: string[]
    scaled?: boolean
    flyThroughLosses?: string[]
    /** what of a recorded talk PowerPoint has not got, in words */
    recordingLosses?: string[]
  }>
  /** open generated code next to the design (the host's Code & Text) */
  onOpenCode?: (name: string, html: string) => void
  /** persistence for the uploads library; uploads last one session without it */
  storage?: EditorStorage
  /**
   * the desktop app hosts the editor (`Platform.app`): its storage is the app's own, so
   * nothing says data lives in the browser (My templates' note)
   */
  desktop?: boolean
  /** aborted when the editor closes: work that goes on behind it stops */
  closed?: AbortSignal
  /** the unsaved-changes flag changed */
  onDirty?: (dirty: boolean) => void
  /** the design was renamed (also called once on open) */
  onTitle?: (title: string) => void
  /** the kind of document, once on open and whenever it changes (the host's tab tile) */
  onKind?: (kind: DocKind) => void
}

export const [getEditorConfig, setEditorConfig] = createContext<EditorConfig>()
