// SPDX-License-Identifier: Apache-2.0
/**
 * Regions for boolean ops (docs/spec/svg-editor.md, Boolean operations): path data
 * flattened into polygons and combined by `polygon-clipping` (MIT, loaded on first use
 * only), and back. DOM-free: the boolean op (`agent/boolean.ts`) and the Lottie import's
 * merge paths share it. The motion library's drawn feet (library/motion.ts) read shapes
 * through the same flattener; it lives here, not in a module of its own, so the Bones panel's
 * chunk and the boolean ops share the `region` chunk and the flattener is no chunk of its own
 * (svg-asset-library.md, 10).
 */
import { applyMatrix, type Matrix } from '../model/geometry'
import type { Vec2 } from '../model/types'
import { pathDataToCubicPaths } from './path'

/** How far a flattened outline may stray from the curve, in artboard px. */
export const FLATTEN_TOLERANCE = 0.1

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

type Pair = [number, number]
type Ring = Pair[]
type Polygon = Ring[]
export type MultiPolygon = Polygon[]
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

/** Path data in the space `matrix` maps from, as one region (its fill rule applied); null when unreadable. */
export function pathRegion(
  d: string,
  matrix: Matrix,
  fillRule: string | undefined,
  clip: Clipper,
): MultiPolygon | null {
  const rings = flattenPathData(d, matrix)
  if (!rings) return null
  if (rings.length === 0) return []
  if (fillRule === 'evenodd') {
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
export function regionPathData(region: MultiPolygon, toLocal: Matrix): string {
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
