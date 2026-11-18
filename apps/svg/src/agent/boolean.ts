// SPDX-License-Identifier: Apache-2.0
/**
 * Boolean ops on shapes (docs/spec/svg-editor.md, AI: `path`): each outline goes through
 * the editor's own `to-path` and path engine, with its world transform, and is flattened
 * within 0.1 px; `polygon-clipping` (MIT, loaded on first use only) combines the
 * polygons. The result is one path at the first shape's place with its style.
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { pathDataToCubicPaths } from '../engine/path'
import { isConvertibleToPath, shapeToPathData } from '../engine/to-path'
import { BOOLEAN_MODES, isCombinable, type BooleanMode } from '../model/boolean'
import { createPath } from '../model/factories'
import {
  applyMatrix,
  getNodeParentWorldMatrix,
  getNodeWorldMatrix,
  invertMatrix,
  matrixForTransform,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { NodeId, Paint, PathNode, Project, SceneNode, Vec2 } from '../model/types'
import { RemoveNodesCommand } from '../store/structure-commands'

export { BOOLEAN_MODES, type BooleanMode }

type Pair = [number, number]
type Ring = Pair[]
type Polygon = Ring[]
type MultiPolygon = Polygon[]
type Geom = Polygon | MultiPolygon
/** The functions of `polygon-clipping` the ops use. */
export interface Clipper {
  union(geom: Geom, ...geoms: Geom[]): MultiPolygon
  intersection(geom: Geom, ...geoms: Geom[]): MultiPolygon
  difference(subject: Geom, ...clips: Geom[]): MultiPolygon
  xor(geom: Geom, ...geoms: Geom[]): MultiPolygon
}

let loading: Promise<Clipper> | undefined
/** `polygon-clipping`, imported the first time a boolean op runs. */
export function loadClipper(): Promise<Clipper> {
  loading ??= import('polygon-clipping').then(
    (module) => ((module as unknown as { default?: Clipper }).default ?? module) as Clipper,
    (error: unknown) => {
      // a failed load (offline, a new deploy) is tried again next time
      loading = undefined
      throw error
    },
  )
  return loading
}

/** How far a flattened outline may stray from the curve, in artboard px. */
export const FLATTEN_TOLERANCE = 0.1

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

const flatEnough = (p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, tolerance: number): boolean => {
  // the control points' distance from the chord bounds the curve's
  const dx = p3.x - p0.x
  const dy = p3.y - p0.y
  const length = Math.hypot(dx, dy)
  const distance = (p: Vec2) =>
    length < 1e-12
      ? Math.hypot(p.x - p0.x, p.y - p0.y)
      : Math.abs((p.x - p0.x) * dy - (p.y - p0.y) * dx) / length
  return Math.max(distance(p1), distance(p2)) <= tolerance
}

const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** A cubic from p0 to p3, flattened into points after p0 (p3 last). */
function flattenCubic(
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  tolerance: number,
  out: Vec2[],
  depth = 0,
): void {
  if (depth >= 16 || flatEnough(p0, p1, p2, p3, tolerance)) {
    out.push(p3)
    return
  }
  const a = mid(p0, p1)
  const b = mid(p1, p2)
  const c = mid(p2, p3)
  const d = mid(a, b)
  const e = mid(b, c)
  const m = mid(d, e)
  flattenCubic(p0, a, d, m, tolerance, out, depth + 1)
  flattenCubic(m, e, c, p3, tolerance, out, depth + 1)
}

/** Path data in a space `matrix` maps to artboard px, as closed rings within the tolerance. */
export function flattenPathData(
  d: string,
  matrix: Matrix,
  tolerance = FLATTEN_TOLERANCE,
): Vec2[][] | null {
  const paths = pathDataToCubicPaths(d)
  if (!paths) return null
  const rings: Vec2[][] = []
  for (const path of paths) {
    const count = path.vertices.length
    if (count === 0) continue
    const at = (point: Vec2) => applyMatrix(matrix, point)
    const vertex = (i: number) => at(path.vertices[i]!)
    const outHandle = (i: number) =>
      at({
        x: path.vertices[i]!.x + path.outTangents[i]!.x,
        y: path.vertices[i]!.y + path.outTangents[i]!.y,
      })
    const inHandle = (i: number) =>
      at({
        x: path.vertices[i]!.x + path.inTangents[i]!.x,
        y: path.vertices[i]!.y + path.inTangents[i]!.y,
      })
    const ring: Vec2[] = [vertex(0)]
    const segments = path.closed ? count : count - 1
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % count
      flattenCubic(vertex(i), outHandle(i), inHandle(next), vertex(next), tolerance, ring)
    }
    // a fill closes an open subpath with a straight line; the clipper closes rings itself
    if (ring.length > 1 && samePoint(ring[0]!, ring.at(-1)!)) ring.pop()
    if (ring.length >= 3) rings.push(ring)
  }
  return rings
}

