// SPDX-License-Identifier: Apache-2.0
/**
 * Clipping groups (docs/spec/svg-effects.md, Clipping): a group with `clip` is cut by its
 * top child, the clipping shape, which is not drawn. DOM-free.
 */
import { findParentId, getNodeWorldBBox, paintOrder } from './geometry'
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

const REACH = 100_000

/**
 * The region a `<mask>` is written with, around its layer on a coarse grid: the same one for
 * every mask near the origin, and stable while the layer moves. The default, the group's box
 * and 10 % around it, is empty for a straight line, which has no height, and cuts off a thick
 * stroke.
 */
export function maskRegion(project: Pick<Project, 'nodes'>, layer: SceneNode) {
  // without parents, in the masked group's own coordinates
  const box = getNodeWorldBBox(project, layer.id, new Map())
  const start = (from: number, size: number) =>
    Math.round((from + size / 2) / REACH) * REACH - REACH
  return {
    maskUnits: 'userSpaceOnUse' as const,
    x: start(box.x, box.width),
    y: start(box.y, box.height),
    width: 2 * REACH,
    height: 2 * REACH,
  }
}

/** Whether attributes (by name) are a region `maskRegion` gives. */
export const isMaskRegion = (value: (name: string) => string | null): boolean =>
  value('maskUnits') === 'userSpaceOnUse' &&
  ['width', 'height'].every((name) => value(name) === String(2 * REACH)) &&
  ['x', 'y'].every((name) => !!value(name) && Number(value(name)) % REACH === 0)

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
