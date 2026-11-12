// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  ConeGeometry,
  TorusGeometry,
} from 'three'
import {
  describeMesh,
  fromGeometry,
  toGeometry,
  triangulate,
  type EditMesh,
} from '../src/mesh/index'
import { cube, cylinder, expectValid, grid, lShape, sides, sphere } from './mesh-helpers'

describe('converting geometry to an edit mesh and back', () => {
  test('a box comes back as six quads over eight vertices, closed', () => {
    const m = cube()
    expect(sides(m)).toEqual({ 4: 6 })
    expect(describeMesh(m).vertices).toBe(8)
    expectValid(m, true)
    expect(m.hasUv).toBe(true)
  })

  test('a plane grid comes back as its quads', () => {
    const m = grid(3, 2)
    expect(sides(m)).toEqual({ 4: 6 })
    expect(describeMesh(m).vertices).toBe(12)
    expectValid(m, false)
  })

  test('a cylinder comes back as side quads and two polygon caps', () => {
    const m = cylinder(12)
    expect(sides(m)).toEqual({ 4: 12, 12: 2 })
    expect(describeMesh(m).vertices).toBe(24)
    expectValid(m, true)
  })

  test('a cylinder with rows keeps a quad per cell', () => {
    const m = cylinder(8, 3)
    expect(sides(m)).toEqual({ 4: 24, 8: 2 })
    expectValid(m, true)
  })

  test('a sphere comes back as quads with triangle fans at the poles', () => {
    const m = sphere(16, 8)
    expect(sides(m)).toEqual({ 3: 32, 4: 16 * 6 })
    expect(describeMesh(m).vertices).toBe(16 * 7 + 2)
    expectValid(m, true)
  })

  test('a disc becomes one polygon and a cone keeps its tip triangles', () => {
    expect(sides(fromGeometry(new CircleGeometry(1, 10)))).toEqual({ 10: 1 })
    const cone = fromGeometry(new ConeGeometry(0.5, 1, 10))
    expect(sides(cone)).toEqual({ 3: 10, 10: 1 })
    expectValid(cone, true)
  })

  test('a torus comes back as quads, closed with genus one', () => {
    const m = fromGeometry(new TorusGeometry(1, 0.3, 8, 12))
    expect(sides(m)).toEqual({ 4: 96 })
    const d = describeMesh(m)
    expect(d.closed).toBe(true)
    expect(d.euler).toBe(0)
  })

  test('an edit mesh written out reads back with the same numbers', () => {
    for (const m of [cube(), grid(4, 3), cylinder(10), sphere(12, 6), lShape()]) {
      const back = fromGeometry(toGeometry(m))
      expect(back).toEqual(m)
    }
  })

  test('a written mesh read without its record welds back to the same quads', () => {
    const strip = (m: EditMesh) => {
      const g = toGeometry(m)
      const plain = new BufferGeometry()
      plain.setAttribute('position', g.getAttribute('position'))
      plain.setAttribute('uv', g.getAttribute('uv'))
      plain.setIndex(g.getIndex())
      for (const x of g.groups) plain.addGroup(x.start, x.count, x.materialIndex)
      return fromGeometry(plain)
    }
    for (const m of [cube(), grid(4, 3)]) expect(describeMesh(strip(m))).toEqual(describeMesh(m))
    // a cap written without a centre comes back as smaller pieces of the same closed surface
    const c = strip(cylinder(10))
    expect(describeMesh(c).vertices).toBe(20)
    expectValid(c, true)
  })

  test('the record stays out of an export', () => {
    const g = toGeometry(cube())
    expect(Object.keys(g.userData)).toEqual([])
    expect(JSON.stringify(g.userData)).toBe('{}')
  })

  test('a non-indexed triangle soup is welded', () => {
    const m = fromGeometry(new BoxGeometry(1, 2, 3).toNonIndexed())
    expect(sides(m)).toEqual({ 4: 6 })
    expectValid(m, true)
  })

  test('faces with flipped winding are made consistent', () => {
    const g = new BoxGeometry(1, 1, 1)
    const index = g.getIndex()!
    // flip the first triangle pair of the box
    for (const t of [0, 1]) {
      const b = index.getX(3 * t + 1)
      index.setX(3 * t + 1, index.getX(3 * t + 2))
      index.setX(3 * t + 2, b)
    }
    const m = fromGeometry(g)
    expectValid(m, true)
  })

  test('a non-manifold edge is split so the mesh stays valid', () => {
    // three triangles on one edge
    const p = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1]
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3))
    g.setIndex([0, 1, 2, 1, 0, 3, 0, 1, 4])
    const m = fromGeometry(g)
    expectValid(m)
    expect(m.faces.length).toBe(3)
  })

  test('material groups become face materials and come back as groups', () => {
    const m = cube()
    expect(m.faces.map((f) => f.m)).toEqual([0, 1, 2, 3, 4, 5])
    const g = toGeometry(m)
    expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1, 2, 3, 4, 5])
    expect(g.groups.map((x) => x.count)).toEqual([6, 6, 6, 6, 6, 6])
  })

  test('normals are flat by default and smooth on request', () => {
    const flat = toGeometry(cube())
    const n = flat.getAttribute('normal')
    for (let i = 0; i < n.count; i++)
      expect(Math.abs(n.getX(i)) + Math.abs(n.getY(i)) + Math.abs(n.getZ(i))).toBeCloseTo(1)
    const smooth = toGeometry(cube(), { smooth: true }).getAttribute('normal')
    for (let i = 0; i < smooth.count; i++)
      expect(Math.abs(smooth.getX(i))).toBeCloseTo(1 / Math.sqrt(3))
  })

  test('UVs travel per corner', () => {
    const m = cube()
    const g = toGeometry(m)
    const uv = g.getAttribute('uv')
    expect(uv.count).toBe(24)
    const back = fromGeometry(g)
    expect(back.faces[0].uv).toEqual(m.faces[0].uv)
  })
})