const samePoint = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9

function signedArea(ring: Vec2[]): number {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    sum += a.x * b.y - b.x * a.y
  }
  return sum / 2
}

const asPolygon = (ring: Vec2[]): Polygon => [ring.map((p): Pair => [p.x, p.y])]

/** The outline of a node in artboard px, as one region (its fill rule applied). */
function nodeRegion(project: Project, node: SceneNode, clip: Clipper): MultiPolygon {
  const d = node.type === 'path' ? node.d : isConvertibleToPath(node) ? shapeToPathData(node) : ''
  const rings = flattenPathData(d, getNodeWorldMatrix(project, node.id))
  if (!rings) throw new OpError(`the path data of "${node.id}" cannot be read`)
  if (rings.length === 0) return []
  if (node.attrs?.['fill-rule'] === 'evenodd') {
    const [first, ...rest] = rings.map(asPolygon)
    return clip.xor(first!, ...rest)
  }
  // non-zero: rings wound like the largest one fill, rings wound against it cut holes
  const largest = rings.reduce((a, b) =>
    Math.abs(signedArea(b)) > Math.abs(signedArea(a)) ? b : a,
  )
  const sign = Math.sign(signedArea(largest))
  const filled = rings.filter((ring) => Math.sign(signedArea(ring)) !== -sign).map(asPolygon)
  const holes = rings.filter((ring) => Math.sign(signedArea(ring)) === -sign).map(asPolygon)
  if (!filled.length) return []
  const body = clip.union(filled[0]!, ...filled.slice(1))
  return holes.length ? clip.difference(body, ...holes) : body
}

const round = (value: number) => {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

/** Path data for a region: one subpath per ring, holes kept. */
function regionPathData(region: MultiPolygon, toLocal: Matrix): string {
  const parts: string[] = []
  for (const polygon of region)
    for (const ring of polygon) {
      const points = ring.slice(0, samePair(ring[0]!, ring.at(-1)!) ? -1 : undefined)
      if (points.length < 3) continue
      parts.push(
        points
          .map(([x, y], i) => {
            const p = applyMatrix(toLocal, { x, y })
            return `${i === 0 ? 'M' : 'L'}${round(p.x)} ${round(p.y)}`
          })
          .join(' ') + ' Z',
      )
    }
  return parts.join(' ')
}

const samePair = (a: Pair, b: Pair) => a[0] === b[0] && a[1] === b[1]

/** A gradient's points (and a radial one's radius) moved from the shape's own space into its parent's. */
function paintInParent(paint: Paint, matrix: Matrix): Paint {
  if (paint.kind === 'linear-gradient')
    return { ...paint, from: applyMatrix(matrix, paint.from), to: applyMatrix(matrix, paint.to) }
  if (paint.kind !== 'radial-gradient') return paint
  // the radius scales with the matrix's area (a non-uniform scale keeps a circle)
  const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c))
  return {
    ...paint,
    center: applyMatrix(matrix, paint.center),
    radius: paint.radius * scale,
    ...(paint.focal ? { focal: applyMatrix(matrix, paint.focal) } : {}),
  }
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
  const path: PathNode = {
    ...createPath({
      id: result.id,
      name: result.name ?? lead.name,
      d,
      opacity: lead.opacity,
      fill: paintInParent(lead.fill, own),
      stroke: lead.stroke ? { ...lead.stroke, paint: paintInParent(lead.stroke.paint, own) } : null,
      transform: { anchorX: box.x, anchorY: box.y },
      ...(holes ? { attrs: { 'fill-rule': 'evenodd' } } : {}),
    }),
    ...(lead.boneId ? { boneId: lead.boneId } : {}),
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
