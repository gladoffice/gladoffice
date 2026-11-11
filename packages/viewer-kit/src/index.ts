// SPDX-License-Identifier: Apache-2.0
/**
 * The viewer frame every viewer shares (docs/spec/viewers.md, The viewer frame): the File
 * row with Open and Save As, the viewer's content below it, and Save As through the
 * viewer's converters. A viewer never edits its file.
 */
import type { SaveFormat } from '@gladoffice/platform'

export { mountViewer } from './frame.svelte'

export interface Converter extends SaveFormat {
  /** the converted file's bytes; loads its own writer on first use */
  convert(options: { onProgress?(done: number, total: number): void }): Promise<Uint8Array>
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
}

/** the name without its last extension */
export function baseName(name: string): string {
  return name.replace(/\.[^./]*$/, '')
}

/** the name with `ext` (without the dot) in place of its last extension */
export function renameTo(name: string, ext: string): string {
  return `${baseName(name)}.${ext}`
}
