// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import {
  boxSelect,
  combineSelection,
  convertSelection,
  edgeLoop,
  edgeRing,
  selectAll,
  selectLinked,
  selectedEdges,
  selectedFaces,
  selectedVerts,
  pos,
  type EditMesh,
} from '../src/mesh/index'
import { cube, cylinder, grid } from './mesh-helpers'

/** the vertex of the mesh at a position */
const at = (m: EditMesh, x: number, y: number, z: number) => {
  for (let i = 0; i < m.positions.length / 3; i++) {
    const p = pos(m, i)
    if (Math.abs(p[0] - x) < 1e-6 && Math.abs(p[1] - y) < 1e-6 && Math.abs(p[2] - z) < 1e-6)
      return i
  }
  throw new Error(`no vertex at ${x}, ${y}, ${z}`)
}

describe('the selection model', () => {
  test('modes convert: a face gives its vertices and edges, and back', () => {
    const m = cube()
    const face = { mode: 'face' as const, faces: [2] }
    const verts = convertSelection(m, face, 'vertex')
    expect(verts.verts!.length).toBe(4)
    expect(convertSelection(m, face, 'edge').edges!.length).toBe(4)
    expect(selectedFaces(m, verts)).toEqual([2])
    expect(selectedFaces(m, convertSelection(m, face, 'edge'))).toEqual([2])
    // two vertices make one edge and no face
    const two = { mode: 'vertex' as const, verts: m.faces[0].v.slice(0, 2) }
    expect(selectedEdges(m, two).length).toBe(1)
    expect(selectedFaces(m, two)).toEqual([])
  })

  test('select all counts every element', () => {
    const m = cube()
    expect(selectAll(m, 'vertex').verts!.length).toBe(8)
    expect(selectAll(m, 'edge').edges!.length).toBe(12)
    expect(selectAll(m, 'face').faces!.length).toBe(6)
  })

  test('select linked reaches the whole part and nothing else', () => {
    const a = cube()
    const b = cube()
    const both: EditMesh = {
      ...a,
      positions: [...a.positions, ...b.positions.map((x, i) => (i % 3 === 0 ? x + 3 : x))],
      faces: [...a.faces, ...b.faces.map((f) => ({ ...f, v: f.v.map((v) => v + 8) }))],
    }
    const linked = selectLinked(both, { mode: 'face', faces: [7] })
    expect(linked.faces).toEqual([6, 7, 8, 9, 10, 11])
  })

  test('an edge loop runs around a cylinder through its four-edge vertices', () => {
    const m = cylinder(12, 2)
    const a = at(m, 0, 0, 0.5)
    const ring = m.faces.flatMap((f) => f.v).filter((v) => Math.abs(pos(m, v)[1]) < 1e-6)
    const b = ring.find(
      (v) =>
        v !== a &&
        Math.abs(Math.hypot(pos(m, v)[0], pos(m, v)[2] - 0.5) - 2 * 0.5 * Math.sin(Math.PI / 12)) <
          1e-6,
    )!
    const loop = edgeLoop(m, a, b)
    expect(loop.length).toBe(12)
    for (const [x, y] of loop) {
      expect(pos(m, x)[1]).toBeCloseTo(0)
      expect(pos(m, y)[1]).toBeCloseTo(0)
    }
  })

  test('an edge loop stops at a vertex without four edges', () => {
    const m = grid(3, 3)
    // a vertical inner edge: the loop crosses the grid and stops at its border
    const loop = edgeLoop(m, at(m, -0.5, -0.5, 0), at(m, -0.5, 0.5, 0))
    expect(loop.length).toBe(3)
  })

  test('a boundary edge loop follows the boundary', () => {
    const m = grid(3, 2)
    const loop = edgeLoop(m, at(m, -1.5, 1, 0), at(m, -0.5, 1, 0))
    expect(loop.length).toBe(10)
  })

  test('an edge ring crosses quads and closes around a cylinder', () => {
    const m = cylinder(10, 2)
    const ring = edgeRing(m, at(m, 0, 0, 0.5), at(m, 0, 0.5, 0.5))
    expect(ring.length).toBe(10)
    // a ring on a grid stops at the border
    const g = grid(4, 2)
    expect(edgeRing(g, at(g, -2, 0, 0), at(g, -1, 0, 0)).length).toBe(3)
  })

  test('box select takes projected points; hidden ones never count', () => {
    const m = grid(2, 2)
    const points = new Float64Array(2 * 9)
    for (let i = 0; i < 9; i++) {
      points[2 * i] = pos(m, i)[0]
      points[2 * i + 1] = pos(m, i)[1]
    }
    const left = boxSelect(m, points, { x0: -2, y0: -2, x1: 0.1, y1: 2 }, 'vertex')
    expect(left.verts!.length).toBe(6)
    expect(boxSelect(m, points, { x0: -2, y0: -2, x1: 0.1, y1: 2 }, 'face').faces!.length).toBe(2)
    points[2 * left.verts![0]] = NaN
    expect(boxSelect(m, points, { x0: -2, y0: -2, x1: 0.1, y1: 2 }, 'vertex').verts!.length).toBe(5)
  })

  test('shift+click toggles and keeps the order of picking', () => {
    const m = cube()
    let s = combineSelection(
      m,
      { mode: 'vertex', verts: [3] },
      { mode: 'vertex', verts: [1] },
      'toggle',
    )
    expect(s.verts).toEqual([3, 1])
    s = combineSelection(m, s, { mode: 'vertex', verts: [3] }, 'toggle')
    expect(s.verts).toEqual([1])
    expect(
      selectedVerts(m, combineSelection(m, s, { mode: 'face', faces: [0] }, 'add')).length,
    ).toBe(new Set([1, ...m.faces[0].v]).size)
  })
})
