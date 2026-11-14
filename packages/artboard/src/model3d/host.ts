// SPDX-License-Identifier: Apache-2.0
import type { PickModelOptions } from '@gladoffice/scene3d/library'
import { FEATURE_3D } from '@gladoffice/platform/features'
import type { ArtboardEditorContext } from '../mount'

/**
 * The host's model library (docs/spec/scene3d-embed.md, Insert and properties), set when the
 * editor mounts: Insert › 3D model shows "From the model library" only with it.
 */
export const model3dHost: Pick<ArtboardEditorContext, 'pickLibraryModel'> = {}

/**
 * The 3D editor's model library over the editor, loaded on use. It lives here, in the
 * editor's own chunk, so the island reaches it through the editor: an `import()` of the
 * library in the island itself would count the browser and its catalogue in Design's and
 * Slides' first open (scene3d-embed.md, Budgets). With the 3D switch off there is no library
 * (scene3d.md, Feature switch) and the off build drops the `import()`.
 */
export function pickFromLibrary(
  options: PickModelOptions,
): Promise<{ name: string; bytes: Uint8Array } | null> {
  return FEATURE_3D
    ? import('@gladoffice/scene3d/library').then(({ pickModel }) => pickModel(options))
    : Promise.resolve(null)
}
