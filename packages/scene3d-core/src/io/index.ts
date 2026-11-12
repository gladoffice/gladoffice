// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/scene3d-core/io (docs/spec/scene3d.md): reading glTF, GLB, OBJ and STL,
 * writing GLB, OBJ and STL (each writer loaded on use), and model statistics. No DOM.
 */
export { disposeObject, materialsOf } from './dispose'
export { ModelError, gltfJson, inside, missingDecoders, outsideFiles } from './gltf'
export { loadModel, type LoadedModel } from './load'
export { saveModel, type ModelFormat } from './save'
export { modelStats, triangles, type ModelStats } from './stats'
