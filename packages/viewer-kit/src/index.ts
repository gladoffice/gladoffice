// SPDX-License-Identifier: Apache-2.0
/**
 * The viewer frame every viewer shares (docs/spec/viewers.md, The viewer frame): the File
 * row with Open and Save As, the viewer's content below it, and Save As through the
 * viewer's converters. A viewer never edits its file, but for the hex viewer (`edits`).
 */
import type { OfficeFile, PlaybackCommand, SaveFormat } from '@gladoffice/platform'

export { mountViewer } from './frame.svelte'

export interface Converter extends SaveFormat {
  /**
   * the converted file's bytes; loads its own writer on first use. With `notices`, what the
   * conversion changed (no sound, scaled down), in the UI language, for the shell to show
   * once the file is written. `ask`: the user's own Save As, so a format with options (the
   * video's GIF) may ask them in a dialog, and reject with an `AbortError` on Cancel; else
   * it asks nothing (agent-rpc.md, No editor dialog on an AI save).
   */
  convert(options: {
    onProgress?(done: number, total: number): void
    ask?: boolean
  }): Promise<Uint8Array | { bytes: Uint8Array; notices?: string[] }>
}

export interface Viewer {
  /** shown under the File row; the viewer mounts its own Svelte component there */
  mount(target: HTMLElement): () => void
  /** Save As formats, in the spec's order (the registry) */
  converters: Converter[]
  /** the viewer's own few buttons, in the File row after File */
  mountActions?(target: HTMLElement): () => void
  setLang?(lang: string): void
  focus?(): void
  /**
   * a viewer that changes its file in place (the hex viewer): the tab then saves as an editor's
   * does, and the shell's kind has `editsFile`; the viewer reports each change with `onEdit`
   */
  edits?: {
    capture(): { bytes: Uint8Array; rev: number }
    undo(): boolean
    redo(): boolean
    setReadOnly(readOnly: boolean): void
  }
  /** the tab's playback control (`EditorHandle.playback`; docs/spec/shell.md) */
  playback?(command: PlaybackCommand): void
  /**
   * what the agent reads (docs/spec/viewers.md, AI): a dynamic import of the viewer's
   * reader module, loaded with the first agent call, never with the viewer
   */
  reader?(): Promise<ViewerReader>
}

/**
 * A viewer's file as the agent reads it (docs/spec/viewers.md, AI). A reader returns a
 * whole part; the agent cuts it to the cap from the caller's offset and says how to go on.
 */
export interface ViewerReader {
  /** a short description of the file: kind, title, counts, the parts `read` accepts */
  info(): Promise<Record<string, unknown>>
  /**
   * a part of the content as text, or as JSON (a list is cut between its items);
   * `limit` is the cap of one call, for a reader that must not unpack more than it can show.
   * An unknown part or one that cannot be read throws an Error whose message says why.
   */
  read(request: { part?: string; limit: number }): Promise<{ text?: string; data?: unknown }>
  /**
   * a part as its own file, as the viewer's Extract or Save attachment writes it (`saves` in
   * `info` names the parts); `skipped`: what could not be unpacked and was left out. Throws
   * like `read`.
   */
  save?(part: string): Promise<{ file: OfficeFile; skipped?: string[] }>
}

/** the name without its last extension */
export function baseName(name: string): string {
  return name.replace(/\.[^./]*$/, '')
}

/**
 * the name with `ext` (without the dot) in place of its last extension; a compressed tar's
 * `.tar.gz` (or `.bz2`, `.xz`, `.zst`) counts as one
 */
export function renameTo(name: string, ext: string): string {
  return `${baseName(name.replace(/\.tar\.(?:gz|bz2|xz|zst)$/i, '.tar'))}.${ext}`
}
