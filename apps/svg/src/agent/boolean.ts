// SPDX-License-Identifier: Apache-2.0
/**
 * Boolean ops on shapes (docs/spec/svg-editor.md, AI: `path`): each outline goes through
 * the editor's own `to-path` and path engine, with its world transform, and is flattened
 * within 0.1 px; `polygon-clipping` (MIT, loaded on first use only) combines the
 * polygons. The result is one path at the first shape's place with its style.
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { pathRegion, regionPathData, type Clipper, type MultiPolygon } from '../engine/region'
import { isConvertibleToPath, shapeToPathData } from '../engine/to-path'
import { BOOLEAN_MODES, isCombinable, type BooleanMode } from '../model/boolean'
import { createPath } from '../model/factories'
import {
  applyMatrix,
  findParentId,
  getNodeParentWorldMatrix,
  getNodeWorldMatrix,
  invertMatrix,
  matrixForTransform,
  transformPaint,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { NodeId, Paint, PathNode, Project, SceneNode, Stroke, Vec2 } from '../model/types'
import { parseColor } from '../io/svg-import-style'
import { presentationFieldsOf } from '../store/path-commands'
import { RemoveNodesCommand } from '../store/structure-commands'

export { BOOLEAN_MODES, type BooleanMode }
export { loadClipper, type Clipper, type MultiPolygon } from '../engine/region'

/** Why a node cannot take part in a boolean op (`model/boolean.ts`), or null when it can. */
export function booleanRefusal(node: SceneNode): string | null {
  if (isCombinable(node)) return null
  switch (node.type) {
    case 'line':
      return `"${node.id}" is a line, which has no area`
    case 'group':
      return `"${node.id}" is a group; ungroup it first or name its shapes`
    case 'text':
      return `"${node.id}" is text, which has no outline the editor can combine`
    case 'image':
      return `"${node.id}" is an image, which has no outline to combine`
    case 'foreign':
      return `"${node.id}" is markup the editor keeps as it is (${node.tag}), which it cannot combine`
  }
}

/** The outline of a node in artboard px, as one region (its fill rule applied). */
function nodeRegion(project: Project, node: SceneNode, clip: Clipper): MultiPolygon {
  const d = node.type === 'path' ? node.d : isConvertibleToPath(node) ? shapeToPathData(node) : ''
  const region = pathRegion(
    d,
    getNodeWorldMatrix(project, node.id),
    node.attrs?.['fill-rule'],
    clip,
  )
  if (!region) throw new OpError(`the path data of "${node.id}" cannot be read`)
  return region
}

/** The colour `currentColor` means for `node`: its own or the nearest ancestor's `color`. */
function currentColor(project: Project, node: SceneNode): string {
  for (let at: SceneNode | undefined = node; at;) {
    const color = at.attrs?.color
    if (color !== undefined) return parseColor(color) ?? '#000000'
    const parent = findParentId(project, at.id)
    at = parent === null ? undefined : project.nodes[parent]
  }
  return '#000000'
}

const isCurrentColor = (value: string | undefined) => value?.trim().toLowerCase() === 'currentcolor'

/** The bottom layer's fill as it shows: a `currentColor` one in its resolved colour. */
function shownFill(project: Project, node: SceneNode, own: Matrix): Paint {
  return isCurrentColor(node.attrs?.fill)
    ? { kind: 'solid', color: currentColor(project, node) }
    : transformPaint(node.fill, own)
}

/** The bottom layer's stroke as it shows; a `currentColor` one takes SVG's stroke defaults. */
function shownStroke(project: Project, node: SceneNode, own: Matrix): Stroke | null {
  if (node.stroke) return { ...node.stroke, paint: transformPaint(node.stroke.paint, own) }
  if (!isCurrentColor(node.attrs?.stroke)) return null
  const paint: Paint = { kind: 'solid', color: currentColor(project, node) }
  return { paint, width: 1, cap: 'butt', join: 'miter', dash: [], dashOffset: 0 }
}

/**
 * The shapes `ids` combined into one path `id` (the first shape's place, style and bone).
 * Throws with a reason when a node cannot take part or the result is empty.
 */
export function booleanShapes(
  project: Project,
  ids: readonly NodeId[],
  mode: BooleanMode,
  clip: Clipper,
  result: { id: string; name?: string },
): Project {
  const nodes = ids.map((id) => project.nodes[id]!)
  for (const node of nodes) {
    const refusal = booleanRefusal(node)
    if (refusal) throw new OpError(refusal)
  }
  const [first, ...rest] = nodes.map((node) => nodeRegion(project, node, clip))
  const region =
    mode === 'union'
      ? clip.union(first!, ...rest)
      : mode === 'subtract'
        ? clip.difference(first!, ...rest)
        : mode === 'intersect'
          ? clip.intersection(first!, ...rest)
          : clip.xor(first!, ...rest)
  const lead = nodes[0]!
  const parentWorld = getNodeParentWorldMatrix(project, lead.id)
  const toLocal = invertMatrix(parentWorld)
  if (!toLocal) throw new OpError(`"${lead.id}" sits in a group scaled to nothing`)
  const d = regionPathData(region, toLocal)
  if (!d) throw new OpError(`the ${mode} of these shapes is empty`)
  const holes = region.some((polygon) => polygon.length > 1)
  const own = matrixForTransform(lead.transform)
  const box = localBox(region, toLocal)
  // the bottom layer's other fields (effects, markers, bone, its look) stay, as Convert to
  // Path keeps them
  const kept = presentationFieldsOf(lead)
  const path: PathNode = {
    ...kept,
    ...createPath({
      id: result.id,
      name: result.name ?? lead.name,
      d,
      opacity: lead.opacity,
      fill: shownFill(project, lead, own),
      stroke: shownStroke(project, lead, own),
      transform: { anchorX: box.x, anchorY: box.y },
      ...(holes || kept.attrs
        ? { attrs: { ...kept.attrs, ...(holes ? { 'fill-rule': 'evenodd' } : {}) } }
        : {}),
    }),
    ...(lead.visible ? {} : { visible: false }),
  }
  // the path takes the first shape's place in the layer order, then the inputs go
  const parentId = Object.values(project.nodes).find(
    (node) => node.type === 'group' && node.children.includes(lead.id),
  )?.id
  const swap = (list: NodeId[]) => list.map((id) => (id === lead.id ? path.id : id))
  let next: Project = {
    ...project,
    nodes: { ...project.nodes, [path.id]: path },
    rootIds: parentId ? project.rootIds : swap(project.rootIds),
  }
  if (parentId) {
    const parent = next.nodes[parentId]
    if (parent?.type === 'group')
      next = {
        ...next,
        nodes: { ...next.nodes, [parentId]: { ...parent, children: swap(parent.children) } },
      }
  }
  // the first shape is already out of the tree; removing it drops its tracks
  return RemoveNodesCommand([...ids]).apply(next)
}

/** The centre of the region's box in the parent's space (the new path's anchor). */
function localBox(region: MultiPolygon, toLocal: Matrix): Vec2 {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const polygon of region)
    for (const ring of polygon)
      for (const [x, y] of ring) {
        const p = applyMatrix(toLocal, { x, y })
        minX = Math.min(minX, p.x)
        minY = Math.min(minY, p.y)
        maxX = Math.max(maxX, p.x)
        maxY = Math.max(maxY, p.y)
      }
  return Number.isFinite(minX) ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } : { x: 0, y: 0 }
}
