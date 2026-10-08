// SPDX-License-Identifier: Apache-2.0
// The shell runs the design editor as an island (one iframe per document): the
// editor keeps its state in module-level stores, so each document needs its own
// JavaScript realm. The template library loads with it, never with the shell.
import type { EditorContext } from '@gladoffice/platform'
import type { ArtboardEditorHandle } from './mount'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<ArtboardEditorHandle> {
  const [{ mountEditor: mount }, { templateLibrary }] = await Promise.all([
    import('./mount'),
    import('@gladoffice/templates'),
  ])
  return mount(container, { ...context, templates: templateLibrary })
}
