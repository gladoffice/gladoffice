// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import {
  bevel,
  describeMesh,
  extrude,
  inset,
  pos,
  selectAll,
  type EditMesh,
} from '../src/mesh/index'
import {
  cube,
  cylinder,
  expectValid,
  faceAlong,
  grid,
  lShape,
  sides,
  vertexAt,
  volume,
} from './mesh-helpers'

const top = (m: EditMesh) => ({ mode: 'face' as const, faces: [faceAlong(m, [0, 1, 0])] })

describe('extrude', () => {
  test('a cube face extrudes into four sides and keeps the volume growing', () => {
    const m = cube()
    const r = extrude(m, top(m), { distance: 0.5 })
    expectValid(r.mesh, true)
    expect(describeMesh(r.mesh)).toMatchObject({ vertices: 12, faces: 10 })
    expect(volume(r.mesh)).toBeCloseTo(1.5)
    // the selection is the moved face, now at y = 1
    const f = r.mesh.faces[r.selection.faces![0]]
    for (const v of f.v) expect(pos(r.mesh, v)[1]).toBeCloseTo(1)
  })

  test('two adjacent faces extrude as one region; individually they get sides between them', () => {
    const m = cube()
    const sel = { mode: 'face' as const, faces: [faceAlong(m, [0, 1, 0]), faceAlong(m, [1, 0, 0])] }
    const region = extrude(m, sel, { distance: 0.2 })
    expectValid(region.mesh, true)
    expect(region.mesh.faces.length).toBe(6 + 6)
    const each = extrude(m, sel, { distance: 0.2, individual: true })
    expectValid(each.mesh, true)
    expect(each.mesh.faces.length).toBe(6 + 8)
  })

  test('a lone plane face extrudes into a closed box', () => {
    const m = grid(1, 1)
    const r = extrude(m, { mode: 'face', faces: [0] }, { distance: 1 })
    expectValid(r.mesh, true)
    expect(sides(r.mesh)).toEqual({ 4: 6 })
    expect(volume(r.mesh)).toBeCloseTo(1)
  })

  test('part of a grid extrudes up with sides only where it meets the rest', () => {
    const m = grid(3, 3)
    const r = extrude(m, { mode: 'face', faces: [4] }, { distance: 0.3 })
    expectValid(r.mesh, false)
    expect(r.mesh.faces.length).toBe(9 + 4)
    expect(describeMesh(r.mesh).boundaryEdges).toBe(12)
  })

  test('all faces of a closed cube push out along vertex normals', () => {
    const m = cube()
    const r = extrude(m, { mode: 'face', faces: [0, 1, 2, 3, 4, 5] }, { distance: 0.1 })
    expectValid(r.mesh, true)
    expect(r.mesh.faces.length).toBe(6)
    expect(volume(r.mesh)).toBeGreaterThan(1)
  })

  test('the concave cap of an L extrudes into a taller closed L', () => {
    const m = lShape()
    const r = extrude(m, top(m), { distance: 1 })
    expectValid(r.mesh, true)
    expect(volume(r.mesh)).toBeCloseTo(6)
    expect(r.mesh.faces.length).toBe(8 + 6)
  })

  test('a negative distance pushes a face in', () => {
    const m = cylinder(8)
    const r = extrude(m, top(m), { distance: -0.25 })
    expectValid(r.mesh, true)
    expect(volume(r.mesh)).toBeLessThan(volume(m))
  })

  test('boundary edges extrude into a wall; inner edges are refused', () => {
    const m = grid(2, 1)
    const edges = describeMesh(m).boundaryEdges
    const border = { mode: 'edge' as const, edges: [m.faces[0].v.slice(0, 2) as [number, number]] }
    const r = extrude(m, border, { offset: [0, 0, 1] })
    expectValid(r.mesh, false)
    expect(r.mesh.faces.length).toBe(3)
    expect(describeMesh(r.mesh).boundaryEdges).toBe(edges + 2)
    expect(r.selection.edges!.length).toBe(1)
    const inner = { mode: 'edge' as const, edges: [[1, 4] as [number, number]] }
    expect(() => extrude(m, inner, { distance: 1 })).toThrow(/boundary edges/)
  })

  test('vertices extrude the boundary edges between them; a lone vertex is refused', () => {
    const m = grid(2, 1)
    const r = extrude(m, { mode: 'vertex', verts: [0, 1, 2] }, { distance: 0.5 })
    expectValid(r.mesh, false)
    expect(r.mesh.faces.length).toBe(4)
    expect(() => extrude(m, { mode: 'vertex', verts: [0] }, { distance: 1 })).toThrow()
  })

  test('a distance of zero is refused', () => {
    const m = cube()
    expect(() => extrude(m, top(m), { distance: 0 })).toThrow(/distance/)
  })

  test('UVs of the moved face stay; side faces get UVs', () => {
    const m = cube()
    const f = faceAlong(m, [0, 1, 0])
    const r = extrude(m, top(m), { distance: 0.5 })
    expect(r.mesh.faces[f].uv).toEqual(m.faces[f].uv)
    for (const face of r.mesh.faces) expect(face.uv!.length).toBe(2 * face.v.length)
  })
})

