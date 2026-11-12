// SPDX-License-Identifier: Apache-2.0
/** Edit mode's overlay without WebGL (docs/spec/scene3d.md, Phase 2: modelling, Edit mode). */
import { describe, expect, test } from 'vitest'
import {
  BoxGeometry,
  Color,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  type Camera,
  type Object3D,
} from 'three'
import { boxSelect, fromGeometry, type EditMesh } from '../src/mesh/index'
import {
  EditOverlay,
  dragMatrix,
  faceAt,
  frontFaces,
  frontVertices,
  nearestEdge,
  nearestVertex,
  pickElement,
  pickSelection,
  projectVertices,
  type OverlayHost,
} from '../src/view/edit-overlay'
import type { OnTransform } from '../src/view/gizmo'

const SIZE = 100
const camera = () => {
  const c = new PerspectiveCamera(50, 1, 0.1, 100)
  c.position.set(0, 0, 5)
  c.lookAt(0, 0, 0)
  c.updateMatrixWorld()
  return c
}
const clip = (c: Camera, world = new Matrix4()) =>
  new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).multiply(world)

function seen(mesh: EditMesh, c: PerspectiveCamera) {
  const front = frontFaces(mesh, c.position.toArray() as [number, number, number])
  const points = projectVertices(mesh.positions, clip(c), SIZE, SIZE, frontVertices(mesh, front))
  return { front, points }
}
const at = (c: Camera, x: number, y: number, z: number) => {
  const p = new Vector3(x, y, z).project(c)
  return [((p.x + 1) / 2) * SIZE, ((1 - p.y) / 2) * SIZE] as const
}
/** the vertex of the cube at (x, y, z) */
const vertexAt = (mesh: EditMesh, x: number, y: number, z: number) => {
  for (let i = 0; i < mesh.positions.length / 3; i++)
    if (
      Math.abs(mesh.positions[3 * i]! - x) < 1e-6 &&
      Math.abs(mesh.positions[3 * i + 1]! - y) < 1e-6 &&
      Math.abs(mesh.positions[3 * i + 2]! - z) < 1e-6
    )
      return i
  return -1
}

