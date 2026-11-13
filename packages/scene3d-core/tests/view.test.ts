// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { describe, expect, test, vi } from 'vitest'
import { BoxGeometry, Mesh, Object3D, PerspectiveCamera } from 'three'
import { SceneDoc } from '../src/doc/index'
import { findNode, nodeIdOf, pickAt, selectionChange } from '../src/view/pick'

const camera = () => {
  const c = new PerspectiveCamera(50, 1, 0.1, 100)
  c.position.set(0, 0.5, 10)
  c.lookAt(0, 0.5, 0)
  c.updateMatrixWorld()
  return c
}

/** the canvas point (100 × 100) of a world point seen by `c` */
const at = (c: PerspectiveCamera, x: number, y: number, z: number) => {
  const p = new Mesh().position.set(x, y, z).project(c)
  return [((p.x + 1) / 2) * 100, ((1 - p.y) / 2) * 100] as const
}

describe('the view', () => {
  test('picking gives the nearest shown node under a point, a part giving its model', async () => {
    const doc = SceneDoc.create()
    await doc.apply([
      { op: 'add', id: 'left', node: { kind: 'primitive', shape: 'box', position: [-2, 0, 0] } },
      { op: 'add', id: 'g', node: { kind: 'group' } },
      {
        op: 'add',
        id: 'front',
        parent: 'g',
        node: { kind: 'primitive', shape: 'box', position: [2, 0, 2] },
      },
      { op: 'add', id: 'back', node: { kind: 'primitive', shape: 'box', position: [2, 0, -2] } },
    ])
    doc.root.updateMatrixWorld(true)
    const c = camera()
    const pick = (x: number, y: number, z: number) =>
      pickAt(c, [doc.root], ...at(c, x, y, z), 100, 100)
    expect(pick(-2, 0.5, 0)).toBe('left')
    // the nearer of two along the ray, and the node inside its group
    expect(pick(2, 0.5, 2)).toBe('front')
    expect(pick(0, 5, 0)).toBeNull()
    await doc.apply([{ op: 'visible', id: 'g', visible: false }])
    expect(pickAt(c, [doc.root], ...at(c, 2, 0.5, -2), 100, 100)).toBe('back')
    expect(pickAt(c, [doc.root], 50, 50, 0, 0)).toBeNull()
    // a part of a model, and a helper drawn for a light, stand for their node
    const part = new Mesh(new BoxGeometry())
    const model = new Object3D()
    model.userData.gd = { id: 'm', kind: 'model' }
    model.add(new Object3D().add(part))
    expect(nodeIdOf(part)).toBe('m')
    const helper = new Object3D()
    helper.userData.gdHelperFor = 'sun'
    expect(nodeIdOf(new Object3D().add(helper).children[0]!)).toBe('sun')
    expect(findNode(doc.root, 'front')?.parent).toBe(findNode(doc.root, 'g'))
  })

  test('selection adds and removes each node once', () => {
    expect(selectionChange([], ['a', 'b', 'a'])).toEqual({
      ids: ['a', 'b'],
      add: ['a', 'b'],
      remove: [],
    })
    expect(selectionChange(['a', 'b'], ['b', 'c'])).toEqual({
      ids: ['b', 'c'],
      add: ['c'],
      remove: ['a'],
    })
    expect(selectionChange(['a'], [])).toEqual({ ids: [], add: [], remove: ['a'] })
  })

  test('the view loads the gizmo only on use and never imports the document', () => {
    const source = (name: string) =>
      readFileSync(new URL(`../src/view/${name}`, import.meta.url), 'utf8')
    const imports = (text: string) =>
      [...text.matchAll(/^import (?!type )[^;]*?from '([^']+)'/gms)].map((m) => m[1])
    for (const name of ['index.ts', 'scene-view.ts', 'pick.ts']) {
      const found = imports(source(name))
      expect(
        found.filter((path) => /gizmo|TransformControls|\/doc\/|\/recipe|\/render/.test(path!)),
        name,
      ).toEqual([])
    }
    expect(source('scene-view.ts')).toContain("import('./gizmo')")
  })
})

describe('ground centre', () => {
  test("the view's centre on the ground is where the centre ray meets y = 0", async () => {
    const { Vector3 } = await import('three')
    const { groundCenterOf } = await import('../src/view/pick')
    const camera = new PerspectiveCamera(45, 1, 0.1, 100)
    camera.position.set(4, 4, 4)
    camera.lookAt(1, 0, 1)
    const [x, y, z] = groundCenterOf(camera, new Vector3(9, 9, 9))
    expect(x).toBeCloseTo(1)
    expect(y).toBe(0)
    expect(z).toBeCloseTo(1)
    // looking level: the point under the orbit target, else under the camera
    camera.position.set(2, 1, 5)
    camera.lookAt(2, 1, 0)
    expect(groundCenterOf(camera, new Vector3(3, 2, -1))).toEqual([3, 0, -1])
    expect(groundCenterOf(camera)).toEqual([2, 0, 5])
  })
})