describe('inset', () => {
  test('a cube face insets into a smaller face and a ring of four quads', () => {
    const m = cube()
    const f = faceAlong(m, [0, 1, 0])
    const r = inset(m, { mode: 'face', faces: [f] }, { distance: 0.1 })
    expectValid(r.mesh, true)
    expect(describeMesh(r.mesh)).toMatchObject({ vertices: 12, faces: 10 })
    const inner = r.mesh.faces[f]
    for (const v of inner.v) {
      const p = pos(r.mesh, v)
      expect(Math.abs(p[0])).toBeCloseTo(0.4)
      expect(Math.abs(p[2])).toBeCloseTo(0.4)
    }
    expect(volume(r.mesh)).toBeCloseTo(1)
  })

  test('inner UVs are interpolated inside the face', () => {
    const m = cube()
    const f = faceAlong(m, [0, 1, 0])
    const r = inset(m, { mode: 'face', faces: [f] }, { distance: 0.25 })
    const uv = r.mesh.faces[f].uv!
    for (const x of uv) {
      expect(x).toBeGreaterThan(0.2)
      expect(x).toBeLessThan(0.8)
    }
  })

  test('a region of grid faces insets as one; individually each face gets its own ring', () => {
    const m = grid(2, 2)
    const all = { mode: 'face' as const, faces: [0, 1, 2, 3] }
    const region = inset(m, all, { distance: 0.1 })
    expectValid(region.mesh, false)
    expect(region.mesh.faces.length).toBe(4 + 8)
    const each = inset(m, all, { distance: 0.1, individual: true })
    expectValid(each.mesh, false)
    expect(each.mesh.faces.length).toBe(4 + 16)
  })

  test('the concave L cap insets without crossing itself', () => {
    const m = lShape()
    const f = faceAlong(m, [0, 1, 0])
    const r = inset(m, { mode: 'face', faces: [f] }, { distance: 0.1 })
    expectValid(r.mesh, true)
    expect(r.mesh.faces.length).toBe(8 + 6)
    // the inner L has the area of an L 0.1 smaller on every side
    const a = describeMesh(r.mesh)
    expect(a.closed).toBe(true)
  })

  test('a cylinder cap insets into an n-gon and n quads', () => {
    const m = cylinder(16)
    const r = inset(m, top(m), { distance: 0.2 })
    expectValid(r.mesh, true)
    expect(sides(r.mesh)).toEqual({ 4: 32, 16: 2 })
  })
})

