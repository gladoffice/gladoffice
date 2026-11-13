// SPDX-License-Identifier: Apache-2.0
import {
  applyMatrix,
  findParentId,
  getNodeParentWorldMatrix,
  getNodeWorldBBox,
  invertMatrix,
  unionBBoxes,
} from './geometry'
import type { NodeId, Project, Transform, Vec2 } from './types'

export type AlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom'
export type DistributionAxis = 'horizontal' | 'vertical' | 'x' | 'y'

function topLevelIds(project: Project, ids: NodeId[]): NodeId[] {
  const selected = new Set(ids.filter((id) => project.nodes[id]))
  return [...selected].filter((id) => {
    let parentId = findParentId(project, id)
    const seen = new Set<NodeId>()
    while (parentId && !seen.has(parentId)) {
      if (selected.has(parentId)) return false
      seen.add(parentId)
      parentId = findParentId(project, parentId)
    }
    return true
  })
}

function localDelta(project: Project, id: NodeId, delta: Vec2): Vec2 {
  const inverse = invertMatrix(getNodeParentWorldMatrix(project, id))
  if (!inverse) return { x: 0, y: 0 }
  const origin = applyMatrix(inverse, { x: 0, y: 0 })
  const point = applyMatrix(inverse, delta)
  return { x: point.x - origin.x, y: point.y - origin.y }
}

function moveNodes(project: Project, deltas: Map<NodeId, Vec2>): Project {
  if (deltas.size === 0) return project
  let changed = false
  const nodes = { ...project.nodes }
  deltas.forEach((worldDelta, id) => {
    const node = project.nodes[id]
    if (!node || (worldDelta.x === 0 && worldDelta.y === 0)) return
    const delta = localDelta(project, id, worldDelta)
    const transform: Transform = {
      ...node.transform,
      x: node.transform.x + delta.x,
      y: node.transform.y + delta.y,
    }
    nodes[id] = { ...node, transform }
    changed = true
  })
  return changed ? { ...project, nodes } : project
}

/** Two or more layers align to each other; one layer aligns to the artboard. */
export function alignNodes(project: Project, ids: NodeId[], mode: AlignMode): Project {
  const targets = topLevelIds(project, ids)
  if (targets.length === 0) return project
  const boxes = new Map(targets.map((id) => [id, getNodeWorldBBox(project, id)]))
  const union =
    targets.length === 1
      ? { x: 0, y: 0, width: project.width, height: project.height }
      : unionBBoxes([...boxes.values()])
  if (!union) return project
  const deltas = new Map<NodeId, Vec2>()

  targets.forEach((id) => {
    const box = boxes.get(id)
    if (!box) return
    if (mode === 'left') deltas.set(id, { x: union.x - box.x, y: 0 })
    if (mode === 'centerX')
      deltas.set(id, { x: union.x + union.width / 2 - (box.x + box.width / 2), y: 0 })
    if (mode === 'right') deltas.set(id, { x: union.x + union.width - (box.x + box.width), y: 0 })
    if (mode === 'top') deltas.set(id, { x: 0, y: union.y - box.y })
    if (mode === 'centerY')
      deltas.set(id, { x: 0, y: union.y + union.height / 2 - (box.y + box.height / 2) })
    if (mode === 'bottom')
      deltas.set(id, { x: 0, y: union.y + union.height - (box.y + box.height) })
  })
  return moveNodes(project, deltas)
}

export function distributeNodes(project: Project, ids: NodeId[], axis: DistributionAxis): Project {
  const targets = topLevelIds(project, ids)
  if (targets.length < 3) return project
  const horizontal = axis === 'horizontal' || axis === 'x'
  const entries = targets
    .map((id) => ({ id, box: getNodeWorldBBox(project, id) }))
    .sort((a, b) => {
      const aCenter = horizontal ? a.box.x + a.box.width / 2 : a.box.y + a.box.height / 2
      const bCenter = horizontal ? b.box.x + b.box.width / 2 : b.box.y + b.box.height / 2
      return aCenter - bCenter
    })
  const center = (entry: (typeof entries)[number]) =>
    horizontal ? entry.box.x + entry.box.width / 2 : entry.box.y + entry.box.height / 2
  const start = center(entries[0])
  const step = (center(entries.at(-1)!) - start) / (entries.length - 1)
  const deltas = new Map<NodeId, Vec2>()
  entries.forEach((entry, index) => {
    const delta = start + step * index - center(entry)
    deltas.set(entry.id, horizontal ? { x: delta, y: 0 } : { x: 0, y: delta })
  })
  return moveNodes(project, deltas)
}
