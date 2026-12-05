// SPDX-License-Identifier: Apache-2.0
import { createGroup } from '../model/factories'
import { findParentId, getNodeWorldMatrix, invertMatrix, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import { inheritingGroup, materializeKeptPaint } from '../model/kept-paint'
import type { GroupNode, NodeId, Project, SceneNode, Transform } from '../model/types'
import type { Command } from './commands'

function childrenOf(project: Project, parentId: NodeId | null): NodeId[] | null {
  if (parentId === null) return project.rootIds
  const parent = project.nodes[parentId]
  return parent?.type === 'group' ? parent.children : null
}

function replaceChildren(project: Project, parentId: NodeId | null, children: NodeId[]): Project {
  if (parentId === null) return { ...project, rootIds: children }
  const parent = project.nodes[parentId]
  if (!parent || parent.type !== 'group') return project
  return {
    ...project,
    nodes: { ...project.nodes, [parentId]: { ...parent, children } },
  }
}

function detach(project: Project, id: NodeId): Project {
  const parentId = findParentId(project, id)
  const children = childrenOf(project, parentId)
  if (!children?.includes(id)) return project
  return replaceChildren(
    project,
    parentId,
    children.filter((childId) => childId !== id),
  )
}

function containsNode(project: Project, ancestorId: NodeId, id: NodeId): boolean {
  const ancestor = project.nodes[ancestorId]
  if (!ancestor || ancestor.type !== 'group') return false
  if (ancestor.children.includes(id)) return true
  return ancestor.children.some((childId) => containsNode(project, childId, id))
}

function insertAt(ids: NodeId[], id: NodeId, index: number): NodeId[] {
  const without = ids.filter((candidate) => candidate !== id)
  const target = Math.max(0, Math.min(without.length, index))
  return [...without.slice(0, target), id, ...without.slice(target)]
}

function transformForMatrix(matrix: Matrix, original: Transform): Transform {
  const scaleX = Math.hypot(matrix.a, matrix.b)
  const safeScaleX = scaleX < Number.EPSILON ? 0 : scaleX
  const rotation = safeScaleX === 0 ? 0 : (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI
  const scaleY =
    safeScaleX === 0
      ? Math.hypot(matrix.c, matrix.d)
      : (matrix.a * matrix.d - matrix.b * matrix.c) / safeScaleX
  const anchorX = original.anchorX
  const anchorY = original.anchorY

  return {
    x: matrix.e - anchorX + matrix.a * anchorX + matrix.c * anchorY,
    y: matrix.f - anchorY + matrix.b * anchorX + matrix.d * anchorY,
    rotation,
    scaleX: safeScaleX,
    scaleY,
    anchorX,
    anchorY,
  }
}

function topLevelSelection(project: Project, ids: NodeId[]): NodeId[] {
  const selected = new Set(ids.filter((id) => project.nodes[id]))
  return [...selected].filter((id) => {
    let parentId = findParentId(project, id)
    const visited = new Set<NodeId>([id])
    while (parentId && !visited.has(parentId)) {
      if (selected.has(parentId)) return false
      visited.add(parentId)
      parentId = findParentId(project, parentId)
    }
    return true
  })
}

function reparentWithWorldMatrix(
  project: Project,
  id: NodeId,
  parentId: NodeId | null,
  index: number,
  worldMatrix: Matrix,
): Project {
  const node = project.nodes[id]
  const destination = childrenOf(project, parentId)
  if (!node || !destination) return project
  const parentWorld = parentId ? getNodeWorldMatrix(project, parentId) : null
  const parentInverse = parentWorld
    ? invertMatrix(parentWorld)
    : {
        a: 1,
        b: 0,
        c: 0,
        d: 1,
        e: 0,
        f: 0,
      }
  if (!parentInverse) return project

  let next = detach(project, id)
  const nextDestination = childrenOf(next, parentId)
  if (!nextDestination) return project
  next = replaceChildren(next, parentId, insertAt(nextDestination, id, index))
  const localMatrix = multiplyMatrices(parentInverse, worldMatrix)
  // what it inherited from the old parents goes with it
  const moved = materializeKeptPaint(project, id)
  return {
    ...next,
    nodes: {
      ...next.nodes,
      [id]: { ...moved, transform: transformForMatrix(localMatrix, node.transform) },
    },
  }
}

export function AddNodeCommand(
  node: SceneNode,
  parentId: NodeId | null = null,
  index = Number.POSITIVE_INFINITY,
): Command {
  return {
    label: `Add ${node.name}`,
    apply(project) {
      if (project.nodes[node.id]) return project
      const destination = childrenOf(project, parentId)
      if (!destination) return project
      const at = Number.isFinite(index) ? index : destination.length
      const withNode = { ...project, nodes: { ...project.nodes, [node.id]: node } }
      return replaceChildren(withNode, parentId, insertAt(destination, node.id, at))
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

function descendants(project: Project, ids: NodeId[]): Set<NodeId> {
  const result = new Set<NodeId>()
  const visit = (id: NodeId) => {
    if (result.has(id)) return
    const node = project.nodes[id]
    if (!node) return
    result.add(id)
    if (node.type === 'group') node.children.forEach(visit)
  }
  ids.forEach(visit)
  return result
}

export function RemoveNodesCommand(nodeIds: NodeId[]): Command {
  return {
    label: nodeIds.length === 1 ? 'Delete layer' : 'Delete layers',
    apply(project) {
      const removed = descendants(project, nodeIds)
      if (removed.size === 0) return project
      const nodes = Object.fromEntries(
        Object.entries(project.nodes)
          .filter(([id]) => !removed.has(id))
          .map(([id, node]) => [
            id,
            node.type === 'group'
              ? { ...node, children: node.children.filter((childId) => !removed.has(childId)) }
              : node,
          ]),
      ) as Record<NodeId, SceneNode>
      return {
        ...project,
        nodes,
        rootIds: project.rootIds.filter((id) => !removed.has(id)),
        tracks: project.tracks.filter((track) => !removed.has(track.nodeId)),
      }
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

export function ReorderCommand(nodeId: NodeId, parentId: NodeId | null, index: number): Command {
  return {
    label: 'Reorder layer',
    apply(project) {
      const node = project.nodes[nodeId]
      if (!node || nodeId === parentId || (parentId && containsNode(project, nodeId, parentId))) {
        return project
      }
      const destination = childrenOf(project, parentId)
      if (!destination) return project
      const oldParentId = findParentId(project, nodeId)
      if (oldParentId === parentId) {
        const next = insertAt(destination, nodeId, index)
        return next.every((id, itemIndex) => destination[itemIndex] === id)
          ? project
          : replaceChildren(project, parentId, next)
      }
      return reparentWithWorldMatrix(
        project,
        nodeId,
        parentId,
        index,
        getNodeWorldMatrix(project, nodeId),
      )
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

function siblingOrder(project: Project, ids: NodeId[], parentId: NodeId | null): NodeId[] {
  const selected = new Set(ids)
  const siblings = childrenOf(project, parentId) ?? []
  const ordered = siblings.filter((id) => selected.has(id))
  const extras = ids.filter((id) => !ordered.includes(id))
  return [...ordered, ...extras]
}

export function GroupCommand(nodeIds: NodeId[], suppliedGroup?: GroupNode): Command {
  const group = suppliedGroup ?? createGroup({ id: crypto.randomUUID(), name: 'Group' })
  return {
    label: 'Group selection',
    apply(project) {
      const ids = topLevelSelection(project, nodeIds)
      if (ids.length === 0 || project.nodes[group.id]) return project
      const parentIds = ids.map((id) => findParentId(project, id))
      const commonParent = parentIds.every((id) => id === parentIds[0]) ? parentIds[0] : null
      if (commonParent && ids.includes(commonParent)) return project
      const ordered = siblingOrder(project, ids, commonParent)
      const worldMatrices = new Map(ordered.map((id) => [id, getNodeWorldMatrix(project, id)]))
      const siblings = childrenOf(project, commonParent) ?? project.rootIds
      const positions = ordered.map((id) => siblings.indexOf(id)).filter((index) => index >= 0)
      const insertionIndex = positions.length > 0 ? Math.min(...positions) : siblings.length
      const groupNode: GroupNode = inheritingGroup({ ...group, children: ordered })

      let next = project
      ordered.forEach((id) => {
        next = detach(next, id)
      })
      next = { ...next, nodes: { ...next.nodes, [group.id]: groupNode } }
      const destination = childrenOf(next, commonParent)
      if (!destination) return project
      next = replaceChildren(next, commonParent, insertAt(destination, group.id, insertionIndex))

      const groupWorld = getNodeWorldMatrix(next, group.id)
      const inverse = invertMatrix(groupWorld)
      if (!inverse) return project
      const nodes = { ...next.nodes }
      ordered.forEach((id) => {
        const child = nodes[id]
        const world = worldMatrices.get(id)
        if (!child || !world) return
        nodes[id] = {
          ...child,
          transform: transformForMatrix(multiplyMatrices(inverse, world), child.transform),
        }
      })
      return { ...next, nodes }
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

export function UngroupCommand(groupIds: NodeId[] | NodeId): Command {
  const requestedIds = Array.isArray(groupIds) ? groupIds : [groupIds]
  return {
    label: requestedIds.length === 1 ? 'Ungroup' : 'Ungroup layers',
    apply(project) {
      let next = project
      for (const groupId of requestedIds) {
        const group = next.nodes[groupId]
        if (!group || group.type !== 'group') continue
        const parentId = findParentId(next, groupId)
        const siblings = childrenOf(next, parentId)
        if (!siblings) continue
        const worldMatrices = new Map(
          group.children.map((id) => [id, getNodeWorldMatrix(next, id)]),
        )
        const parentWorld = parentId ? getNodeWorldMatrix(next, parentId) : null
        const parentInverse = parentWorld
          ? invertMatrix(parentWorld)
          : {
              a: 1,
              b: 0,
              c: 0,
              d: 1,
              e: 0,
              f: 0,
            }
        if (!parentInverse) continue

        const nextSiblings = siblings.flatMap((id) => (id === groupId ? group.children : [id]))
        const hierarchy = replaceChildren(next, parentId, nextSiblings)
        const nodes = { ...hierarchy.nodes }
        group.children.forEach((childId) => {
          const world = worldMatrices.get(childId)
          if (!nodes[childId] || !world) return
          // what the children inherited from the group goes with them
          const child = materializeKeptPaint(next, childId)
          nodes[childId] = {
            ...child,
            transform: transformForMatrix(multiplyMatrices(parentInverse, world), child.transform),
          }
        })
        delete nodes[groupId]
        next = {
          ...hierarchy,
          nodes,
          tracks: next.tracks.filter((track) => track.nodeId !== groupId),
        }
      }
      return next
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

export type ArrangeDirection = 'forward' | 'backward' | 'front' | 'back'

const ARRANGE_LABELS: Record<ArrangeDirection, string> = {
  forward: 'Bring forward',
  backward: 'Send backward',
  front: 'Bring to front',
  back: 'Send to back',
}

/** One sibling list in the new stacking order; index 0 is drawn first (at the back). */
function arrangeSiblings(
  siblings: NodeId[],
  selected: Set<NodeId>,
  direction: ArrangeDirection,
): NodeId[] {
  if (direction === 'front' || direction === 'back') {
    const moved = siblings.filter((id) => selected.has(id))
    const rest = siblings.filter((id) => !selected.has(id))
    return direction === 'front' ? [...rest, ...moved] : [...moved, ...rest]
  }
  const next = [...siblings]
  // A run of selected neighbours steps past the next unselected sibling together.
  if (direction === 'forward') {
    for (let index = next.length - 2; index >= 0; index -= 1) {
      if (selected.has(next[index]) && !selected.has(next[index + 1]))
        [next[index], next[index + 1]] = [next[index + 1], next[index]]
    }
  } else {
    for (let index = 1; index < next.length; index += 1) {
      if (selected.has(next[index]) && !selected.has(next[index - 1]))
        [next[index], next[index - 1]] = [next[index - 1], next[index]]
    }
  }
  return next
}

/** Bring forward, send backward, to front or to back, each layer within its own parent. */
export function ArrangeCommand(nodeIds: NodeId[], direction: ArrangeDirection): Command {
  return {
    label: ARRANGE_LABELS[direction],
    apply(project) {
      const ids = topLevelSelection(project, nodeIds)
      const parents = new Map<NodeId | null, Set<NodeId>>()
      for (const id of ids) {
        const parentId = findParentId(project, id)
        parents.set(parentId, (parents.get(parentId) ?? new Set()).add(id))
      }
      let next = project
      for (const [parentId, selected] of parents) {
        const siblings = childrenOf(next, parentId)
        if (!siblings) continue
        const arranged = arrangeSiblings(siblings, selected, direction)
        if (arranged.some((id, index) => id !== siblings[index]))
          next = replaceChildren(next, parentId, arranged)
      }
      return next
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
