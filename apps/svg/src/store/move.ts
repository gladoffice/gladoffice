// SPDX-License-Identifier: Apache-2.0
/**
 * Moving layers, shared by a canvas drag and the arrow keys (docs/spec/svg-bones.md,
 * Attaching parts): both read the layers as shown (`editor.displayProject`, an attached
 * part with its bone pose folded in) and move them by a distance on the artboard; the
 * animation interceptor takes the bone matrix back out.
 */
import {
  applyMatrix,
  findParentId,
  getNodeParentWorldMatrix,
  getNodeWorldMatrix,
  invertMatrix,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { NodeId, Project, Transform, Vec2 } from '../model/types'
import type { NodePropsPatch } from './commands'

/** A layer's transform as shown when a move, resize or rotation starts. */
export interface TransformSnapshot {
  id: NodeId
  transform: Transform
  parentInverse: Matrix
  anchorWorld: Vec2
}

/** The ids without those inside another selected group, in their order. */
function withoutSelectedAncestors(project: Project, selectedIds: readonly NodeId[]): NodeId[] {
  const selected = new Set(selectedIds)
  return selectedIds.filter((id) => {
    const visited = new Set<NodeId>([id])
    let parentId = findParentId(project, id)
    while (parentId && !visited.has(parentId)) {
      if (selected.has(parentId)) return false
      visited.add(parentId)
      parentId = findParentId(project, parentId)
    }
    return true
  })
}

/** The selected layers of `project` (pass the shown one) that a move takes. */
export function transformSnapshots(project: Project, ids: readonly NodeId[]): TransformSnapshot[] {
  return withoutSelectedAncestors(project, ids).flatMap((id) => {
    const node = project.nodes[id]
    if (!node) return []
    const parentInverse = invertMatrix(getNodeParentWorldMatrix(project, id))
    if (!parentInverse) return []
    return [
      {
        id,
        transform: { ...node.transform },
        parentInverse,
        anchorWorld: applyMatrix(getNodeWorldMatrix(project, id), {
          x: node.transform.anchorX,
          y: node.transform.anchorY,
        }),
      },
    ]
  })
}

/** An artboard distance in a layer's parent space. */
export function parentVector(inverse: Matrix, delta: Vec2): Vec2 {
  const origin = applyMatrix(inverse, { x: 0, y: 0 })
  const point = applyMatrix(inverse, delta)
  return { x: point.x - origin.x, y: point.y - origin.y }
}

/** Each snapshot's layer moved by `delta` on the artboard, as shown. */
export function movePatches(
  snapshots: readonly TransformSnapshot[],
  delta: Vec2,
): Record<NodeId, NodePropsPatch> {
  // no prototype: a layer id such as __proto__ is an ordinary key
  const patches: Record<NodeId, NodePropsPatch> = Object.create(null)
  for (const snapshot of snapshots) {
    const step = parentVector(snapshot.parentInverse, delta)
    patches[snapshot.id] = {
      transform: { x: snapshot.transform.x + step.x, y: snapshot.transform.y + step.y },
    }
  }
  return patches
}
