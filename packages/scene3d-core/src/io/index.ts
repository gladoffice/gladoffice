// SPDX-License-Identifier: Apache-2.0
/**
 * @gladoffice/scene3d-core/io (docs/spec/scene3d.md): reading glTF, GLB, OBJ and STL,
 * writing GLB, OBJ and STL (each writer loaded on use), the glTF decoders (loaded on use),
 * and model statistics. No DOM.
 */
export { dracoFiles } from './decoders'
export { disposeObject, materialsOf } from './dispose'
export { ModelError, gltfJson, inside, neededDecoders, outsideFiles, type Decoder } from './gltf'
export { loadModel, type LoadedModel, type LoadOptions } from './load'
export { OTHER_ANIMATIONS } from './rest'
export { saveModel, type ModelFormat } from './save'
export { modelStats, triangles, type ModelStats } from './stats'
