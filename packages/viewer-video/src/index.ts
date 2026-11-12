// SPDX-License-Identifier: Apache-2.0
/**
 * The video viewer (docs/spec/viewers.md, Video). The shell imports this module only when a
 * video opens; the viewer, its encoders and Mediabunny load from here on use.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'

/** the extensions the viewer opens */
export const EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v']

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  return mountViewer(container, context, 'video', async (file, ctx) =>
    (await import('./viewer.svelte')).openVideo(file, ctx),
  )
}
