// SPDX-License-Identifier: Apache-2.0
/**
 * The DjVu & XPS viewer (docs/spec/viewers.md, Fixed-page documents). The shell imports this
 * module only when such a file opens; the viewer, then the format's reader, load from here
 * on use.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'

/** the extensions the viewer opens */
export const EXTENSIONS = ['djvu', 'djv', 'xps', 'oxps']

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  return mountViewer(container, context, 'paged', async (file, ctx) =>
    (await import('./viewer.svelte')).openPagedViewer(file, ctx),
  )
}
