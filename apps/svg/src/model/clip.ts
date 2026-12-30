// SPDX-License-Identifier: Apache-2.0
/**
 * Clipping groups (docs/spec/svg-effects.md, Clipping): a group with `clip` is cut by its
 * top child, the clipping shape, which is not drawn. DOM-free.
 */
import { findParentId, paintOrder } from './geometry'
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

export type MaskMode = NonNullable<GroupNode['mask']>
export const MASK_MODES: readonly MaskMode[] = ['luminance', 'alpha']
export const isMaskMode = (value: unknown): value is MaskMode =>
  MASK_MODES.includes(value as MaskMode)

/**
 * The region every `<mask>` is written with. The default, the group's box and 10 % around it,
 * is empty for a straight line, which has no height, and cuts off a thick stroke.
 */
export const MASK_REGION = {
  maskUnits: 'userSpaceOnUse',
  x: -100_000,
  y: -100_000,
  width: 200_000,
  height: 200_000,
} as const

/** The mask layer of a masked group (docs/spec/svg-effects.md, Opacity masks); else null. */
export function maskLayerOf(
  project: Pick<Project, 'nodes'>,
  node: SceneNode | undefined,
): SceneNode | null {
  if (node?.type !== 'group' || !node.mask || node.clip || node.children.length < 2) return null
  return project.nodes[node.children[node.children.length - 1]!] ?? null
}

/** The children a group draws: all but a clipping group's shape or a masked group's mask. */
export function drawnChildren(project: Pick<Project, 'nodes'>, node: GroupNode): NodeId[] {
  return clipShapeOf(project, node) || maskLayerOf(project, node)
    ? node.children.slice(0, -1)
    : node.children
}

/** The masked group a layer is, or is directly inside; null for none. */
export function maskGroupOf(project: Project, id: NodeId): GroupNode | null {
  const node = project.nodes[id]
  if (node?.type === 'group' && node.mask) return node
  const parentId = findParentId(project, id)
  const parent = parentId ? project.nodes[parentId] : undefined
  return parent?.type === 'group' && parent.mask ? parent : null
}

/** Why the layers cannot become a masked group; null when they can. */
export function maskRefusal(project: Project, ids: readonly NodeId[]): string | null {
  return ids.filter((id) => project.nodes[id]).length < 2
    ? 'an opacity mask needs two or more layers'
    : null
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
  const order = paintOrder(project)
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
