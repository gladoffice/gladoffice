// SPDX-License-Identifier: Apache-2.0
/**
 * CSG for recipes on three-bvh-csg (MIT) and three-mesh-bvh (MIT). Imported only by
 * `buildRecipe` for a recipe with a `csg` part (docs/spec/scene3d.md).
 */
import { BufferAttribute, BufferGeometry } from 'three'
import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from 'three-bvh-csg'
import type { CsgOperation } from './types'

const OPERATIONS = { union: ADDITION, subtract: SUBTRACTION, intersect: INTERSECTION }
const ATTRIBUTES = ['position', 'normal', 'uv'] as const

/** The first geometry with every later one joined to it, cut from it or intersected with it. */
export function applyCsg(op: CsgOperation, geometries: BufferGeometry[]): BufferGeometry {
  const evaluator = new Evaluator()
  evaluator.attributes = [...ATTRIBUTES]
  evaluator.useGroups = false
  // the constrained Delaunay splitter leaves fewer cracks than the default (missing from 0.0.18's types)
  ;(evaluator as Evaluator & { useCDTClipping: boolean }).useCDTClipping = true
  const brush = (g: BufferGeometry) => {
    const b = new Brush(g)
    b.updateMatrixWorld()
    return b
  }
  let result = brush(geometries[0]!)
  for (const g of geometries.slice(1)) result = evaluator.evaluate(result, brush(g), OPERATIONS[op])
  const flat = result.geometry.index ? result.geometry.toNonIndexed() : result.geometry
  const arrays = ATTRIBUTES.map((name) =>
    Array.from(flat.getAttribute(name).array as ArrayLike<number>),
  )
  for (const g of geometries) g.dispose()
  result.geometry.dispose()
  flat.dispose()
  const [position, normal, uv] = closeTJunctions(arrays[0]!, arrays[1]!, arrays[2]!)
  // a fresh geometry without the BVH and half-edge data the brushes keep
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  out.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  out.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  return out
}

/**
 * CSG splits the faces it cuts but not the neighbours that share their edges, which
 * leaves T-junctions: a vertex in the middle of another triangle's edge, so the mesh is
 * not closed. For every open edge a→b this follows the chain of open edges running back
 * from b to a along the same line and splits the edge at the chain's vertices. Works on
 * non-indexed arrays (three corners per triangle).
 */
export function closeTJunctions(
  position: number[],
  normal: number[],
  uv: number[],
): [number[], number[], number[]] {
  let size = 1
  for (const v of position) size = Math.max(size, Math.abs(v))
  const eps = size * 1e-5
  // weld corners into vertex ids by position
  const ids = new Map<string, number>()
  const points: number[] = []
  const vertexOf = (k: number): number => {
    const x = position[k * 3]!
    const y = position[k * 3 + 1]!
    const z = position[k * 3 + 2]!
    const key = `${Math.round(x / eps)},${Math.round(y / eps)},${Math.round(z / eps)}`
    let id = ids.get(key)
    if (id === undefined) {
      id = points.length / 3
      ids.set(key, id)
      points.push(x, y, z)
    }
    return id
  }
  type Tri = { v: number[]; n: number[][]; t: number[][] }
  const tris: Tri[] = []
  for (let k = 0; k < position.length / 3; k += 3) {
    const v = [vertexOf(k), vertexOf(k + 1), vertexOf(k + 2)]
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue // degenerate
    tris.push({
      v,
      n: [0, 1, 2].map((j) => normal.slice((k + j) * 3, (k + j) * 3 + 3)),
      t: [0, 1, 2].map((j) => uv.slice((k + j) * 2, (k + j) * 2 + 2)),
    })
  }
  const nv = points.length / 3
  const edge = (a: number, b: number) => a * nv + b
  const count = new Map<number, number>()
  for (const t of tris)
    for (let e = 0; e < 3; e++) {
      const k = edge(t.v[e]!, t.v[(e + 1) % 3]!)
      count.set(k, (count.get(k) ?? 0) + 1)
    }
  const isOpen = (a: number, b: number) =>
    (count.get(edge(b, a)) ?? 0) < (count.get(edge(a, b)) ?? 0)
  // open edges by their start vertex
  const out = new Map<number, number[]>()
  for (const t of tris)
    for (let e = 0; e < 3; e++) {
      const a = t.v[e]!
      const b = t.v[(e + 1) % 3]!
      if (isOpen(a, b)) out.set(a, [...(out.get(a) ?? []), b])
    }
  /** Parameter of vertex p along a→b, or NaN when p is off the segment's line. */
  const along = (a: number, b: number, p: number): number => {
    const d = [0, 1, 2].map((i) => points[b * 3 + i]! - points[a * 3 + i]!)
    const len2 = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2
    const q = [0, 1, 2].map((i) => points[p * 3 + i]! - points[a * 3 + i]!)
    const s = (q[0]! * d[0]! + q[1]! * d[1]! + q[2]! * d[2]!) / len2
    const dist2 = (q[0]! - d[0]! * s) ** 2 + (q[1]! - d[1]! * s) ** 2 + (q[2]! - d[2]! * s) ** 2
    return dist2 <= 4 * eps * eps ? s : NaN
  }
  /** The vertices strictly between a and b on a chain of open edges b→…→a, from a to b. */
  const chain = (a: number, b: number): { id: number; s: number }[] => {
    const found: { id: number; s: number }[] = []
    let at = b
    let s = 1
    for (let guard = 0; guard < 10_000; guard++) {
      let next: { id: number; s: number } | undefined
      for (const c of out.get(at) ?? []) {
        if (c === a) return found.reverse()
        const sc = along(a, b, c)
        if (sc > 0 && sc < s && (!next || sc > next.s)) next = { id: c, s: sc }
      }
      if (!next) return []
      found.push(next)
      at = next.id
      s = next.s
    }
    return []
  }
  const lerp = (x: number[], y: number[], s: number) => x.map((v, i) => v + (y[i]! - v) * s)
  const result: Tri[] = []
  const queue = tris.slice()
  for (let guard = 0; queue.length > 0 && guard < 1_000_000; guard++) {
    const t = queue.pop()!
    let split = false
    for (let e = 0; e < 3 && !split; e++) {
      const [i, j, k] = [e, (e + 1) % 3, (e + 2) % 3]
      const a = t.v[i]!
      const b = t.v[j]!
      if (!isOpen(a, b)) continue
      const cuts = chain(a, b)
      if (cuts.length === 0) continue
      const ids = [a, ...cuts.map((c) => c.id), b]
      const ss = [0, ...cuts.map((c) => c.s), 1]
      for (let m = 0; m + 1 < ids.length; m++)
        queue.push({
          v: [ids[m]!, ids[m + 1]!, t.v[k]!],
          n: [lerp(t.n[i]!, t.n[j]!, ss[m]!), lerp(t.n[i]!, t.n[j]!, ss[m + 1]!), t.n[k]!],
          t: [lerp(t.t[i]!, t.t[j]!, ss[m]!), lerp(t.t[i]!, t.t[j]!, ss[m + 1]!), t.t[k]!],
        })
      split = true
    }
    if (!split) result.push(t)
  }
  const p: number[] = []
  const n: number[] = []
  const u: number[] = []
  for (const t of result)
    for (let c = 0; c < 3; c++) {
      p.push(points[t.v[c]! * 3]!, points[t.v[c]! * 3 + 1]!, points[t.v[c]! * 3 + 2]!)
      n.push(...t.n[c]!)
      u.push(...t.t[c]!)
    }
  return [p, n, u]
}
