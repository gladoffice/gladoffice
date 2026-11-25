// SPDX-License-Identifier: Apache-2.0
import type { PickModelOptions } from '@gladoffice/scene3d/library'
import { FEATURE_3D } from '@gladoffice/platform/features'
import type { ArtboardDocument } from '../types'
import { resolveKind } from '../export/html/kind'
import type { ArtboardEditorContext } from '../mount'

/**
 * The host's model library (docs/spec/scene3d-embed.md, Insert and properties), set when the
 * editor mounts: Insert › 3D model shows "From the model library" only with it.
 */
export const model3dHost: Pick<ArtboardEditorContext, 'pickLibraryModel'> = {}

/**
 * Whether the document offers Insert › 3D model and Replace model: Slides and Website & App
 * always (docs/spec/slides-stage.md, 3.2), Design only with the 3D switch on (scene3d.md,
 * Feature switch). Edit in 3D editor stays behind the switch everywhere.
 */
export const offersModel3d = (doc: ArtboardDocument, with3d = FEATURE_3D): boolean =>
  with3d || ['deck', 'site', 'app'].includes(resolveKind(doc))

/**
 * The 3D editor's model library over the editor, loaded on use. It lives here, in the
 * editor's own chunk, so the island reaches it through the editor: an `import()` of the
 * library in the island itself would count the browser and its catalogue in Design's and
 * Slides' first open (scene3d-embed.md, Budgets). It is the library's browser only, without
 * the 3D editor, so it is offered whatever the 3D switch says (slides-stage.md, 3.2).
 */
export function pickFromLibrary(
  options: PickModelOptions,
): Promise<{ name: string; bytes: Uint8Array } | null> {
  return import('@gladoffice/scene3d/library').then(({ pickModel }) => pickModel(options))
}
