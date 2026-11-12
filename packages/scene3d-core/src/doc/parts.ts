// SPDX-License-Identifier: Apache-2.0
/** The meshes of a node, which the `mesh` operation's `part` numbers (Phase 2: modelling). */
import type { Mesh, Object3D } from 'three'

/**
 * The meshes of a node in depth-first order: the node itself when it is a mesh, then its
 * parts, never those of another node under it. A primitive is part 0; a model's parts are
 * numbered so; a recipe is merged into one mesh before it is edited.
 */
export function meshParts(node: Object3D): Mesh[] {
  const list: Mesh[] = []
  const walk = (o: Object3D) => {
    if ((o as Mesh).isMesh) list.push(o as Mesh)
    for (const child of o.children) if (!child.userData.gd) walk(child)
  }
  walk(node)
  return list
}
