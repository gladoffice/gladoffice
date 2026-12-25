// SPDX-License-Identifier: Apache-2.0
// What the editor's view frames (docs/spec/scene3d.md, The view): a light or a camera by
// its place, and the framed sphere inside the canvas with room around it.
import { describe, expect, test } from 'vitest'
import { PerspectiveCamera, Sphere, Vector3 } from 'three'
import { SceneDoc } from '../src/doc/index'
import { besideOthers, findNode, frameBox, frameDistance } from '../src/view/pick'

describe('framing', () => {
  test('a light or a camera is framed at its place', async () => {
    const doc = SceneDoc.create()
    await doc.apply([
      { op: 'add', id: 'cube', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', id: 'sun', node: { kind: 'light', light: 'directional', position: [2, 4, 3] } },
      {
        op: 'add',
        id: 'cam',
        node: { kind: 'camera', camera: 'perspective', position: [0, 1.6, 5] },
      },
    ])
    const sun = findNode(doc.root, 'sun')!
    const box = frameBox([sun], doc.root)
    expect(box.isEmpty()).toBe(false)
    expect(box.getCenter(new Vector3()).toArray()).toEqual([2, 4, 3])
    const cam = frameBox([findNode(doc.root, 'cam')!], doc.root)
    expect(cam.getCenter(new Vector3()).toArray()).toEqual([0, 1.6, 5])
    // a mesh keeps its own box; the whole scene of lights alone stays empty
    const cube = frameBox([findNode(doc.root, 'cube')!], doc.root)
    expect(cube.max.toArray()).toEqual([0.5, 1, 0.5])
    const lightsOnly = SceneDoc.create()
    await lightsOnly.apply([
      { op: 'add', node: { kind: 'light', light: 'point', position: [1, 2, 3] } },
    ])
    expect(frameBox([lightsOnly.root], lightsOnly.root).isEmpty()).toBe(true)
  })

  test('a new object inside others goes beside them, right of every one it meets', async () => {
    const doc = SceneDoc.create()
    const box = (id: string, position?: [number, number, number]) => ({
      op: 'add' as const,
      id,
      node: {
        kind: 'primitive' as const,
        shape: 'box' as const,
        ...(position ? { position } : {}),
      },
    })
    await doc.apply([box('new')])
    const place = () => besideOthers(findNode(doc.root, 'new')!, doc.root)
    expect(place()).toBeNull()
    await doc.apply([
      { op: 'add', id: 'floor', node: { kind: 'primitive', shape: 'plane' } },
      { op: 'add', id: 'sun', node: { kind: 'light', light: 'point' } },
      box('far', [5, 0, 0]),
      box('touching', [1, 0, 0]),
      // a thick floor, its top at the ground
      {
        op: 'add',
        id: 'slab',
        node: { kind: 'primitive', shape: 'box', position: [0, -1, 0], scale: [20, 1, 20] },
      },
    ])
    // on two floors, by a light, touching one and away from another: it stays
    expect(place()).toBeNull()
    await doc.apply([box('old'), box('next', [1.2, 0, 0])])
    expect(place()).toBeCloseTo(2.3)
  })

  for (const aspect of [16 / 9, 1, 390 / 600])
    test(`a framed object keeps room to the canvas edge (aspect ${aspect.toFixed(2)})`, () => {
      const sphere = new Sphere(new Vector3(0, 0.5, 0), 0.87)
      const camera = new PerspectiveCamera(45, aspect, 0.01, 100)
      const direction = new Vector3(1, 0.7, 1.2).normalize()
      const distance = frameDistance(sphere.radius, camera.fov, aspect)
      camera.position.copy(sphere.center).addScaledVector(direction, distance)
      camera.lookAt(sphere.center)
      camera.updateMatrixWorld(true)
      // the sphere's outline seen from the camera stays well inside the frame
      const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
      const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
      for (const side of [right, right.clone().negate(), up, up.clone().negate()]) {
        const p = sphere.center.clone().addScaledVector(side, sphere.radius).project(camera)
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(0.85)
      }
      // and not tiny: about 3.4 radii away on a wide canvas
      if (aspect > 1) expect(distance / sphere.radius).toBeCloseTo(3.4, 1)
    })
})
