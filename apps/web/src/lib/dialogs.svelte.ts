// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile, SaveFormat, SaveOptions } from '@gladoffice/platform'
import { platform } from '@gladoffice/platform'
import type { FontEmbedSetting, FontEmbedState } from '@gladoffice/platform/font-embed'

export type CloseAnswer = 'cancel' | 'discard' | 'save'
/** a library item for a document with content (docs/spec/libraries.md, 3) */
export type LibraryUseAnswer = 'overwrite' | 'new' | 'cancel'

/** The shell dialogs; their components show whichever request is pending. */
export const dialogs = $state<{
  /** `kind`: the tab's kind, whose colour fills the primary button */
  close?: { name: string; kind?: string; answer(value: CloseAnswer): void }
  libraryUse?: { name: string; document: string; answer(value: LibraryUseAnswer): void }
  saveReady?: { name: string; kind?: string; start(): void; cancel(): void }
  confirm?: {
    title: string
    message: string
    confirm: string
    /** one text field, for `askText` (a version's note: docs/spec/git-folder.md) */
    field?: { label: string; value: string }
    answer(value: boolean): void
  }
  bridge?: { name: string; answer(allowed: boolean): void }
  saveFormat?: {
    name: string
    /** the tab's kind: a label may be the kind's own (`saveFormat_video_gif`) */
    kind?: string
    formats: SaveFormat[]
    selected: string
    /** the Embed fonts row, for formats with `fonts` (docs/spec/font-embedding.md, 2) */
    fonts?: SaveFontsRequest
    answer(format: SaveFormat | undefined): void
  }
}>({})

/** The Save As dialog's Embed fonts row: the editor's list, read when first shown. */
interface SaveFontsRequest {
  read(): Promise<FontEmbedState | undefined>
  /** set once the dialog asks; `none`: the editor gave no list (the row stays hidden) */
  status?: 'reading' | 'ready' | 'none'
  state?: FontEmbedState
  /** the user's change; unchanged, the stored setting holds */
  setting?: FontEmbedSetting
}

/** What Save As asks the editor for the Embed fonts row, and where the choice goes. */
export interface SaveFontsChoice {
  state(): Promise<FontEmbedState | undefined>
  choose(setting: FontEmbedSetting): void
}

/**
 * A modal yes/no question in the shell's own dialog (never a browser `confirm`).
 * The caller supplies already-translated text; a newer question cancels an older one.
 */
export function askConfirm(text: {
  title: string
  message: string
  confirm: string
}): Promise<boolean> {
  dialogs.confirm?.answer(false)
  return new Promise((resolve) => {
    // $state stores a proxy of the request, so it is recognized by its function
    function answer(value: boolean): void {
      if (dialogs.confirm?.answer === answer) dialogs.confirm = undefined
      resolve(value)
    }
    dialogs.confirm = { ...text, answer }
  })
}

/**
 * A short text in the same dialog as `askConfirm`, with one field: the text, or undefined
 * when the user cancels (Save with note…, Edit note…: docs/spec/git-folder.md).
 */
export async function askText(text: {
  title: string
  label: string
  value?: string
  confirm: string
}): Promise<string | undefined> {
  dialogs.confirm?.answer(false)
  return new Promise((resolve) => {
    function answer(value: boolean): void {
      // the field is edited through the state's proxy: read it there, before it goes
      const typed = dialogs.confirm?.field?.value ?? ''
      if (dialogs.confirm?.answer === answer) dialogs.confirm = undefined
      resolve(value ? typed : undefined)
    }
    dialogs.confirm = {
      title: text.title,
      message: '',
      confirm: text.confirm,
      field: { label: text.label, value: text.value ?? '' },
      answer,
    }
  })
}

/**
 * An outside AI asks to control the page (docs/spec/browser-bridge.md, Approval). The
 * bridge shows one prompt at a time; an aborted `signal` closes it, answering false.
 */
