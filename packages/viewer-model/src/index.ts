// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D model viewer (docs/spec/viewers.md, 3D model). The shell imports this module only
 * when a model opens; three.js comes with the viewer, imported from here on use.
 */
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { mountViewer } from '@gladoffice/viewer-kit'

/** the extensions the viewer opens */
export const EXTENSIONS = ['glb', 'gltf', 'obj', 'stl']

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<EditorHandle> {
  return mountViewer(container, context, 'model', async (file, ctx) =>
    (await import('./viewer.svelte')).openModel(file, ctx),
  )
}
