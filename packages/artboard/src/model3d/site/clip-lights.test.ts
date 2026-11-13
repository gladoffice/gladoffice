// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video's 3D clip on an exported page is lit and shown as the video's preview and MP4
// show it (docs/spec/video.md, 12).
import { describe, expect, it, vi } from 'vitest'
import {
  BoxGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
} from 'three'
import { neutralRig, sceneSphere } from '@gladoffice/scene3d-core/view/rig'
import { clipLights, coverPoster } from './clip-lights'

const cube = () => {
  const root = new Group()
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
  mesh.position.set(0, 0.5, 0)
  root.add(mesh)
  return { root, mesh }
}

const camera = () => {
  const c = new PerspectiveCamera(40, 16 / 9, 0.1, 100)
  c.position.set(3, 2, 4)
  c.lookAt(0, 0.5, 0)
  c.updateMatrixWorld()
  return c
}

/** what a light gives the picture */
const look = (l: HemisphereLight | DirectionalLight) =>
  (l as HemisphereLight).isHemisphereLight
    ? {
        kind: 'sky',
        color: (l as HemisphereLight).color.getHex(),
        ground: (l as HemisphereLight).groundColor.getHex(),
        intensity: l.intensity,
      }
    : {
        kind: 'key',
        color: l.color.getHex(),
        intensity: l.intensity,
        position: l.position.toArray().map((n) => +n.toFixed(6)),
        target: (l as DirectionalLight).target.position.toArray(),
        castShadow: l.castShadow,
        map: (l as DirectionalLight).shadow.mapSize.toArray(),
        radius: (l as DirectionalLight).shadow.radius,
        bias: (l as DirectionalLight).shadow.bias,
        normalBias: (l as DirectionalLight).shadow.normalBias,
        box: ['left', 'right', 'top', 'bottom', 'near', 'far'].map(
          (k) =>
            +((l as DirectionalLight).shadow.camera as never as Record<string, number>)[k]!.toFixed(
              6,
            ),
        ),
      }

describe("a 3D clip's look on an exported page", () => {
  it("the clip's lights are core's stage lights for the same frame", () => {
    // no light of its own: core's neutral rig, placed for the frame's camera, every mesh shadowed
    const { root, mesh } = cube()
    const scene = new Scene()
    scene.add(root)
    const lights = clipLights(root, scene)
    // the rig is in the scene it lights
    expect(lights.rig.every((l) => scene.children.includes(l))).toBe(true)
    expect(lights.rig).toHaveLength(2)
    const view = camera()
    lights.update(view)
    const core = neutralRig(view, sceneSphere(root))
    expect(lights.rig.map((l) => look(l as never))).toEqual(core.map((l) => look(l)))
    expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, true])
    // a turned camera moves the key light with it, as each frame of the MP4
    view.position.set(-4, 2, 3)
    view.lookAt(0, 0.5, 0)
    view.updateMatrixWorld()
    lights.update(view)
    expect(look(lights.rig[1] as never)).toEqual(look(neutralRig(view, sceneSphere(root))[1]))

    // the GLB's own light: no rig; a light the 3D editor set to cast has its shadow fitted
    const lit = cube()
    const sun = new DirectionalLight(0xffffff, 2)
    sun.position.set(2, 4, 3)
    sun.userData.gd = { castShadow: true }
    lit.root.add(sun)
    // nothing is added for a GLB with its own lights: three refuses an empty add with an error
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const litScene = new Scene()
    litScene.add(lit.root)
    const own = clipLights(lit.root, litScene)
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
    expect(litScene.children).toEqual([lit.root])
    own.update(camera())
    expect(own.rig).toEqual([])
    expect(sun.castShadow).toBe(true)
    expect(sun.shadow.normalBias).toBeGreaterThan(0)
  })

  it('a model without a poster hides its stand-in while it is drawn', () => {
    const box = document.createElement('div')
    box.innerHTML = '<div class="artboard-media-icon" data-model3d-standin></div>'
    const standIn = box.querySelector<HTMLElement>('[data-model3d-standin]')!
    coverPoster(box, true)
    expect(standIn.style.opacity).toBe('0')
    coverPoster(box, false)
    expect(standIn.style.opacity).toBe('')
    // a poster picture is covered the same way
    const poster = document.createElement('div')
    poster.innerHTML = '<img src="data:image/png;base64,AA==" alt="">'
    coverPoster(poster, true)
    expect(poster.querySelector('img')!.style.opacity).toBe('0')
  })
})
