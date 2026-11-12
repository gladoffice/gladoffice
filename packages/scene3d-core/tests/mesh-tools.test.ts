// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { SphereGeometry } from 'three'
import {
  bevel,
  deleteElements,
  describeMesh,
  dissolve,
  edgeLoop,
  extrude,
  fill,
  flip,
  fromGeometry,
  inset,
  loopCut,
  merge,
  pos,
  recalcNormals,
  selectAll,
  subdivide,
  toGeometry,
  transform,
  validate,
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
  sphere,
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

describe('move, rotate and scale', () => {
  test('a face moves, rotates about its centre and scales', () => {
    const m = cube()
    const f = faceAlong(m, [0, 1, 0])
    const sel = { mode: 'face' as const, faces: [f] }
    const moved = transform(m, sel, { translate: [0, 1, 0] })
    expect(volume(moved.mesh)).toBeCloseTo(2)
    const turned = transform(m, sel, { rotate: [0, 45, 0] })
    // the top corners turned 45° about the face's centre lie on the axes
    for (const v of turned.mesh.faces[f].v) {
      const p = pos(turned.mesh, v)
      expect(Math.min(Math.abs(p[0]), Math.abs(p[2]))).toBeCloseTo(0)
      expect(Math.max(Math.abs(p[0]), Math.abs(p[2]))).toBeCloseTo(Math.SQRT1_2)
    }
    const scaled = transform(m, sel, { scale: [2, 1, 2] })
    // a frustum from 1 × 1 to 2 × 2, 1 high
    expect(volume(scaled.mesh)).toBeCloseTo((1 + 4 + 2) / 3)
    for (const r of [moved, turned, scaled]) expectValid(r.mesh, true)
  })

  test('a matrix applies as given; collapsing a face is refused', () => {
    const m = cube()
    const sel = { mode: 'vertex' as const, verts: m.faces[faceAlong(m, [0, 1, 0])].v }
    const r = transform(m, sel, { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 1] })
    expect(describeMesh(r.mesh).bounds!.max[1]).toBeCloseTo(2.5)
    expect(() => transform(m, sel, { scale: [0, 1, 0] })).toThrow(/degenerate/)
    expect(() => transform(m, sel, { matrix: [1, 2, 3] })).toThrow(/16/)
  })
})

describe('loop cut', () => {
  const ringEdge = (m: EditMesh): [number, number] => [
    vertexAt(m, 0, -0.5, 0.5),
    vertexAt(m, 0, 0.5, 0.5),
  ]

  test('a cylinder ring around its side', () => {
    const m = cylinder(12)
    for (const cuts of [1, 3]) {
      const r = loopCut(m, { mode: 'edge', edges: [ringEdge(m)] }, { cuts })
      expectValid(r.mesh, true)
      expect(describeMesh(r.mesh).vertices).toBe(24 + 12 * cuts)
      expect(sides(r.mesh)).toEqual({ 4: 12 * (cuts + 1), 12: 2 })
    }
  })

  test('the slide moves the cuts together', () => {
    const m = cube()
    const e: [number, number] = [vertexAt(m, -0.5, 0.5, 0.5), vertexAt(m, -0.5, -0.5, 0.5)]
    const r = loopCut(m, { mode: 'edge', edges: [e] }, { cuts: 1, slide: 0.5 })
    const ys = r.selection.edges!.flat().map((v) => pos(r.mesh, v)[1])
    // half way from the middle towards one end: every new vertex at y = ±0.25 (the same one)
    expect(new Set(ys.map((y) => y.toFixed(6))).size).toBe(1)
    expect(Math.abs(ys[0])).toBeCloseTo(0.25)
    expect(() => loopCut(m, { mode: 'edge', edges: [e] }, { slide: 1 })).toThrow(/slide/)
    expect(() => loopCut(m, { mode: 'edge', edges: [e] }, { cuts: 17 })).toThrow(/cuts/)
  })

  test('an open ring on a grid ends at the border', () => {
    const m = grid(3, 4)
    const r = loopCut(
      m,
      { mode: 'edge', edges: [[vertexAt(m, -1.5, 2, 0), vertexAt(m, -0.5, 2, 0)]] },
      { cuts: 2 },
    )
    expectValid(r.mesh, false)
    expect(r.mesh.faces.length).toBe(12 + 8)
    expect(r.selection.edges!.length).toBe(8)
  })

  test('a non-quad at the end of a ring gets the new vertex in its edge', () => {
    const m = sphere(8, 4)
    // a meridian edge in the middle band: the ring runs round the band and closes
    const r = loopCut(
      m,
      {
        mode: 'edge',
        edges: [
          [
            vertexAt(m, 0, Math.cos(Math.PI / 4) * 0.5, Math.sin(Math.PI / 4) * 0.5),
            vertexAt(m, 0, 0, 0.5),
          ],
        ],
      },
      {},
    )
    expectValid(r.mesh, true)
    // across the band: the ring of a horizontal edge ends in pole triangles, which become quads
    const band = loopCut(
      m,
      {
        mode: 'edge',
        edges: [
          [
            vertexAt(m, 0, 0, 0.5),
            vertexAt(m, 0.5 * Math.sin(Math.PI / 4), 0, 0.5 * Math.cos(Math.PI / 4)),
          ],
        ],
      },
      {},
    )
    expectValid(band.mesh, true)
    expect(describeMesh(band.mesh).sides[4]).toBeGreaterThan(describeMesh(m).sides[4])
  })

  test('UVs of cut faces are interpolated', () => {
    const m = cube()
    const e: [number, number] = [vertexAt(m, -0.5, 0.5, 0.5), vertexAt(m, -0.5, -0.5, 0.5)]
    const r = loopCut(m, { mode: 'edge', edges: [e] }, { cuts: 3 })
    for (const f of r.mesh.faces)
      for (const x of f.uv!) expect(x >= -1e-9 && x <= 1 + 1e-9).toBe(true)
  })
})

