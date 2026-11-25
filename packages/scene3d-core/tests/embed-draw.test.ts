// SPDX-License-Identifier: Apache-2.0
// A poster drawn through a model matrix (docs/spec/scene3d-embed.md, The element): the render
// adds its neutral rig to the root it is given, so the matrix must not move the lights.
import { BoxGeometry, Matrix4, Mesh, MeshStandardMaterial, Vector3, type Light } from 'three'
import { describe, expect, it } from 'vitest'
import { posedRoot, threeCamera } from '../src/embed/draw'
import { sceneSphere, stageLights } from '../src/render/stage'

describe('a poster through a model matrix', () => {
  it('a still and the live view of the same pose are lit alike: the rig stands in the scene, not in the model', () => {
    // a model moved 10 m in front of a camera at the origin, scaled by 3 and turned
    const matrix = new Matrix4()
      .makeTranslation(2, -1, -10)
      .multiply(new Matrix4().makeRotationY(Math.PI / 3))
      .multiply(new Matrix4().makeScale(3, 3, 3))
      .toArray()
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
    const root = posedRoot(mesh, matrix)
    root.updateMatrixWorld(true)
    const camera = threeCamera(
      { azimuth: 0, elevation: 0, distance: 10, fov: 30, target: [0, 0, -10] },
      16 / 9,
    )
    const sphere = sceneSphere(root)
    expect(sphere.center.z).toBeCloseTo(-10, 3)
    const lights = stageLights(root, {}, camera, sphere)
    for (const light of lights) root.add(light)
    root.updateMatrixWorld(true)
    const world = (light: Light) => light.getWorldPosition(new Vector3())
    const [sky, key] = lights as [Light, Light & { target: { position: Vector3 } }]
    // the sky light's up is the scene's up, as in the live view
    expect(world(sky).normalize().y).toBeCloseTo(1, 6)
    // the key light shines from the camera's side of the model onto its centre
    expect(world(key).z).toBeGreaterThan(sphere.center.z)
    expect(world(key).distanceTo(sphere.center)).toBeCloseTo(sphere.radius * 3, 3)
  })
})
