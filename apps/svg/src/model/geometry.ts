// SPDX-License-Identifier: Apache-2.0
import { pathDataToCubicPaths } from '../engine/path'
import { arcHull, isPartialEllipse } from './arc'
import { drawnMarkers } from './markers'
import type { NodeId, Paint, Project, SceneNode, Transform, Vec2 } from './types'

export interface BBox {
  x: number
  y: number
  width: number
  height: number
}

export interface Matrix {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

export function multiplyMatrices(left: Matrix, right: Matrix): Matrix {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  }
}

function translation(x: number, y: number): Matrix {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y }
}

function rotation(degrees: number): Matrix {
  const radians = (degrees * Math.PI) / 180
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  return { a: cosine, b: sine, c: -sine, d: cosine, e: 0, f: 0 }
}

function scaling(x: number, y: number): Matrix {
  return { a: x, b: 0, c: 0, d: y, e: 0, f: 0 }
}

function skewingX(degrees: number): Matrix {
  return { a: 1, b: 0, c: Math.tan((degrees * Math.PI) / 180), d: 1, e: 0, f: 0 }
}

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI
}

/** a number with float noise taken off: 0 below 1e-10, else 8 decimals at most */
export function cleanNumber(value: number): number {
  if (Math.abs(value) < 1e-10) return 0
  return Number(value.toFixed(8))
}

/** `value` kept within [min, max], by default [0, 1] */
export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

function around(matrix: Matrix, x: number, y: number): Matrix {
  return multiplyMatrices(multiplyMatrices(translation(x, y), matrix), translation(-x, -y))
}

export function matrixForTransform(transform: Transform): Matrix {
  const rotated = around(rotation(transform.rotation), transform.anchorX, transform.anchorY)
  const scaled = around(
    scaling(transform.scaleX, transform.scaleY),
    transform.anchorX,
    transform.anchorY,
  )
  const placed = multiplyMatrices(
    multiplyMatrices(translation(transform.x, transform.y), rotated),
    scaled,
  )
  const skewX = transform.skewX ?? 0
  if (skewX === 0) return placed
  return multiplyMatrices(placed, around(skewingX(skewX), transform.anchorX, transform.anchorY))
}

/** Translate, rotate and scale approximation used when a matrix carries no skew. */
function decomposeWithoutSkew(matrix: Matrix): Transform {
  const scaleX = Math.hypot(matrix.a, matrix.b)
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c
  const scaleY = scaleX > 1e-10 ? determinant / scaleX : Math.hypot(matrix.c, matrix.d)
  const rotationDegrees = scaleX > 1e-10 ? toDegrees(Math.atan2(matrix.b, matrix.a)) : 0
  return {
    x: cleanNumber(matrix.e),
    y: cleanNumber(matrix.f),
    rotation: cleanNumber(rotationDegrees),
    scaleX: cleanNumber(scaleX),
    scaleY: cleanNumber(scaleY),
    anchorX: 0,
    anchorY: 0,
  }
}

/**
 * Split an affine matrix into the editor transform (anchor at the origin).
 * `exact` is false for singular matrices, where the translate/rotate/scale
 * approximation is returned instead.
 */
export function decomposeMatrix(matrix: Matrix): { transform: Transform; exact: boolean } {
  const scaleX = Math.hypot(matrix.a, matrix.b)
  if (scaleX < 1e-12) return { transform: decomposeWithoutSkew(matrix), exact: false }
  const shear = matrix.a * matrix.c + matrix.b * matrix.d
  if (Math.abs(shear) < 1e-9) return { transform: decomposeWithoutSkew(matrix), exact: true }
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c
  return {
    transform: {
      x: cleanNumber(matrix.e),
      y: cleanNumber(matrix.f),
      rotation: cleanNumber(toDegrees(Math.atan2(matrix.b, matrix.a))),
      scaleX: cleanNumber(scaleX),
      scaleY: cleanNumber(determinant / scaleX),
      anchorX: 0,
      anchorY: 0,
      skewX: cleanNumber(toDegrees(Math.atan2(shear, matrix.a * matrix.a + matrix.b * matrix.b))),
    },
    exact: true,
  }
}

