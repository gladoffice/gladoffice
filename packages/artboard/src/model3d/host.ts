// SPDX-License-Identifier: Apache-2.0
import type { ArtboardEditorContext } from '../mount'

/**
 * The host's model library (docs/spec/scene3d-embed.md, Insert and properties), set when the
 * editor mounts: Insert › 3D model shows "From the model library" only with it.
 */
export const model3dHost: Pick<ArtboardEditorContext, 'pickLibraryModel'> = {}
