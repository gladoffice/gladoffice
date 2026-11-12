// SPDX-License-Identifier: Apache-2.0
/**
 * The e-book viewer (docs/spec/viewers.md, E-book): EPUB, MOBI, AZW3, AZW, FB2, FBZ and CBZ.
 * The shell imports this module dynamically; the reader, foliate-js and every writer load
 * only when a book opens or a Save As needs them.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'

/** the extensions the viewer opens */
export const EXTENSIONS = ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz']

export function mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle> {
  return mountViewer(container, context, 'ebook', async (file, ctx) =>
    (await import('./open.svelte')).openEbook(file, ctx),
  )
}