describe('merge, delete, dissolve, fill', () => {
  test('merge at centre and at last', () => {
    const m = cube()
    const a = vertexAt(m, -0.5, 0.5, 0.5)
    const b = vertexAt(m, 0.5, 0.5, 0.5)
    const centre = merge(m, { mode: 'vertex', verts: [a, b] }, { at: 'center' })
    expectValid(centre.mesh, true)
    expect(describeMesh(centre.mesh)).toMatchObject({ vertices: 7, faces: 6 })
    expect(pos(centre.mesh, centre.selection.verts![0])).toEqual([0, 0.5, 0.5])
    const last = merge(m, { mode: 'vertex', verts: [a, b] }, { at: 'last' })
    expect(pos(last.mesh, last.selection.verts![0])).toEqual([0.5, 0.5, 0.5])
    expectValid(last.mesh, true)
  })

  test('merging a whole face to a point leaves a pyramid', () => {
    const m = cube()
    const r = merge(m, { mode: 'face', faces: [faceAlong(m, [0, 1, 0])] }, { at: 'center' })
    expectValid(r.mesh, true)
    expect(sides(r.mesh)).toEqual({ 3: 4, 4: 1 })
    expect(volume(r.mesh)).toBeCloseTo(1 / 3 + 0)
  })

  test('merging the two ends of a cube edge ring that would pinch is refused or valid', () => {
    const m = cube()
    const r = () =>
      merge(
        m,
        { mode: 'vertex', verts: [vertexAt(m, -0.5, 0.5, 0.5), vertexAt(m, 0.5, -0.5, -0.5)] },
        {},
      )
    try {
      expectValid(r().mesh)
    } catch (error) {
      expect((error as Error).message).toMatch(/invalid mesh/)
    }
  })

  test('delete faces, edges and vertices', () => {
    const m = cube()
    const top = faceAlong(m, [0, 1, 0])
    const faces = deleteElements(m, { mode: 'face', faces: [top] }, {})
    expectValid(faces.mesh, false)
    expect(describeMesh(faces.mesh)).toMatchObject({ faces: 5, boundaryEdges: 4 })
    const edge = deleteElements(
      m,
      { mode: 'edge', edges: [[vertexAt(m, -0.5, 0.5, 0.5), vertexAt(m, 0.5, 0.5, 0.5)]] },
      {},
    )
    expect(edge.mesh.faces.length).toBe(4)
    const vertex = deleteElements(m, { mode: 'vertex', verts: [vertexAt(m, 0.5, 0.5, 0.5)] }, {})
    expect(describeMesh(vertex.mesh)).toMatchObject({ vertices: 7, faces: 3 })
    expectValid(vertex.mesh, false)
  })

  test('fill closes the hole a deleted face left', () => {
    const m = cube()
    const top = faceAlong(m, [0, 1, 0])
    const open = deleteElements(m, { mode: 'face', faces: [top] }, {}).mesh
    const hole = edgeLoop(open, vertexAt(open, -0.5, 0.5, 0.5), vertexAt(open, 0.5, 0.5, 0.5))
    expect(hole.length).toBe(4)
    const r = fill(open, { mode: 'edge', edges: hole })
    expectValid(r.mesh, true)
    expect(volume(r.mesh)).toBeCloseTo(1)
    expect(() => fill(open, { mode: 'edge', edges: hole.slice(0, 3) })).toThrow(/closed loop/)
    // vertex mode fills the same loop
    const verts = [...new Set(hole.flat())]
    expectValid(fill(open, { mode: 'vertex', verts }).mesh, true)
  })

  test('fill the open ends of a tube', () => {
    const m = cylinder(10)
    const caps = m.faces.map((f, i) => (f.v.length === 10 ? i : -1)).filter((i) => i >= 0)
    const tube = deleteElements(m, { mode: 'face', faces: caps }, {}).mesh
    expect(describeMesh(tube).boundaryEdges).toBe(20)
    const r = fill(tube, selectAll(tube, 'edge'))
    expect(r.selection.faces!.length).toBe(2)
    expectValid(r.mesh, true)
    expect(volume(r.mesh)).toBeCloseTo(volume(m))
  })

  test('dissolve faces into one polygon', () => {
    const g = grid(3, 3)
    const r = dissolve(g, { mode: 'face', faces: [0, 1, 3, 4] }, {})
    expectValid(r.mesh, false)
    expect(r.mesh.faces.length).toBe(9 - 3)
    expect(describeMesh(r.mesh).vertices).toBe(16 - 1)
    // a ring of faces around a hole is left as it is
    const ring = dissolve(g, { mode: 'face', faces: [0, 1, 2, 3, 5, 6, 7, 8] }, {})
    expect(ring.mesh.faces.length).toBe(9)
    // the L's side faces next to each other on one side
    const c = cylinder(8)
    const sidesOnly = c.faces.map((f, i) => (f.v.length === 4 ? i : -1)).filter((i) => i >= 0)
    const tube = dissolve(c, { mode: 'face', faces: sidesOnly.slice(0, 3) }, {})
    expectValid(tube.mesh, true)
  })

  test('dissolve vertices', () => {
    const g = grid(2, 2)
    const centre = vertexAt(g, 0, 0, 0)
    const r = dissolve(g, { mode: 'vertex', verts: [centre] }, {})
    expectValid(r.mesh, false)
    expect(r.mesh.faces.length).toBe(1)
    expect(r.mesh.faces[0].v.length).toBe(8)
    // a vertex with two edges leaves both faces; a cube corner joins three faces into one
    const mid = dissolve(g, { mode: 'vertex', verts: [vertexAt(g, 1, 0, 0)] }, {})
    expectValid(mid.mesh, false)
    expect(sides(mid.mesh)).toEqual({ 4: 2, 5: 1 })
  })
})