describe('shadows', () => {
  test('a shadow meets its object without speckle or a gap: blur radius and biases', async () => {
    const { DirectionalLight, Sphere, Vector3 } = await import('three')
    const { RIG, shadowFit } = await import('../src/view/rig')
    const light = new DirectionalLight()
    light.position.set(2, 4, 3)
    light.updateMatrixWorld()
    const sphere = new Sphere(new Vector3(), 4)
    const { shadow } = shadowFit(light, sphere)
    // three's PCF samples five noise-rotated taps: a wide radius speckles the contact edge
    expect(shadow.radius).toBeGreaterThanOrEqual(1)
    expect(shadow.radius).toBeLessThanOrEqual(2)
    // the normal bias is a texel or two of the map, so no acne and no peter-panning
    const texel = (2 * sphere.radius) / RIG.shadowMap
    expect(shadow.normalBias).toBeGreaterThanOrEqual(texel)
    expect(shadow.normalBias).toBeLessThanOrEqual(4 * texel)
    expect(shadow.bias).toBeLessThan(0)
    expect(shadow.bias).toBeGreaterThan(-0.002)
  })

  test("every casting light is fitted to the scene: the rig's map, biases, near and far", async () => {
    const { DirectionalLight, PointLight, SpotLight, Sphere, Vector3 } = await import('three')
    const { RIG, fitShadow, shadowFit } = await import('../src/view/rig')
    const sphere = new Sphere(new Vector3(0, 1, 0), 4)
    const at = <L extends import('three').Light>(light: L, x: number, y: number, z: number) => {
      light.position.set(x, y, z)
      light.updateMatrixWorld()
      return light
    }
    const sun = at(new DirectionalLight(), 10, 20, 10)
    const spot = at(new SpotLight(), 0, 12, 0)
    const lamp = at(new PointLight(), 1, 3, 1)
    for (const [light, size] of [
      [sun, RIG.shadowMap],
      [spot, RIG.shadowMap],
      [lamp, RIG.shadowMap / 2],
    ] as const) {
      const fit = shadowFit(light, sphere)
      const distance = light.position.distanceTo(sphere.center)
      expect(fit.mapSize, light.type).toBe(size)
      expect(fit.shadow.bias, light.type).toBe(-0.0005)
      expect(fit.shadow.normalBias, light.type).toBeCloseTo(4 / 400)
      expect(fit.shadow.radius, light.type).toBe(RIG.shadowRadius)
      // the whole scene lies between near and far, seen from the light
      expect(fit.camera.near, light.type).toBeGreaterThan(0)
      expect(fit.camera.near, light.type).toBeLessThanOrEqual(Math.max(0.01, distance - 4))
      expect(fit.camera.far, light.type).toBeGreaterThanOrEqual(distance + 4)
    }
    // only the directional light's camera is a box, around the scene
    expect(shadowFit(sun, sphere).camera).toMatchObject({ left: -4, right: 4, top: 4, bottom: -4 })
    expect(shadowFit(spot, sphere).camera).not.toHaveProperty('left')
    // a light inside the scene still sees what is next to it
    expect(shadowFit(lamp, sphere).camera.near).toBeLessThanOrEqual(0.05)

    // applied: a light's 512-texel default map grows to the fitted size, its old map let go
    const disposed = vi.fn()
    spot.shadow.map = { dispose: disposed } as never
    const undo = fitShadow(spot, sphere)
    expect(spot.shadow.mapSize.x).toBe(RIG.shadowMap)
    expect(spot.shadow.mapSize.y).toBe(RIG.shadowMap)
    expect(spot.shadow.map).toBeNull()
    expect(disposed).toHaveBeenCalledOnce()
    expect(spot.shadow.normalBias).toBeCloseTo(0.01)
    expect(spot.shadow.camera.far).toBeGreaterThanOrEqual(12 + 4)
    // and put back as it was (a render leaves the document unchanged)
    undo()
    expect(spot.shadow.mapSize.x).toBe(512)
    expect(spot.shadow.normalBias).toBe(0)
    // an unchanged size keeps its map
    fitShadow(spot, sphere)
    const map = { dispose: vi.fn() }
    spot.shadow.map = map as never
    fitShadow(spot, sphere)
    expect(spot.shadow.map).toBe(map)
  })

  test('a glass pane lets the sun through and an opaque pane casts', async () => {
    const { BoxGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial } = await import('three')
    const { castsMeshShadow } = await import('../src/view/rig')
    const pane = (material: import('three').Material | import('three').Material[]) =>
      new Mesh(new BoxGeometry(1, 1, 0.02), material)
    const glass = new MeshStandardMaterial({ transparent: true, opacity: 0.25 })
    expect(castsMeshShadow(pane(glass))).toBe(false)
    expect(castsMeshShadow(pane(new MeshPhysicalMaterial({ transmission: 1 })))).toBe(false)
    // opaque, or only slightly see-through, or opacity without transparency: a shadow
    expect(castsMeshShadow(pane(new MeshStandardMaterial()))).toBe(true)
    expect(
      castsMeshShadow(pane(new MeshStandardMaterial({ transparent: true, opacity: 0.8 }))),
    ).toBe(true)
    expect(castsMeshShadow(pane(new MeshStandardMaterial({ opacity: 0.2 })))).toBe(true)
    // a window frame with its glass in one mesh still casts the frame's shadow
    expect(castsMeshShadow(pane([new MeshStandardMaterial(), glass]))).toBe(true)
  })
})
