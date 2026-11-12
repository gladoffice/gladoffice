// SPDX-License-Identifier: Apache-2.0
/** Acceptance tests of docs/spec/scene3d.md, Phase 2: modelling (`./mesh`). */
import { describe, expect, test } from 'vitest'
import { BoxGeometry, BufferAttribute, BufferGeometry, PlaneGeometry } from 'three'
import {
  MESH_LIMITS,
  MeshEditError,
  applyMeshEdit,
  bevel,
  describeMesh,
  dissolve,
  extrude,
  fromGeometry,
  loopCut,
  merge,
  selectAll,
  toGeometry,
  type EditMesh,
  type MeshEdit,
} from '../src/mesh/index'
import { cube, expectValid, faceAlong, grid, sides, vertexAt } from './mesh-helpers'

describe('modelling (./mesh)', () => {
  test('a cube converts to six quads and back to twelve triangles', () => {
    const m = fromGeometry(new BoxGeometry(1, 1, 1))
    expect(m.faces.length).toBe(6)
    expect(m.faces.every((f) => f.v.length === 4)).toBe(true)
    const g = toGeometry(m)
    expect(g.getIndex()!.count / 3).toBe(12)
    expectValid(fromGeometry(g), true)
  })

  test('extruding a face adds its side faces and keeps the mesh closed', () => {
    const m = cube()
    const r = extrude(m, { mode: 'face', faces: [faceAlong(m, [0, 1, 0])] }, { distance: 1 })
    expect(r.mesh.faces.length).toBe(6 + 4)
    expectValid(r.mesh, true)
  })

  test('a bevel of one cube edge gives the expected vertex and face counts', () => {
    const m = cube()
    const e: [number, number] = [vertexAt(m, -0.5, 0.5, 0.5), vertexAt(m, 0.5, 0.5, 0.5)]
    const one = bevel(m, { mode: 'edge', edges: [e] }, { width: 0.1 })
    expect(describeMesh(one.mesh)).toMatchObject({ vertices: 10, edges: 15, faces: 7 })
    const three = bevel(m, { mode: 'edge', edges: [e] }, { width: 0.1, segments: 3 })
    expect(describeMesh(three.mesh)).toMatchObject({ vertices: 14, edges: 21, faces: 9 })
    expectValid(one.mesh, true)
    expectValid(three.mesh, true)
  })

  test('a loop cut through a cube ring adds four vertices per cut', () => {
    const m = cube()
    const e: [number, number] = [vertexAt(m, -0.5, 0.5, 0.5), vertexAt(m, -0.5, -0.5, 0.5)]
    for (let cuts = 1; cuts <= 16; cuts++) {
      const r = loopCut(m, { mode: 'edge', edges: [e] }, { cuts })
      expect(describeMesh(r.mesh).vertices).toBe(8 + 4 * cuts)
      expect(r.mesh.faces.length).toBe(6 + 4 * cuts)
      expect(r.selection.edges!.length).toBe(4 * cuts)
      expectValid(r.mesh, true)
    }
  })

  test('merge by distance welds a seam', () => {
    // a cube whose top face has its own vertices, 0.1 mm above the sides: an open seam
    const m = cube()
    const top = faceAlong(m, [0, 1, 0])
    const n = m.positions.length / 3
    const seamed: EditMesh = {
      ...m,
      positions: m.positions.slice(),
      faces: m.faces.map((f) => ({ ...f })),
    }
    seamed.faces[top] = {
      ...m.faces[top],
      v: m.faces[top].v.map((v, i) => {
        seamed.positions.push(
          m.positions[3 * v],
          m.positions[3 * v + 1] + 1e-4,
          m.positions[3 * v + 2],
        )
        return n + i
      }),
    }
    expect(describeMesh(seamed).closed).toBe(false)
    const r = merge(seamed, selectAll(seamed, 'vertex'), { at: 'distance', distance: 1e-3 })
    expect(describeMesh(r.mesh)).toMatchObject({ vertices: 8, faces: 6, closed: true })
    expectValid(r.mesh, true)
  })

  test('dissolving an edge joins its two faces', () => {
    const m = grid(2, 1)
    const e: [number, number] = [vertexAt(m, 0, -0.5, 0), vertexAt(m, 0, 0.5, 0)]
    const r = dissolve(m, { mode: 'edge', edges: [e] }, {})
    expect(r.mesh.faces.length).toBe(1)
    // the edge's ends were left on straight lines and go with it
    expect(sides(r.mesh)).toEqual({ 4: 1 })
    expectValid(r.mesh, false)
    // on a cube the two faces join and the mesh stays closed
    const c = cube()
    const ce: [number, number] = [vertexAt(c, -0.5, 0.5, 0.5), vertexAt(c, 0.5, 0.5, 0.5)]
    const rc = dissolve(c, { mode: 'edge', edges: [ce] }, {})
    expect(rc.mesh.faces.length).toBe(5)
    expectValid(rc.mesh, true)
  })

  test('every tool undoes to the same geometry', () => {
    const geometry = toGeometry(cube())
    const m = fromGeometry(geometry)
    const top = faceAlong(m, [0, 1, 0])
    const e: [number, number] = [vertexAt(m, -0.5, 0.5, 0.5), vertexAt(m, 0.5, 0.5, 0.5)]
    const ring: [number, number] = [vertexAt(m, -0.5, 0.5, 0.5), vertexAt(m, -0.5, -0.5, 0.5)]
    const faces = { mode: 'face' as const, faces: [top] }
    const edits: MeshEdit[] = [
      { tool: 'transform', params: { translate: [0, 0.5, 0] }, selection: faces },
      { tool: 'transform', params: { rotate: [0, 45, 0], scale: [2, 1, 2] }, selection: faces },
      { tool: 'extrude', params: { distance: 0.5 }, selection: faces },
      { tool: 'inset', params: { distance: 0.1 }, selection: faces },
      {
        tool: 'bevel',
        params: { width: 0.1, segments: 3 },
        selection: { mode: 'edge', edges: [e] },
      },
      { tool: 'bevel', params: { width: 0.1 }, selection: { mode: 'vertex', verts: [e[0]] } },
      {
        tool: 'loopCut',
        params: { cuts: 2, slide: 0.3 },
        selection: { mode: 'edge', edges: [ring] },
      },
      { tool: 'merge', params: { at: 'center' }, selection: { mode: 'vertex', verts: e } },
      { tool: 'merge', params: { at: 'last' }, selection: { mode: 'vertex', verts: e } },
      {
        tool: 'merge',
        params: { at: 'distance', distance: 0.01 },
        selection: selectAll(m, 'vertex'),
      },
      { tool: 'delete', selection: faces },
      { tool: 'dissolve', selection: { mode: 'edge', edges: [e] } },
      { tool: 'fill', selection: { mode: 'edge', edges: [] } },
      { tool: 'subdivide', selection: faces },
      { tool: 'flip', selection: faces },
      { tool: 'recalcNormals', selection: faces },
      { tool: 'shade', params: { smooth: true }, selection: faces },
    ]
    const snapshot = () => ({
      position: Array.from(geometry.getAttribute('position').array),
      normal: Array.from(geometry.getAttribute('normal').array),
      uv: Array.from(geometry.getAttribute('uv').array),
      index: Array.from(geometry.getIndex()!.array),
      groups: geometry.groups.map((g) => ({ ...g })),
    })
    const before = snapshot()
    for (const edit of edits) {
      let after: BufferGeometry | null = null
      try {
        after = applyMeshEdit(geometry, edit).geometry
      } catch (error) {
        // fill without a loop is refused, and a refused edit changes nothing either
        expect(edit.tool).toBe('fill')
        expect(error).toBeInstanceOf(MeshEditError)
      }
      if (after) expect(after).not.toBe(geometry)
      // undo puts the old geometry back: it is untouched, and reads as the same mesh
      expect(snapshot()).toEqual(before)
      expect(fromGeometry(geometry)).toEqual(m)
    }
  })

  // The boolean is an object-mode command that reuses `./recipe`'s CSG module (three-bvh-csg);
  // it belongs to the recipe lane and is wired there.
  test.todo('a boolean subtract of two boxes is one closed mesh')

  test('a mesh past the limit is refused', () => {
    // a plane of 100,001 quads: 200,002 triangles
    const big = new PlaneGeometry(100_001, 1, 100_001, 1)
    expect(big.getIndex()!.count / 3).toBeGreaterThan(MESH_LIMITS.triangles)
    expect(() => fromGeometry(big)).toThrow(MeshEditError)
    expect(() => fromGeometry(big)).toThrow(/200000/)
    // at the limit it opens
    expect(fromGeometry(new PlaneGeometry(100_000, 1, 100_000, 1)).faces.length).toBe(100_000)
    // and no tool makes a mesh past it
    // 26,000 quads subdivide into 104,000: 208,000 triangles
    const near = fromGeometry(new PlaneGeometry(26_000, 1, 26_000, 1))
    expect(() =>
      applyMeshEdit(toGeometry(near), { tool: 'subdivide', selection: selectAll(near, 'face') }),
    ).toThrow(/200000/)
  }, 60_000)

  test('an edit names its reason and usage when it cannot run', () => {
    const g = toGeometry(cube())
    expect(() =>
      applyMeshEdit(g, { tool: 'melt', selection: { mode: 'face', faces: [0] } }),
    ).toThrow(/tool must be/)
    try {
      applyMeshEdit(g, {
        tool: 'bevel',
        params: { width: 0.1 },
        selection: { mode: 'face', faces: [99] },
      })
      throw new Error('not refused')
    } catch (error) {
      expect((error as Error).message).toMatch(/face numbers below 6/)
      expect((error as { usage: string }).usage).toMatch(/segments/)
    }
    try {
      applyMeshEdit(g, {
        tool: 'bevel',
        params: { width: -1 },
        selection: { mode: 'edge', edges: [[0, 1]] },
      })
      throw new Error('not refused')
    } catch (error) {
      expect((error as Error).message).toMatch(/width/)
      expect((error as { usage: string }).usage).toMatch(/bevel/)
    }
  })

  test('an edit is plain JSON and the result reads back in the same numbering', () => {
    const g = toGeometry(cube())
    const m = fromGeometry(g)
    const edit = JSON.parse(
      JSON.stringify({
        tool: 'extrude',
        params: { distance: 1 },
        selection: { mode: 'face', faces: [faceAlong(m, [0, 1, 0])] },
      }),
    )
    const r = applyMeshEdit(g, edit)
    expect(fromGeometry(r.geometry)).toEqual(r.mesh)
    // a second edit can use the selection the first returned
    const r2 = applyMeshEdit(r.geometry, {
      tool: 'extrude',
      params: { distance: 1 },
      selection: r.selection,
    })
    expectValid(r2.mesh, true)
    expect(describeMesh(r2.mesh).bounds!.max[1]).toBeCloseTo(2.5)
  })

  test('a geometry without UVs or groups stays without them', () => {
    const g = new BufferGeometry()
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3),
    )
    g.setIndex([0, 1, 2, 0, 2, 3])
    const r = applyMeshEdit(g, { tool: 'subdivide', selection: { mode: 'face', faces: [0] } })
    expect(r.geometry.getAttribute('uv')).toBeUndefined()
    expect(r.geometry.groups).toEqual([])
    expect(r.mesh.faces.length).toBe(4)
  })
})
