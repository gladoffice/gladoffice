// SPDX-License-Identifier: Apache-2.0
// The picture's camera for a scene without one (docs/spec/scene3d.md, Render picture).
import { describe, expect, it } from 'vitest'
import { Box3, BoxGeometry, Mesh, Scene, Vector3 } from 'three'
import { renderCamera, sceneSphere } from '../src/render/stage'

describe('the framing of a scene without a camera', () => {
  for (const aspect of [4 / 3, 1, 9 / 16])
    it(`keeps the whole scene inside the picture with a margin (aspect ${aspect.toFixed(2)})`, () => {
      const scene = new Scene()
      const cube = new Mesh(new BoxGeometry(1, 1, 1))
      cube.position.y = 0.5
      scene.add(cube)
      scene.updateMatrixWorld(true)
      const camera = renderCamera(null, sceneSphere(scene), aspect)
      const box = new Box3().setFromObject(cube)
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z]) {
            const p = new Vector3(x, y, z).project(camera)
            expect(Math.abs(p.x)).toBeLessThan(0.95)
            expect(Math.abs(p.y)).toBeLessThan(0.95)
          }
    })
})
