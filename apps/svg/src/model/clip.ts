// SPDX-License-Identifier: Apache-2.0
/**
 * Clipping groups (docs/spec/svg-effects.md, Clipping): a group with `clip` is cut by its
 * top child, the clipping shape, which is not drawn. DOM-free.
 */
import { findParentId } from './geometry'
import type { GroupNode, NodeId, Project, SceneNode } from './types'

type ClipShape = Extract<SceneNode, { type: 'rect' | 'ellipse' | 'polygon' | 'path' | 'text' }>

const CLIP_TYPES = new Set<SceneNode['type']>(['rect', 'ellipse', 'polygon', 'path', 'text'])

/** The layers that can be a clipping shape. */
export function isClipShape(node: SceneNode | undefined): node is ClipShape {
  return node !== undefined && CLIP_TYPES.has(node.type)
}

/** The clipping shape of a clipping group; null for any other layer. */
export function clipShapeOf(
  project: Pick<Project, 'nodes'>,
  node: SceneNode | undefined,
): ClipShape | null {
  if (node?.type !== 'group' || !node.clip || node.children.length < 2) return null
  const top = project.nodes[node.children[node.children.length - 1]!]
  return isClipShape(top) ? top : null
}

/** The children a group draws: all but a clipping group's clipping shape. */
export function drawnChildren(project: Pick<Project, 'nodes'>, node: GroupNode): NodeId[] {
  return clipShapeOf(project, node) ? node.children.slice(0, -1) : node.children
}

/** The clipping group a layer is, or is directly inside; null for none. */
export function clipGroupOf(project: Project, id: NodeId): GroupNode | null {
  const node = project.nodes[id]
  if (node?.type === 'group' && node.clip) return node
  const parentId = findParentId(project, id)
  const parent = parentId ? project.nodes[parentId] : undefined
  return parent?.type === 'group' && parent.clip ? parent : null
}

/** The selected layers in layer order (bottom first) by their place among their siblings. */
function topMost(project: Project, ids: readonly NodeId[]): NodeId | undefined {
  const order: NodeId[] = []
  const visit = (id: NodeId) => {
    order.push(id)
    const node = project.nodes[id]
    if (node?.type === 'group') node.children.forEach(visit)
  }
  project.rootIds.forEach(visit)
  return [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b)).at(-1)
}

/** Why the layers cannot become a clipping group; null when they can. */
export function clipRefusal(project: Project, ids: readonly NodeId[]): string | null {
  const present = ids.filter((id) => project.nodes[id])
  if (present.length < 2) return 'a clipping mask needs two or more layers'
  const top = topMost(project, present)!
  if (!isClipShape(project.nodes[top]))
    return `the top layer "${top}" is a ${project.nodes[top]!.type}; the clipping shape must be a rectangle, ellipse, polygon, path or text`
  return null
}
