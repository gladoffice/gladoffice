// SPDX-License-Identifier: Apache-2.0
/**
 * The Notebook viewer (docs/spec/viewers.md, Notebook): Jupyter notebooks read only, in
 * the shared viewer frame. The shell imports this module only when such a file opens.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'
import { openNotebook } from './viewer.svelte'

/** the extensions this viewer opens */
export const EXTENSIONS = ['ipynb']

export function mountEditor(container: HTMLElement, context: EditorContext): Promise<EditorHandle> {
  return mountViewer(container, context, 'notebook', openNotebook)
}