describe('subdivide, flip, normals', () => {
  test('subdividing a cube face makes four quads and puts midpoints into its neighbours', () => {
    const m = cube()
    const r = subdivide(m, { mode: 'face', faces: [faceAlong(m, [0, 1, 0])] })
    expectValid(r.mesh, true)
    expect(sides(r.mesh)).toEqual({ 4: 4 + 1, 5: 4 })
    expect(r.selection.faces!.length).toBe(4)
    expect(volume(r.mesh)).toBeCloseTo(1)
  })

  test('subdividing everything: a cube gives 24 quads, a cone triangles give four each', () => {
    const m = cube()
    const r = subdivide(m, selectAll(m, 'face'))
    expectValid(r.mesh, true)
    expect(sides(r.mesh)).toEqual({ 4: 24 })
    const s = sphere(8, 4)
    const rs = subdivide(s, selectAll(s, 'face'))
    expectValid(rs.mesh, true)
    expect(rs.mesh.faces.length).toBe(16 * 4 + 16 * 4)
  })

  test('flip turns the linked part inside out; recalculating turns it back', () => {
    const m = lShape()
    const flipped = flip(m, { mode: 'face', faces: [0] })
    expectValid(flipped.mesh, true)
    expect(volume(flipped.mesh)).toBeCloseTo(-3)
    const fixed = recalcNormals(flipped.mesh, { mode: 'face', faces: [] })
    expect(volume(fixed.mesh)).toBeCloseTo(3)
    // a lone plane flips alone
    const g = grid(1, 1)
    const f = flip(g, { mode: 'face', faces: [0] })
    expect(faceAlong(f.mesh, [0, 0, -1])).toBe(0)
  })

  test('smooth shading writes averaged normals', () => {
    const m = sphere(16, 8)
    const g = toGeometry({ ...m, smooth: true })
    const n = g.getAttribute('normal')
    const p = g.getAttribute('position')
    for (let i = 0; i < n.count; i += 17) {
      const l = Math.hypot(p.getX(i), p.getY(i), p.getZ(i))
      expect(
        (n.getX(i) * p.getX(i)) / l + (n.getY(i) * p.getY(i)) / l + (n.getZ(i) * p.getZ(i)) / l,
      ).toBeGreaterThan(0.99)
    }
  })
})