describe('edit mode overlay', () => {
  test('only the faces turned to the camera, and their vertices, are seen', () => {
    const cube = fromGeometry(new BoxGeometry(1, 1, 1))
    const { front, points } = seen(cube, camera())
    expect([...front].filter(Boolean)).toHaveLength(1)
    const facing = cube.faces[front.indexOf(1)]!
    expect(facing.v.every((v) => cube.positions[3 * v + 2] === 0.5)).toBe(true)
    const shown = [...Array(8).keys()].filter((v) => !Number.isNaN(points[3 * v]!))
    expect(shown.sort()).toEqual([...facing.v].sort())
  })

  test('picking finds the nearest vertex, edge and face under a point within the threshold', () => {
    const c = camera()
    const cube = fromGeometry(new BoxGeometry(1, 1, 1))
    const { front, points } = seen(cube, c)
    const corner = vertexAt(cube, 0.5, 0.5, 0.5)
    const [x, y] = at(c, 0.5, 0.5, 0.5)
    expect(nearestVertex(points, x + 3, y - 2, 8)).toBe(corner)
    expect(nearestVertex(points, x + 30, y, 8)).toBe(-1)
    // a back corner is never picked, even where it projects
    const back = vertexAt(cube, 0.5, 0.5, -0.5)
    const [bx, by] = at(c, 0.5, 0.5, -0.5)
    expect(nearestVertex(points, bx, by, 2)).not.toBe(back)

    // the top edge of the front face, picked at its middle
    const [ex, ey] = at(c, 0, 0.5, 0.5)
    const top = [vertexAt(cube, -0.5, 0.5, 0.5), corner].sort((a, b) => a - b)
    expect(nearestEdge(points, [[top[0]!, top[1]!]], ex, ey + 2, 8)).toEqual(top)
    expect(pickElement(cube, points, front, 'edge', ex, ey + 2)).toEqual({
      kind: 'edge',
      edge: top,
    })

    const [fx, fy] = at(c, 0.1, 0.1, 0.5)
    expect(faceAt(cube, points, front, fx, fy)).toBe(front.indexOf(1))
    expect(pickElement(cube, points, front, 'face', fx, fy)).toEqual({
      kind: 'face',
      face: front.indexOf(1),
    })
    expect(pickElement(cube, points, front, 'face', 1, 1)).toBeNull()
    expect(pickElement(cube, points, front, 'vertex', x, y)).toEqual({
      kind: 'vertex',
      vertex: corner,
    })
    // Alt+click on an edge takes its loop: across a 3 × 3 grid, three edges
    const grid = fromGeometry(new PlaneGeometry(3, 3, 3, 3))
    const a = vertexAt(grid, -0.5, 0.5, 0)
    const b = vertexAt(grid, 0.5, 0.5, 0)
    expect(pickSelection(grid, { kind: 'edge', edge: [a, b] }, true).edges).toHaveLength(3)
    expect(pickSelection(grid, { kind: 'edge', edge: [a, b] }).edges).toEqual([[a, b]])
  })

  test('box select takes the projected vertices the camera sees', () => {
    const c = camera()
    const cube = fromGeometry(new BoxGeometry(1, 1, 1))
    const { points } = seen(cube, c)
    const xy = new Float32Array(16)
    for (let v = 0; v < 8; v++) {
      xy[2 * v] = points[3 * v]!
      xy[2 * v + 1] = points[3 * v + 1]!
    }
    const all = boxSelect(cube, xy, { x0: 0, y0: 0, x1: SIZE, y1: SIZE }, 'vertex')
    expect(all.verts).toHaveLength(4)
    const [x, y] = at(c, 0.5, 0.5, 0.5)
    const one = boxSelect(cube, xy, { x0: x - 2, y0: y - 2, x1: x + 2, y1: y + 2 }, 'vertex')
    expect(one.verts).toEqual([vertexAt(cube, 0.5, 0.5, 0.5)])
  })

  test("a gizmo drag becomes one transform matrix in the mesh's space", () => {
    // the mesh is at x = 3, twice as large: a 1 m move in the world is 0.5 m in its space
    const meshToWorld = new Matrix4()
      .makeTranslation(3, 0, 0)
      .multiply(new Matrix4().makeScale(2, 2, 2))
    const centre: [number, number, number] = [3, 1, 0]
    const moved = new Matrix4().fromArray(
      dragMatrix(
        centre,
        { position: [4, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        meshToWorld,
      ),
    )
    expect(new Vector3(0, 0.5, 0).applyMatrix4(moved).toArray()).toEqual([0.5, 0.5, 0])
    // a scale about the centre leaves the centre where it is
    const scaled = new Matrix4().fromArray(
      dragMatrix(centre, { position: centre, rotation: [0, 0, 0], scale: [2, 2, 2] }, meshToWorld),
    )
    const c = new Vector3(0, 0.5, 0).applyMatrix4(scaled)
    expect(c.distanceTo(new Vector3(0, 0.5, 0))).toBeLessThan(1e-9)
    expect(new Vector3(0.5, 0.5, 0).applyMatrix4(scaled).x).toBeCloseTo(1)
  })

  test('the overlay picks on the shown mesh and its gizmo drags report matrices', () => {
    const scene = new Scene()
    const c = camera()
    const target = new Mesh(new BoxGeometry(1, 1, 1))
    scene.add(target)
    let gizmo: { object: Object3D; onTransform: OnTransform } | null = null
    let frames = 0
    const host: OverlayHost = {
      scene,
      canvas: { clientWidth: SIZE, clientHeight: SIZE } as HTMLCanvasElement,
      camera: () => c,
      render: () => frames++,
      color: () => new Color(0xff0000),
      setEditGizmo: (t) => (gizmo = t),
      onFrame: () => {},
    }
    const overlay = new EditOverlay(host)
    const mesh = fromGeometry(target.geometry)
    const corner = vertexAt(mesh, 0.5, 0.5, 0.5)
    overlay.show(target, mesh, { mode: 'vertex', verts: [corner] })
    expect(frames).toBe(1)
    const [x, y] = at(c, 0.5, 0.5, 0.5)
    expect(overlay.pick(x, y, 'vertex')).toEqual({ kind: 'vertex', vertex: corner })
    expect(overlay.projectedPoints()).toHaveLength(16)
    // no gizmo without a drag listener; with one, on the selection's centre
    expect(gizmo).toBeNull()
    const drags: [number[], boolean][] = []
    overlay.onDrag((m, done) => drags.push([m, done]))
    expect(gizmo!.object.position.toArray()).toEqual([0.5, 0.5, 0.5])
    gizmo!.onTransform(
      'x',
      { position: [1.5, 0.5, 0.5], rotation: [0, 0, 0], scale: [1, 1, 1] },
      false,
    )
    gizmo!.onTransform(
      'x',
      { position: [1.5, 0.5, 0.5], rotation: [0, 0, 0], scale: [1, 1, 1] },
      true,
    )
    expect(drags.map(([m, done]) => [m[12], done])).toEqual([
      [1, false],
      [1, true],
    ])
    overlay.dispose()
    expect(gizmo).toBeNull()
    expect(scene.children).toEqual([target])
  })
})