export function askBridgeApproval(name: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    // $state stores a proxy of the request, so it is recognized by its function
    function answer(allowed: boolean): void {
      if (dialogs.bridge?.answer === answer) dialogs.bridge = undefined
      signal.removeEventListener('abort', abort)
      resolve(allowed)
    }
    const abort = () => answer(false)
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    dialogs.bridge = { name, answer }
  })
}

/**
 * Save As › Save as type (docs/spec/shell.md): the type is chosen before the editor
 * serializes. Resolves the chosen format; closing the dialog cancels the save. For a format
 * that embeds fonts, `fonts` gives the Embed fonts row its list, and a changed setting goes
 * to `fonts.choose` when the user saves (docs/spec/font-embedding.md, 2).
 */
export function askSaveFormat(
  name: string,
  formats: SaveFormat[],
  current: SaveFormat | undefined,
  kind?: string,
  fonts?: SaveFontsChoice,
): Promise<SaveFormat> {
  return new Promise((resolve, reject) => {
    dialogs.saveFormat = {
      name,
      ...(kind ? { kind } : {}),
      formats,
      selected: (current ?? formats[0]!).id,
      ...(fonts ? { fonts: { read: fonts.state } } : {}),
      answer(format) {
        const setting = dialogs.saveFormat?.fonts?.setting
        dialogs.saveFormat = undefined
        if (format?.fonts && setting) fonts?.choose($state.snapshot(setting))
        if (format) resolve(format)
        else reject(new DOMException('Save canceled', 'AbortError'))
      },
    }
  })
}

export function askClose(name: string, kind?: string): Promise<CloseAnswer> {
  return new Promise((resolve) => {
    dialogs.close = {
      name,
      ...(kind ? { kind } : {}),
      answer(value) {
        dialogs.close = undefined
        resolve(value)
      },
    }
  })
}

/**
 * A library item chosen from its own editor whose document has content (docs/spec/libraries.md,
 * 3): Overwrite current, New (the default) or Cancel; Escape is Cancel.
 */
export function askLibraryUse(name: string, document: string): Promise<LibraryUseAnswer> {
  dialogs.libraryUse?.answer('cancel')
  return new Promise((resolve) => {
    // $state stores a proxy of the request, so it is recognized by its function
    function answer(value: LibraryUseAnswer): void {
      if (dialogs.libraryUse?.answer === answer) dialogs.libraryUse = undefined
      resolve(value)
    }
    dialogs.libraryUse = { name, document, answer }
  })
}

/**
 * Some browsers need a fresh click before they show a save picker. The dialog's
 * Continue button calls `start` inside that trusted click, before any await.
 */
export function askSaveGesture(
  file: OfficeFile,
  options: SaveOptions,
  signal?: AbortSignal,
  /** the saving tab's kind, whose colour fills Save file */
  kind?: string,
): Promise<OfficeFile> {
  return askGesture(file.name, () => platform.files.save(file, options), signal, kind)
}

/**
 * Ask for a click before an action that opens a save picker after a long wait.
 * A newer request cancels an older one, whose caller would otherwise wait forever;
 * so does `signal` (an AI run the user stopped).
 */
export function askGesture<T>(
  name: string,
  run: () => Promise<T>,
  signal?: AbortSignal,
  kind?: string,
): Promise<T> {
  dialogs.saveReady?.cancel()
  return new Promise((resolve, reject) => {
    let settled = false
    // $state stores a proxy of the request, so it is recognized by its functions
    const settle = (): boolean => {
      if (settled) return false
      settled = true
      if (dialogs.saveReady?.start === start) dialogs.saveReady = undefined
      return true
    }
    function start(): void {
      if (settle()) run().then(resolve, reject)
    }
    function cancel(): void {
      if (settle()) reject(new DOMException('Save canceled', 'AbortError'))
    }
    if (signal?.aborted) return cancel()
    signal?.addEventListener('abort', cancel, { once: true })
    dialogs.saveReady = { name, ...(kind ? { kind } : {}), start, cancel }
  })
}