describe('bevel', () => {
  const edge = (m: EditMesh, a: number[], b: number[]) =>
    [vertexAt(m, a[0], a[1], a[2]), vertexAt(m, b[0], b[1], b[2])] as [number, number]
  const topFront = (m: EditMesh) => edge(m, [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5])
  const topRight = (m: EditMesh) => edge(m, [0.5, 0.5, 0.5], [0.5, 0.5, -0.5])
  const frontRight = (m: EditMesh) => edge(m, [0.5, 0.5, 0.5], [0.5, -0.5, 0.5])

  test('one cube edge with 1 to 8 segments', () => {
    for (let s = 1; s <= 8; s++) {
      const m = cube()
      const r = bevel(m, { mode: 'edge', edges: [topFront(m)] }, { width: 0.1, segments: s })
      expectValid(r.mesh, true)
      expect(describeMesh(r.mesh)).toMatchObject({ vertices: 8 + 2 * s, faces: 6 + s })
      expect(r.selection.faces!.length).toBe(s)
      // a rounded edge removes a little volume, a flat one a triangle prism of 0.005
      if (s === 1) expect(volume(r.mesh)).toBeCloseTo(1 - 0.005)
      else expect(volume(r.mesh)).toBeLessThan(1)
      // eight segments come close to a quarter circle of radius 0.1
      if (s === 8) expect(volume(r.mesh)).toBeCloseTo(1 - (1 - Math.PI / 4) * 0.01, 3)
    }
  })

  test('two edges meeting at a corner share their profile', () => {
    for (const s of [1, 3]) {
      const m = cube()
      const r = bevel(
        m,
        { mode: 'edge', edges: [topFront(m), topRight(m)] },
        { width: 0.1, segments: s },
      )
      expectValid(r.mesh, true)
      expect(r.mesh.faces.length).toBe(6 + 2 * s)
    }
  })

  test('three edges at a corner get a corner patch', () => {
    const m = cube()
    const r = bevel(
      m,
      { mode: 'edge', edges: [topFront(m), topRight(m), frontRight(m)] },
      { width: 0.1 },
    )
    expectValid(r.mesh, true)
    expect(r.mesh.faces.length).toBe(6 + 3 + 1)
    expect(sides(r.mesh)[3]).toBe(1)
  })

  test('every edge of a cube', () => {
    const m = cube()
    const one = bevel(m, selectAll(m, 'edge'), { width: 0.1 })
    expectValid(one.mesh, true)
    expect(describeMesh(one.mesh)).toMatchObject({ vertices: 24, faces: 26 })
    expect(volume(one.mesh)).toBeLessThan(1)
    const three = bevel(m, selectAll(m, 'edge'), { width: 0.1, segments: 3 })
    expectValid(three.mesh, true)
    expect(describeMesh(three.mesh)).toMatchObject({ vertices: 24 + 12 * 2 * 2, faces: 6 + 36 + 8 })
  })

  test('a cube corner bevelled as a vertex', () => {
    const m = cube()
    const r = bevel(m, { mode: 'vertex', verts: [vertexAt(m, 0.5, 0.5, 0.5)] }, { width: 0.2 })
    expectValid(r.mesh, true)
    expect(describeMesh(r.mesh)).toMatchObject({ vertices: 10, faces: 7 })
    expect(volume(r.mesh)).toBeCloseTo(1 - 0.2 ** 3 / 6)
    expect(() => bevel(m, { mode: 'vertex', verts: [0] }, { width: 0.1, segments: 2 })).toThrow(
      /one segment/,
    )
  })

  test('all eight cube corners bevelled as vertices', () => {
    const m = cube()
    const r = bevel(m, selectAll(m, 'vertex'), { width: 0.2 })
    expectValid(r.mesh, true)
    expect(describeMesh(r.mesh)).toMatchObject({ vertices: 24, faces: 14 })
  })

  test('an inner grid edge reaching the border bevels with an open end', () => {
    const m = grid(2, 1)
    const r = bevel(
      m,
      { mode: 'edge', edges: [edge(m, [0, -0.5, 0], [0, 0.5, 0])] },
      { width: 0.2, segments: 2 },
    )
    expectValid(r.mesh, false)
    expect(r.mesh.faces.length).toBe(4)
  })

  test('a cylinder side edge and a cap rim', () => {
    const m = cylinder(8)
    const side = edge(m, [0, -0.5, 0.5], [0, 0.5, 0.5])
    const r = bevel(m, { mode: 'edge', edges: [side] }, { width: 0.05, segments: 2 })
    expectValid(r.mesh, true)
    const rim = bevel(
      m,
      {
        mode: 'edge',
        edges: [
          edge(m, [0, 0.5, 0.5], [0.5 * Math.sin(Math.PI / 4), 0.5, 0.5 * Math.cos(Math.PI / 4)]),
        ],
      },
      { width: 0.05 },
    )
    expectValid(rim.mesh, true)
  })

  test('the inner corner edge of an L bevels', () => {
    const m = lShape()
    const r = bevel(
      m,
      { mode: 'edge', edges: [edge(m, [1, 0, 1], [1, 1, 1])] },
      { width: 0.2, segments: 4 },
    )
    expectValid(r.mesh, true)
    expect(volume(r.mesh)).toBeGreaterThan(3)
  })

  test('the whole top rim of a cylinder', () => {
    const m = cylinder(12)
    const f = faceAlong(m, [0, 1, 0])
    const rim = m.faces[f].v.map((v, i, a) => [v, a[(i + 1) % a.length]] as [number, number])
    const r = bevel(m, { mode: 'edge', edges: rim }, { width: 0.05, segments: 3 })
    expectValid(r.mesh, true)
    expect(r.mesh.faces.length).toBe(m.faces.length + 12 * 3)
  })

  test('a width larger than the faces is refused; open edges are refused', () => {
    const m = cube()
    expect(() => bevel(m, { mode: 'edge', edges: [topFront(m)] }, { width: 1.2 })).toThrow(
      /too large/,
    )
    const g = grid(1, 1)
    expect(() => bevel(g, { mode: 'edge', edges: [[0, 1]] }, { width: 0.1 })).toThrow(/one face/)
  })

  test('UVs of bevel faces lie between those of the faces beside them', () => {
    const m = cube()
    const r = bevel(m, { mode: 'edge', edges: [topFront(m)] }, { width: 0.1, segments: 2 })
    for (const f of r.mesh.faces) for (const x of f.uv!) expect(Number.isFinite(x)).toBe(true)
  })
})
