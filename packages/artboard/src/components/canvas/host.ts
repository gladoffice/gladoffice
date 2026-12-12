// SPDX-License-Identifier: Apache-2.0
/**
 * What the canvas renderer reads from the editor (docs/spec/architecture.md, Artboard
 * layers): the selection, the document, the zoom, the show, and the few commands a media,
 * embed or 3D body runs on a click. The renderer (PageRenderer and the bodies it draws)
 * also runs without an editor, in thumbnails, exports and the CLI's page renderer, so it
 * never imports the editor's stores; the stores provide themselves here as they are
 * created (store/editorStore.svelte.ts, components/uiState.svelte.ts). Until then the
 * defaults below answer as a fresh editor would: nothing selected, an empty design at
 * zoom 1, no show.
 */
import type { ArtboardDocument } from '../../types'
import { createDocument } from '../../utils/factory'

/** Options of a document change (the editor store's `UpdateOpts`). */
interface CanvasUpdateOpts {
  transient?: boolean
  noHistory?: boolean
}

/** What the canvas reads from the editor store (store/editorStore.svelte.ts). */
interface CanvasEditor {
  /** the ids of the selected elements */
  readonly selection: readonly string[]
  select(ids: string[]): void
  /** the open document */
  readonly doc: ArtboardDocument
  readonly zoom: number
  /** rewrite the document in one undo step (or none, with `noHistory`) */
  mapDocument(fn: (doc: ArtboardDocument) => void, opts?: CanvasUpdateOpts): void
  /** the undo states before the open one */
  readonly past: readonly ArtboardDocument[]
  /** counts the whole documents that came in */
  readonly opened: number
  /** amend `base` and every state after it, as part of the step that made `base` */
  amendFrom(base: ArtboardDocument, fn: (doc: ArtboardDocument) => void): boolean
  /** the element being cropped, and ending the crop */
  readonly croppingId: string | null
  stopCrop(): void
  /** the text element being edited, and ending the edit */
  readonly editingTextId: string | null
  stopTextEdit(): void
}

/** What the canvas reads from the editor's UI state (components/uiState.svelte.ts). */
interface CanvasUi {
  /** a slide show is running */
  readonly presenting: boolean
}

let editor: CanvasEditor | undefined
let ui: CanvasUi | undefined
let blank: ArtboardDocument | undefined

/** The editor's state as the canvas sees it; inert until the stores provide themselves. */
export const canvasHost = {
  selection: (): readonly string[] => editor?.selection ?? [],
  select: (ids: string[]): void => editor?.select(ids),
  doc: (): ArtboardDocument =>
    editor?.doc ?? (blank ??= createDocument({ width: 1080, height: 1080 })),
  zoom: (): number => editor?.zoom ?? 1,
  mapDocument: (fn: (doc: ArtboardDocument) => void, opts?: CanvasUpdateOpts): void =>
    editor?.mapDocument(fn, opts),
  /** which whole document is open: it changes when another one comes in, never on undo */
  opened: (): number => editor?.opened ?? 0,
  /**
   * Rewrite every state of the history, undo and redo included, without an undo step but
   * as an unsaved change; false, changing nothing, once another document came in after
   * `opened`.
   */
  amendHistory: (opened: number, fn: (doc: ArtboardDocument) => void): boolean =>
    !!editor && editor.opened === opened && editor.amendFrom(editor.past[0] ?? editor.doc, fn),
  croppingId: (): string | null => editor?.croppingId ?? null,
  stopCrop: (): void => editor?.stopCrop(),
  editingTextId: (): string | null => editor?.editingTextId ?? null,
  stopTextEdit: (): void => editor?.stopTextEdit(),
  presenting: (): boolean => ui?.presenting ?? false,
}

/** A store hands itself to the canvas (called from its constructor). */
export function provideCanvasHost(part: { editor?: CanvasEditor; ui?: CanvasUi }): void {
  if (part.editor) editor = part.editor
  if (part.ui) ui = part.ui
}
