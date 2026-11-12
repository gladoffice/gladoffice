// SPDX-License-Identifier: Apache-2.0
/** Shapes and checks shared by the mesh tests. */
import { expect } from 'vitest'
import { BoxGeometry, CylinderGeometry, PlaneGeometry, SphereGeometry } from 'three'
import {
  describeMesh,
  fromGeometry,
  triangleCount,
  validate,
  faceArea,
  faceNormal,
  pos,
  type EditMesh,
} from '../src/mesh/index'

export const cube = (): EditMesh => fromGeometry(new BoxGeometry(1, 1, 1))
export const grid = (nx: number, ny: number): EditMesh =>
  fromGeometry(new PlaneGeometry(nx, ny, nx, ny))
export const cylinder = (n: number, rows = 1): EditMesh =>
  fromGeometry(new CylinderGeometry(0.5, 0.5, 1, n, rows))
export const sphere = (w: number, h: number): EditMesh =>
  fromGeometry(new SphereGeometry(0.5, w, h))

/** a closed L-shaped prism: a concave hexagon outline extruded 1 m up, without UVs */
export function lShape(): EditMesh {
  const outline = [
    [0, 0],
    [2, 0],
    [2, 1],
    [1, 1],
    [1, 2],
    [0, 2],
  ]
  const positions: number[] = []
  for (const y of [0, 1]) for (const [x, z] of outline) positions.push(x, y, z)
  const n = outline.length
  const faces = [
    // the bottom faces down and the top (the outline reversed) faces up
    { v: Array.from({ length: n }, (_, i) => i), uv: null, m: 0 },
    { v: Array.from({ length: n }, (_, i) => n + n - 1 - i), uv: null, m: 0 },
  ]
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    faces.push({ v: [i, n + i, n + j, j], uv: null, m: 0 })
  }
  return { positions, faces, hasUv: false, smooth: false, groups: false }
}

/** the mesh is valid, and closed meshes satisfy Euler's formula for their genus 0 */
export function expectValid(mesh: EditMesh, closed?: boolean): void {
  expect(validate(mesh)).toEqual([])
  const d = describeMesh(mesh)
  if (closed !== undefined) expect(d.closed).toBe(closed)
  if (closed) expect(d.euler).toBe(2)
  for (const f of mesh.faces) expect(faceArea(mesh, f)).toBeGreaterThan(1e-9)
  expect(triangleCount(mesh)).toBe(d.triangles)
}

/** signed volume of a closed mesh (positive when its normals point outward) */
export function volume(mesh: EditMesh): number {
  let v = 0
  const p = mesh.positions
  for (const f of mesh.faces)
    for (let i = 1; i + 1 < f.v.length; i++) {
      const a = 3 * f.v[0]
      const b = 3 * f.v[i]
      const c = 3 * f.v[i + 1]
      v +=
        (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
          p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
          p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) /
        6
    }
  return v
}

/** the number of faces with each corner count */
export const sides = (mesh: EditMesh): Record<number, number> => describeMesh(mesh).sides

/** the first face whose normal points along `n` */
export function faceAlong(mesh: EditMesh, n: [number, number, number]): number {
  const i = mesh.faces.findIndex((f) => {
    const m = faceNormal(mesh, f)
    return m[0] * n[0] + m[1] * n[1] + m[2] * n[2] > 0.999
  })
  if (i < 0) throw new Error(`no face along ${n}`)
  return i
}

/** the vertex at a position */
export function vertexAt(mesh: EditMesh, x: number, y: number, z: number): number {
  for (let i = 0; i < mesh.positions.length / 3; i++) {
    const p = pos(mesh, i)
    if (Math.abs(p[0] - x) < 1e-6 && Math.abs(p[1] - y) < 1e-6 && Math.abs(p[2] - z) < 1e-6)
      return i
  }
  throw new Error(`no vertex at ${x}, ${y}, ${z}`)
}
