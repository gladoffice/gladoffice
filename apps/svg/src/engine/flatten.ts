// SPDX-License-Identifier: Apache-2.0
// Outlines flattened into points: the boolean ops (agent/boolean.ts) and the motion library's
// drawn feet (library/motion.ts) read shapes this way.
import { applyMatrix } from '../model/geometry'
import type { Matrix } from '../model/geometry'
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