describe('triangulating polygons', () => {
  const polygon = (pts: number[][]): EditMesh => ({
    positions: pts.flatMap(([x, y]) => [x, y, 0]),
    faces: [{ v: pts.map((_, i) => i), uv: null, m: 0 }],
    hasUv: false,
    smooth: false,
    groups: false,
  })
  const area = (m: EditMesh, tris: number[]) => {
    let a = 0
    for (let i = 0; i < tris.length; i += 3) {
      const [p, q, r] = [tris[i], tris[i + 1], tris[i + 2]].map((k) =>
        m.positions.slice(3 * k, 3 * k + 2),
      )
      a += ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2
    }
    return a
  }

  test('a concave L is cut into four triangles that cover it exactly', () => {
    const m = polygon([
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
    ])
    const tris = triangulate(m, m.faces[0].v)
    expect(tris.length).toBe(12)
    expect(area(m, tris)).toBeCloseTo(3)
    // every triangle is counter-clockwise (no flipped piece)
    for (let i = 0; i < tris.length; i += 3)
      expect(area(m, tris.slice(i, i + 3))).toBeGreaterThan(0)
  })

  test('a concave quad uses its inner diagonal', () => {
    const m = polygon([
      [0, 0],
      [2, 0],
      [0.5, 0.5],
      [0, 2],
    ])
    const tris = triangulate(m, m.faces[0].v)
    for (let i = 0; i < tris.length; i += 3)
      expect(area(m, tris.slice(i, i + 3))).toBeGreaterThan(0)
  })

  test('a comb with collinear points is covered', () => {
    const pts = [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [3, 1],
      [2.5, 1],
      [2.5, 0.3],
      [2, 0.3],
      [2, 1],
      [1, 1],
      [1, 0.3],
      [0.5, 0.3],
      [0.5, 1],
      [0, 1],
    ]
    const m = polygon(pts)
    const tris = triangulate(m, m.faces[0].v)
    expect(tris.length).toBe(3 * (pts.length - 2))
    let expected = 0
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i]
      const [x1, y1] = pts[(i + 1) % pts.length]
      expected += (x0 * y1 - x1 * y0) / 2
    }
    expect(area(m, tris)).toBeCloseTo(expected)
    for (let i = 0; i < tris.length; i += 3)
      expect(area(m, tris.slice(i, i + 3))).toBeGreaterThanOrEqual(-1e-12)
  })

  test('the L-shaped prism writes out with its concave caps intact', () => {
    const g = toGeometry(lShape())
    expect(g.getIndex()!.count).toBe(3 * (4 + 4 + 12))
  })
})