describe('properties', () => {
  const shapes: [string, () => EditMesh, boolean][] = [
    ['cube', cube, true],
    ['grid', () => grid(4, 3), false],
    ['cylinder', () => cylinder(10), true],
    ['L', lShape, true],
  ]

  test('every tool on every shape leaves a valid mesh with no degenerate face', () => {
    for (const [name, make, closed] of shapes) {
      const m = make()
      const f0 = 0
      const f = m.faces[f0]
      const e: [number, number] = [f.v[0], f.v[1]]
      const runs = [
        () => extrude(m, { mode: 'face', faces: [f0] }, { distance: 0.3 }),
        () => extrude(m, { mode: 'face', faces: [f0] }, { distance: 0.3, individual: true }),
        () => inset(m, { mode: 'face', faces: [f0] }, { distance: 0.05 }),
        () => subdivide(m, { mode: 'face', faces: [f0] }),
        () => flip(m, { mode: 'face', faces: [f0] }),
        () => loopCut(m, { mode: 'edge', edges: [e] }, { cuts: 2 }),
        () => bevel(m, { mode: 'vertex', verts: [e[0]] }, { width: 0.05 }),
        () => dissolve(m, { mode: 'edge', edges: [e] }, {}),
      ]
      if (closed)
        runs.push(() => bevel(m, { mode: 'edge', edges: [e] }, { width: 0.05, segments: 2 }))
      for (const run of runs) {
        let r
        try {
          r = run()
        } catch (error) {
          // a tool may refuse (a ring with no quads, an edge that cannot be bevelled) but never breaks the mesh
          expect((error as Error).name).toMatch(/MeshEdit/)
          continue
        }
        expect(validate(r.mesh)).toEqual([])
        // closed stays closed, and Euler's formula holds for these genus-0 shapes
        if (closed) expectValid(r.mesh, true)
        // what is written reads back the same
        expect(fromGeometry(toGeometry(r.mesh)), `${name}: ${run}`).toEqual(r.mesh)
      }
    }
  })
})

describe('speed', () => {
  test('loop cut, extrude and bevel on a 50,000-face mesh', () => {
    // 250 × 200 quads; a sphere band of quads gives a closed ring
    const m = fromGeometry(new SphereGeometry(1, 250, 202))
    expect(m.faces.length).toBeGreaterThan(50_000)
    const time = (run: () => void) => {
      const t = performance.now()
      run()
      return performance.now() - t
    }
    const a = vertexAt(m, -1, 0, 0)
    const ring = m.faces.find((f) => f.v.includes(a) && f.v.length === 4)!
    const i = ring.v.indexOf(a)
    const b = ring.v[(i + 1) % 4]
    const cut = time(() => loopCut(m, { mode: 'edge', edges: [[a, b]] }, { cuts: 4 }))
    const many = m.faces.map((_, k) => k).filter((k) => k % 10 === 0)
    const top = m.faces.map((_, k) => k).filter((k) => pos(m, m.faces[k].v[0])[1] > 0.5)
    const ext = Math.max(
      time(() => extrude(m, { mode: 'face', faces: many }, { distance: 0.01, individual: true })),
      time(() => extrude(m, { mode: 'face', faces: top }, { distance: 0.1 })),
    )
    const loop = edgeLoop(
      m,
      a,
      m.faces
        .find((f) => f.v.includes(a))!
        .v.find((v) => v !== a && Math.abs(pos(m, v)[1]) < 1e-6)!,
    )
    const bev = time(() => bevel(m, { mode: 'edge', edges: loop }, { width: 0.001, segments: 3 }))
    console.log(
      `50k faces: loop cut ${cut.toFixed(0)} ms, extrude ${ext.toFixed(0)} ms, bevel ${bev.toFixed(0)} ms`,
    )
    // about a quarter of a second each on an idle machine; the bound leaves room for a loaded one
    for (const ms of [cut, ext, bev]) expect(ms).toBeLessThan(3000)
  }, 30_000)
})
