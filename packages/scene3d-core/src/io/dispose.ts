// SPDX-License-Identifier: Apache-2.0
/** Freeing a model's GPU resources (docs/spec/scene3d.md, ./io). */
import type { Material, Mesh, Object3D } from 'three'

/** the materials of `object` and everything under it, each once */
export function materialsOf(object: Object3D): Material[] {
  const list = new Set<Material>()
  object.traverse((node) => {
    const m = (node as Mesh).material
    if (m) for (const one of Array.isArray(m) ? m : [m]) list.add(one)
  })
  return [...list]
}

/** frees the geometries, materials and textures of `object` and everything under it */
export function disposeObject(object: Object3D) {
  object.traverse((node) => {
    ;(node as Mesh).geometry?.dispose()
  })
  for (const m of materialsOf(object)) {
    for (const value of Object.values(m))
      if (value && typeof value === 'object' && 'isTexture' in value) value.dispose()
    m.dispose()
  }
}
