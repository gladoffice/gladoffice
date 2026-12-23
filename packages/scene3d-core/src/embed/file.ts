// SPDX-License-Identifier: Apache-2.0
/**
 * A model file for a page (docs/spec/scene3d-embed.md, Insert; docs/spec/docs-model3d.md,
 * Editor): a glb, gltf (self-contained), obj or stl file read by `../io`; a GLB is kept as
 * it is unless it names a file outside itself, the others are written as GLB. Loaded on use.
 */
import { Box3, Sphere } from 'three'
import { disposeObject, gltfJson, loadModel, outsideFiles, saveModel } from '../io'
import type { Model3dBounds } from './camera'

/** A model file as GLB bytes and its bounding sphere; throws when core cannot read it. */
export async function readModelFile(
  file: File,
): Promise<{ glb: Uint8Array; bounds: Model3dBounds }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { object, rest } = await loadModel(bytes, file.name)
  try {
    // written again without its outside pictures: the .glad reader refuses a model that
    // names an outside file, and an exported site would fetch it. Not on `missing`: that
    // also names the KTX2 pictures inside the file when nothing transcodes them.
    const keep = /\.glb$/i.test(file.name) && !outsideFiles(gltfJson(bytes)).length
    const glb = keep ? bytes : await saveModel(object, 'glb', rest?.copyright)
    const box = new Box3().setFromObject(object)
    const sphere = box.isEmpty() ? null : box.getBoundingSphere(new Sphere())
    return {
      glb,
      bounds: sphere
        ? { center: sphere.center.toArray(), radius: sphere.radius || 1 }
        : { center: [0, 0, 0], radius: 1 },
    }
  } finally {
    disposeObject(object)
  }
}
