// SPDX-License-Identifier: Apache-2.0
/** Geometry measurements for the recipe tests. */
import { Box3, Mesh, Vector3, type BufferGeometry, type Object3D } from 'three'

export function meshes(root: Object3D): Mesh[] {
  const out: Mesh[] = []
  root.traverse((o) => {
    if (o instanceof Mesh) out.push(o)
  })
  return out
}

function triangleCorners(g: BufferGeometry): Vector3[] {
  const pos = g.getAttribute('position')
  const idx = g.index
  const n = idx ? idx.count : pos.count
  const out: Vector3[] = []
  for (let i = 0; i < n; i++)
    out.push(new Vector3().fromBufferAttribute(pos, idx ? idx.getX(i) : i))
  return out
}

/** The signed volume enclosed by a geometry's triangles (positive when they face out). */
export function volume(g: BufferGeometry): number {
  const c = triangleCorners(g)
  let v = 0
  for (let i = 0; i < c.length; i += 3)
    v += c[i]!.dot(new Vector3().crossVectors(c[i + 1]!, c[i + 2]!)) / 6
  return v
}

/**
 * Whether every edge is shared by exactly two triangles running it in opposite
 * directions (vertices matched by position, so seams and split normals do not count).
 */
export function isClosed(g: BufferGeometry): boolean {
  const c = triangleCorners(g)
  const key = (p: Vector3) =>
    `${Math.round(p.x * 1e5)},${Math.round(p.y * 1e5)},${Math.round(p.z * 1e5)}`
  const edges = new Map<string, number>()
  for (let i = 0; i < c.length; i += 3) {
    const k = [key(c[i]!), key(c[i + 1]!), key(c[i + 2]!)]
    if (k[0] === k[1] || k[1] === k[2] || k[0] === k[2]) continue // degenerate
    for (let e = 0; e < 3; e++) {
      const a = k[e]!
      const b = k[(e + 1) % 3]!
      edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1)
    }
  }
  for (const [e, n] of edges) {
    const [a, b] = e.split('|')
    if (edges.get(`${b}|${a}`) !== n) return false
  }
  return true
}

export function bounds(root: Object3D): Box3 {
  root.updateMatrixWorld(true)
  return new Box3().setFromObject(root)
}

export function triangleCount(root: Object3D): number {
  return meshes(root).reduce((t, m) => {
    const g = m.geometry
    return t + (g.index ? g.index.count : g.getAttribute('position').count) / 3
  }, 0)
}