/** True when the transform has no visible effect; the anchor is irrelevant. */
export function isIdentityTransform(transform: Transform): boolean {
  return (
    transform.x === 0 &&
    transform.y === 0 &&
    transform.rotation === 0 &&
    transform.scaleX === 1 &&
    transform.scaleY === 1 &&
    (transform.skewX ?? 0) === 0
  )
}

export function compensateTransformForAnchor(
  transform: Transform,
  anchorX: number,
  anchorY: number,
): Transform {
  const before = matrixForTransform(transform)
  const anchored = { ...transform, anchorX, anchorY }
  const after = matrixForTransform(anchored)
  return {
    ...anchored,
    x: transform.x + before.e - after.e,
    y: transform.y + before.f - after.f,
  }
}

export function applyMatrix(matrix: Matrix, point: Vec2): Vec2 {
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
  }
}

/** A gradient's points (and a radial one's radius) mapped by `matrix`, e.g. from a shape's own space into its parent's. */
export function transformPaint(paint: Paint, matrix: Matrix): Paint {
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

/** `paint` in the coordinates of a shape whose own origin sits at `offset`. */
export function shiftPaint(paint: Paint, offset: Vec2): Paint {
  return transformPaint(paint, translation(-offset.x, -offset.y))
}

/**
 * The transform of a layer drawn at `origin` in its own coordinates instead of at 0,0, so it
 * stays in place (docs/spec/svg-editor.md, Source coordinates).
 */
export function transformAtOrigin(transform: Transform, origin: Vec2): Transform {
  return {
    ...transform,
    x: transform.x - origin.x,
    y: transform.y - origin.y,
    anchorX: transform.anchorX + origin.x,
    anchorY: transform.anchorY + origin.y,
  }
}

/** Whether something kept as written is measured in the source element's coordinates. */
export function readsCoordinates({
  attrs,
  preservedChildren,
}: Pick<SceneNode, 'attrs' | 'preservedChildren'>): boolean {
  return (
    Object.values(attrs ?? {}).some((value) => value.includes('url(')) ||
    /<(?:animate|set\b)/.test(preservedChildren ?? '')
  )
}

/** A layer's paint in the coordinates it is drawn in: its own, moved to its `origin`. */
export function drawnPaint<T extends Paint>({ origin }: SceneNode, paint: T): T {
  return origin ? (transformPaint(paint, translation(origin.x, origin.y)) as T) : paint
}

export function invertMatrix(matrix: Matrix): Matrix | null {
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c
  if (Math.abs(determinant) < Number.EPSILON) return null

  return {
    a: matrix.d / determinant,
    b: -matrix.b / determinant,
    c: -matrix.c / determinant,
    d: matrix.a / determinant,
    e: (matrix.c * matrix.f - matrix.d * matrix.e) / determinant,
    f: (matrix.b * matrix.e - matrix.a * matrix.f) / determinant,
  }
}

export function findParentId(project: Pick<Project, 'nodes'>, id: NodeId): NodeId | null {
  for (const node of Object.values(project.nodes)) {
    if (node.type === 'group' && node.children.includes(id)) return node.id
  }
  return null
}

/** Every node id in paint order, the bottom-most first. */
export function paintOrder(project: Project): NodeId[] {
  const order: NodeId[] = []
  const visit = (id: NodeId) => {
    order.push(id)
    const node = project.nodes[id]
    if (node?.type === 'group') node.children.forEach(visit)
  }
  project.rootIds.forEach(visit)
  return order
}

/** The existing ids without those inside another of them, each once, in their order. */
export function topLevelIds(project: Project, ids: NodeId[]): NodeId[] {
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

/** Each grouped node's group, for many lookups in one document (`findParentId` searches). */
export function parentIndex(project: Project): Map<NodeId, NodeId> {
  const parents = new Map<NodeId, NodeId>()
  for (const node of Object.values(project.nodes))
    if (node.type === 'group')
      for (const child of node.children) if (!parents.has(child)) parents.set(child, node.id)
  return parents
}

/** `parents`: the document's `parentIndex`, when many nodes are looked up */
export function getNodeParentWorldMatrix(
  project: Pick<Project, 'nodes'>,
  id: NodeId,
  parents?: ReadonlyMap<NodeId, NodeId>,
): Matrix {
  const parentOf = (child: NodeId) =>
    parents ? (parents.get(child) ?? null) : findParentId(project, child)
  const chain: SceneNode[] = []
  const visited = new Set<NodeId>([id])
  let parentId = parentOf(id)

  while (parentId && !visited.has(parentId)) {
    const parent = project.nodes[parentId]
    if (!parent) break
    chain.unshift(parent)
    visited.add(parentId)
    parentId = parentOf(parentId)
  }

  return chain.reduce(
    (matrix, node) => multiplyMatrices(matrix, matrixForTransform(node.transform)),
    IDENTITY,
  )
}

export function getNodeWorldMatrix(
  project: Project,
  id: NodeId,
  parents?: ReadonlyMap<NodeId, NodeId>,
): Matrix {
  const node = project.nodes[id]
  if (!node) return IDENTITY
  return multiplyMatrices(
    getNodeParentWorldMatrix(project, id, parents),
    matrixForTransform(node.transform),
  )
}

/** The box of `points`, in one loop (a spread of many points overflows the call stack). */
export function boundsFromPoints(points: Vec2[]): BBox {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y } of points) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * Points whose box holds the whole path: every segment as cubics (arcs as SVG draws them,
 * radii, large-arc and sweep flags included; smooth curves with their reflected controls)
 * and their control points, which a cubic never leaves (a straight segment adds its ends
 * alone). Unparsable data falls back to its end and control points as written.
 */
function pathHull(path: string): Vec2[] {
  const { entries } = outlineCache
  const known = entries.get(path)
  if (known) {
    // the most recently used outline is the last to go
    entries.delete(path)
    entries.set(path, known)
    return known.hull
  }
  const points = measureHull(path)
  const hull = convexHull(points)
  // the measured points, at least one, and the data itself, which the key holds
  const cost = Math.max(1, points.length) + Math.ceil(path.length / 8)
  // one outline over the whole budget is measured each time, never kept: keeping it would
  // push every other outline out, then itself
  if (cost > outlineCache.budget) return hull
  entries.set(path, { hull, cost })
  outlineCache.cost += cost
  // the least recently used go first; a reshape's passing outlines age out
  for (const [oldest, entry] of entries) {
    if (outlineCache.cost <= outlineCache.budget) break
    entries.delete(oldest)
    outlineCache.cost -= entry.cost
  }
  return hull
}

/**
 * Each path data's convex hull, which holds its box under any matrix, so a paint-only edit
 * or a move (neither changes the data) measures no outline again. Bounded by `budget`
 * (least recently used first out) and emptied when a document opens.
 */
export const outlineCache = {
  budget: 2_000_000,
  cost: 0,
  entries: new Map<string, { hull: Vec2[]; cost: number }>(),
  clear(): void {
    this.entries.clear()
    this.cost = 0
  },
}

/** The convex hull of points (Andrew's monotone chain), in order round it. */
function convexHull(points: Vec2[]): Vec2[] {
  if (points.length <= 3) return points
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const half = (ordered: Vec2[]) => {
    const chain: Vec2[] = []
    for (const point of ordered) {
      while (chain.length >= 2 && cross(chain.at(-2)!, chain.at(-1)!, point) <= 0) chain.pop()
      chain.push(point)
    }
    return chain.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

function measureHull(path: string): Vec2[] {
  const cubics = pathDataToCubicPaths(path)
  if (!cubics) return pathPoints(path)
  const points: Vec2[] = []
  for (const cubic of cubics)
    cubic.vertices.forEach((vertex, index) => {
      points.push(vertex)
      for (const tangent of [cubic.inTangents[index]!, cubic.outTangents[index]!])
        if (tangent.x !== 0 || tangent.y !== 0)
          points.push({ x: vertex.x + tangent.x, y: vertex.y + tangent.y })
    })
  return points
}

type Cubic = readonly [Vec2, Vec2, Vec2, Vec2]

/** The point of a cubic at `t`. */
export function cubicAt([p0, p1, p2, p3]: Cubic, t: number): Vec2 {
  const at = (k: 'x' | 'y') =>
    (1 - t) ** 3 * p0[k] + 3 * (1 - t) * t * ((1 - t) * p1[k] + t * p2[k]) + t ** 3 * p3[k]
  return { x: at('x'), y: at('y') }
}

/** Where a cubic turns on either axis: its extremes beside its ends. */
export function cubicTurns([p0, p1, p2, p3]: Cubic): number[] {
  return (['x', 'y'] as const).flatMap((k) => {
    // a t² + 2 b t + c = 0
    const c = p1[k] - p0[k]
    const b = p2[k] - p1[k] - c
    const a = p3[k] - p2[k] - c - 2 * b
    const root = Math.sqrt(b * b - a * c)
    const turns = Math.abs(a) < 1e-9 ? [-c / (2 * b)] : [(root - b) / a, (-root - b) / a]
    return turns.filter((t) => t > 0 && t < 1)
  })
}

/** A path's box with its curves at their extremes, as SVG's objectBoundingBox measures it. */
export function pathBounds(path: string): BBox {
  const cubics = pathDataToCubicPaths(path)
  if (!cubics) return boundsFromPoints(pathPoints(path))
  const points: Vec2[] = []
  for (const { vertices, inTangents, outTangents, closed } of cubics) {
    points.push(...vertices)
    for (let i = closed ? 0 : 1; i < vertices.length; i++) {
      const before = (i || vertices.length) - 1
      const [p0, p3] = [vertices[before]!, vertices[i]!]
      const p1 = { x: p0.x + outTangents[before]!.x, y: p0.y + outTangents[before]!.y }
      const p2 = { x: p3.x + inTangents[i]!.x, y: p3.y + inTangents[i]!.y }
      const curve = [p0, p1, p2, p3] as const
      for (const t of cubicTurns(curve)) points.push(cubicAt(curve, t))
    }
  }
  return boundsFromPoints(points)
}

function pathPoints(path: string): Vec2[] {
  const tokens = path.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g)
  if (!tokens) return []

  const points: Vec2[] = []
  let command = ''
  let cursor = { x: 0, y: 0 }
  let subpathStart = { x: 0, y: 0 }
  let index = 0
  const isCommand = (token: string) => /^[a-zA-Z]$/.test(token)
  const read = () => Number(tokens[index++])
  const hasNumbers = (count: number) =>
    index + count <= tokens.length &&
    tokens.slice(index, index + count).every((token) => !isCommand(token))
  const resolve = (x: number, y: number, relative: boolean, base = cursor): Vec2 =>
    relative ? { x: base.x + x, y: base.y + y } : { x, y }
  const readPoint = (relative: boolean, base = cursor) => {
    const point = resolve(read(), read(), relative, base)
    points.push(point)
    return point
  }

  while (index < tokens.length) {
    if (isCommand(tokens[index])) command = tokens[index++]
    if (!command) break
    const relative = command === command.toLowerCase()
    const upper = command.toUpperCase()

    if (upper === 'Z') {
      cursor = subpathStart
      points.push(cursor)
      command = ''
      continue
    }
    if (index >= tokens.length || isCommand(tokens[index])) continue

    if (upper === 'M' || upper === 'L' || upper === 'T') {
      if (!hasNumbers(2)) break
      cursor = readPoint(relative)
      if (upper === 'M') {
        subpathStart = cursor
        command = relative ? 'l' : 'L'
      }
      continue
    }
    if (upper === 'H') {
      if (!hasNumbers(1)) break
      const x = read()
      cursor = relative ? { x: cursor.x + x, y: cursor.y } : { x, y: cursor.y }
      points.push(cursor)
      continue
    }
    if (upper === 'V') {
      if (!hasNumbers(1)) break
      const y = read()
      cursor = relative ? { x: cursor.x, y: cursor.y + y } : { x: cursor.x, y }
      points.push(cursor)
      continue
    }

    if (upper === 'C') {
      if (!hasNumbers(6)) break
      const base = cursor
      readPoint(relative, base)
      readPoint(relative, base)
      cursor = readPoint(relative, base)
      continue
    }
    if (upper === 'S' || upper === 'Q') {
      if (!hasNumbers(4)) break
      const base = cursor
      readPoint(relative, base)
      cursor = readPoint(relative, base)
      continue
    }
    if (upper === 'A') {
      if (!hasNumbers(7)) break
      const base = cursor
      let radiusX = Math.abs(read())
      let radiusY = Math.abs(read())
      const turn = (read() * Math.PI) / 180
      read()
      read()
      cursor = readPoint(relative, base)
      if (radiusX > 0 && radiusY > 0) {
        // radii too small to join the ends are scaled up, as SVG draws them (SVG 2, B.2.5)
        const halfX = (base.x - cursor.x) / 2
        const halfY = (base.y - cursor.y) / 2
        const along = Math.cos(turn) * halfX + Math.sin(turn) * halfY
        const across = -Math.sin(turn) * halfX + Math.cos(turn) * halfY
        const scale = Math.sqrt((along / radiusX) ** 2 + (across / radiusY) ** 2)
        if (scale > 1) {
          radiusX *= scale
          radiusY *= scale
        }
        // a turned ellipse reaches as far as its larger radius in any direction
        if (Math.abs(Math.sin(turn)) > 1e-12) radiusX = radiusY = Math.max(radiusX, radiusY)
      }
      points.push(
        { x: base.x - radiusX, y: base.y - radiusY },
        { x: base.x + radiusX, y: base.y + radiusY },
        { x: cursor.x - radiusX, y: cursor.y - radiusY },
        { x: cursor.x + radiusX, y: cursor.y + radiusY },
      )
      continue
    }

    index += 1
  }

  return points
}

function localPoints(node: SceneNode): Vec2[] {
  switch (node.type) {
    case 'rect':
    case 'image':
      return [
        { x: 0, y: 0 },
        { x: node.width, y: 0 },
        { x: node.width, y: node.height },
        { x: 0, y: node.height },
      ]
    case 'line':
      return [
        { x: 0, y: 0 },
        { x: node.x2, y: node.y2 },
      ]
    case 'polygon':
      return node.points
    case 'path':
    case 'shape':
      return pathHull(node.d)
    case 'text': {
      const width = node.text.length * node.fontSize * 0.6
      const startX =
        node.textAnchor === 'middle' ? -width / 2 : node.textAnchor === 'end' ? -width : 0
      return [
        { x: startX, y: -node.fontSize * 0.8 },
        { x: startX + width, y: -node.fontSize * 0.8 },
        { x: startX + width, y: node.fontSize * 0.2 },
        { x: startX, y: node.fontSize * 0.2 },
      ]
    }
    case 'foreign': {
      const box = node.bbox ?? { x: 0, y: 0, width: 0, height: 0 }
      return [
        { x: box.x, y: box.y },
        { x: box.x + box.width, y: box.y },
        { x: box.x + box.width, y: box.y + box.height },
        { x: box.x, y: box.y + box.height },
      ]
    }
    case 'ellipse':
      return isPartialEllipse(node) ? arcHull(node) : []
    case 'group':
      return []
  }
}

function unionBounds(boxes: BBox[]): BBox {
  return boundsFromPoints(
    boxes.flatMap((box) => [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
    ]),
  )
}

/**
 * How far a shape's paint reaches past its outline: half the stroke width, times its miter
 * limit for a miter join (its kept `stroke-miterlimit`, else SVG's 4) and √2 for square caps;
 * its end markers (each a box four stroke widths across around the end) reach 4√2 widths.
 */
function strokeReach(node: SceneNode): number {
  if (!node.stroke || !(node.stroke.width > 0)) return 0
  const kept = Number.parseFloat(node.attrs?.['stroke-miterlimit'] ?? '')
  const miter = Number.isFinite(kept) && kept >= 1 ? kept : 4
  const factor = Math.max(
    node.stroke.join === 'miter' ? miter : 1,
    node.stroke.cap === 'square' ? Math.SQRT2 : 1,
  )
  const markers = Object.keys(drawnMarkers(node)).length > 0 ? 8 * Math.SQRT2 : 0
  return (node.stroke.width / 2) * Math.max(factor, markers)
}

/** `box` grown by `pad` on every side, as its four corners. */
function paddedCorners(box: BBox, pad: number): Vec2[] {
  const [left, top, right, bottom] = [
    box.x - pad,
    box.y - pad,
    box.x + box.width + pad,
    box.y + box.height + pad,
  ]
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ]
}

/** `painted`: the box holds each shape's stroke too (strokeReach), not its outline alone. */
interface BoxOptions {
  painted?: boolean
}

function bboxWithParent(
  project: Pick<Project, 'nodes'>,
  id: NodeId,
  parentMatrix: Matrix,
  visited: Set<NodeId>,
  options: BoxOptions = {},
): BBox {
  const node = project.nodes[id]
  if (!node || visited.has(id)) return { x: 0, y: 0, width: 0, height: 0 }
  visited.add(id)
  const matrix = multiplyMatrices(parentMatrix, matrixForTransform(node.transform))

  if (node.type === 'group') {
    const childBoxes = node.children
      .filter((childId) => project.nodes[childId])
      .map((childId) => bboxWithParent(project, childId, matrix, new Set(visited), options))
    if (childBoxes.length > 0) return unionBounds(childBoxes)
    const anchor = applyMatrix(matrix, {
      x: node.transform.anchorX,
      y: node.transform.anchorY,
    })
    return { x: anchor.x, y: anchor.y, width: 0, height: 0 }
  }

  const pad = options.painted ? strokeReach(node) : 0
  if (pad > 0)
    return boundsFromPoints(
      paddedCorners(getNodeLocalBBox(node)!, pad).map((point) => applyMatrix(matrix, point)),
    )

  if (node.type === 'ellipse' && !isPartialEllipse(node)) {
    const center = applyMatrix(matrix, { x: 0, y: 0 })
    const extentX = Math.hypot(matrix.a * node.rx, matrix.c * node.ry)
    const extentY = Math.hypot(matrix.b * node.rx, matrix.d * node.ry)
    return {
      x: center.x - extentX,
      y: center.y - extentY,
      width: extentX * 2,
      height: extentY * 2,
    }
  }

  // an arc's extremes depend on how its matrix turns it
  const points = isPartialEllipse(node) ? arcHull(node, matrix) : localPoints(node)
  return boundsFromPoints(points.map((point) => applyMatrix(matrix, point)))
}

/** A shape's box in its own coordinates (a gradient's user space); null for a group. */
export function getNodeLocalBBox(node: SceneNode): BBox | null {
  if (node.type === 'group') return null
  if (node.type === 'ellipse' && !isPartialEllipse(node))
    return { x: -node.rx, y: -node.ry, width: node.rx * 2, height: node.ry * 2 }
  return boundsFromPoints(localPoints(node))
}

/** A layer's box in its own coordinates; a group's spans its contents. */
export function getNodeOwnBBox(project: Project, id: NodeId, options: BoxOptions = {}): BBox {
  const node = project.nodes[id]
  if (!node) return { x: 0, y: 0, width: 0, height: 0 }
  if (node.type === 'foreign') return node.bbox ?? { x: 0, y: 0, width: 0, height: 0 }
  if (node.type !== 'group') {
    const box = getNodeLocalBBox(node)!
    const pad = options.painted ? strokeReach(node) : 0
    return pad > 0 ? boundsFromPoints(paddedCorners(box, pad)) : box
  }
  const boxes = node.children
    .filter((childId) => project.nodes[childId])
    .map((childId) => bboxWithParent(project, childId, IDENTITY, new Set([id]), options))
  return unionBounds(boxes)
}

/** `parents`: the document's `parentIndex`, when many boxes are looked up */
export function getNodeWorldBBox(
  project: Pick<Project, 'nodes'>,
  id: NodeId,
  parents?: ReadonlyMap<NodeId, NodeId>,
): BBox {
  const node = project.nodes[id]
  if (!node) return { x: 0, y: 0, width: 0, height: 0 }
  return bboxWithParent(project, id, getNodeParentWorldMatrix(project, id, parents), new Set())
}

export function unionBBoxes(boxes: BBox[]): BBox | null {
  if (boxes.length === 0) return null
  return unionBounds(boxes)
}

/** The box spanned by two corners, whichever way it was dragged. */
export function normalizedBox(start: Vec2, end: Vec2): BBox {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  }
}
