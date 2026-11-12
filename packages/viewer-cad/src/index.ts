// SPDX-License-Identifier: Apache-2.0
/**
 * The CAD drawing viewer (docs/spec/viewers.md, CAD drawing): DXF, ASCII and binary, with
 * our own parser and SVG renderer. The shell imports this entry only when a drawing opens;
 * the viewer itself loads from here, the PNG and PDF writers on their Save As.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'

/** the extensions the viewer opens */
export const EXTENSIONS = ['dxf']

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  return mountViewer(container, context, 'cad', async (file, ctx) =>
    (await import('./viewer.svelte')).openCad(file, ctx),
  )
}
