// SPDX-License-Identifier: Apache-2.0
// Spinning groups in recipes (docs/spec/scene3d.md, Parametric objects › Spinning groups):
// the check, the build that keeps them apart at their pivot, the Player's angle at a time,
// and the windmill as one node.
import { describe, expect, it } from 'vitest'
import { Box3, Euler, Vector3, type Object3D } from 'three'
import { Player } from '../src/anim/index'
import { openModelClip } from '../src/embed/clip'
import { modelMoves } from '../src/embed/glb'
import { SceneDoc } from '../src/doc/index'
import { buildRecipe, validateRecipe, type Recipe } from '../src/recipe'
import { loadGalleryRecipe } from '../src/recipe/gallery'
import { meshes } from './recipe-helpers'

const FAN: Recipe = {
  name: 'Fan',
  params: [
    { id: 'height', label: 'Height', value: 2, min: 1, max: 4 },
    { id: 'speed', label: 'Speed', value: 30, min: 0, max: 120 },
  ],
  materials: { body: { color: '#888888' }, blade: { color: '#ffffff' } },
  parts: [
    {
      shape: 'cylinder',
      radius: 0.1,
      height: 'height',
      position: [0, 'height / 2', 0],
      material: 'body',
    },
    {
      name: 'Blades',
      position: [0, 'height', 0.1],
      spin: { axis: 'z', rpm: 'speed' },
      group: [
        { shape: 'box', size: [1, 0.1, 0.02], material: 'blade' },
        { shape: 'sphere', radius: 0.08, material: 'body' },
      ],
    },
  ],
}

const spun = (root: Object3D) => {
  const out: Object3D[] = []
  root.traverse((o) => {
    if (o.userData.gdSpin) out.push(o)
  })
  return out
}

describe('spinning groups', () => {
  it('a spin is checked: a top-level group, an axis and an rpm', () => {
    expect(validateRecipe(FAN)).toEqual([])
    const fan = (spin: unknown, at: 'top' | 'inner' | 'shape' = 'top') => {
      const blades = { group: [{ shape: 'box', size: [1, 0.1, 0.02] }], spin }
      const parts =
        at === 'top'
          ? [blades]
          : at === 'inner'
            ? [{ group: [blades] }]
            : [{ shape: 'box', size: [1, 1, 1], spin }]
      return validateRecipe({ name: 'F', parts } as unknown as Recipe).map((i) => i.path)
    }
    expect(fan({ axis: 'w', rpm: 10 })).toEqual(['parts[0].spin.axis'])
    expect(fan({ axis: 'y' })).toEqual(['parts[0].spin.rpm'])
    expect(fan({ axis: 'y', rpm: 'nope' })).toEqual(['parts[0].spin.rpm'])
    expect(fan({ axis: 'y', rpm: 10, fast: true })).toEqual(['parts[0].spin.fast'])
    expect(fan({ axis: 'y', rpm: 10 }, 'inner')).toEqual(['parts[0].group[0].spin'])
    expect(fan({ axis: 'y', rpm: 10 }, 'shape')).toEqual(['parts[0].spin'])
  })

  it('a spinning group is built as its own object at its pivot', async () => {
    const built = await buildRecipe(FAN, { height: 3 })
    const [blades, ...more] = spun(built)
    expect(more).toEqual([])
    expect(blades!.name).toBe('Blades')
    expect(blades!.parent).toBe(built)
    // the pivot is the group's position, which follows the height
    expect(blades!.position.toArray()).toEqual([0, 3, 0.1])
    expect(blades!.userData.gdSpin).toMatchObject({ axis: 'z', rpm: 30 })
    // one mesh per material inside it, centred on the pivot; the body is merged as before
    expect(meshes(blades!).map((m) => m.name)).toEqual(['blade', 'body'])
    built.updateMatrixWorld(true)
    const box = new Box3().setFromObject(meshes(blades!)[0]!)
    expect(
      box
        .getCenter(new Vector3())
        .toArray()
        .map((v) => Math.round(v * 1e6) / 1e6),
    ).toEqual([0, 3, 0.1])
    expect(built.children.filter((c) => !c.userData.gdSpin).map((c) => c.name)).toEqual(['body'])
    // without a spin the recipe builds as it always did
    const still = await buildRecipe({
      ...FAN,
      parts: [FAN.parts[0]!, { ...FAN.parts[1]!, spin: undefined }],
    })
    expect(spun(still)).toEqual([])
  })

  it('the Player turns a spinning group by the timeline time', async () => {
    const doc = SceneDoc.create()
    await doc.apply([
      { op: 'add', id: 'f', node: { kind: 'recipe', recipe: FAN, params: { speed: 30 } } },
      { op: 'duration', seconds: 4 },
    ])
    const blades = () => spun(doc.node('f')!)[0]!
    const angle = () => new Euler().setFromQuaternion(blades().quaternion, 'XYZ').z
    const player = new Player(doc)
    // 30 rpm over a 4 s loop: two whole turns, so 180 degrees a second
    player.seek(0)
    expect(angle()).toBeCloseTo(0, 6)
    player.seek(0.5)
    expect(angle()).toBeCloseTo(Math.PI / 2, 6)
    player.seek(1.5)
    expect(angle()).toBeCloseTo(-Math.PI / 2, 6)
    // the same at every seek, in any order, with no keys
    player.seek(0.5)
    expect(angle()).toBeCloseTo(Math.PI / 2, 6)
    expect(doc.describeAnimation().tracks).toEqual([])
    // a speed that is not whole turns per loop is rounded: 20 rpm over 4 s is 1.33, so 1
    await doc.apply([{ op: 'set', id: 'f', params: { speed: 20 } }])
    player.seek(1)
    expect(angle()).toBeCloseTo(Math.PI / 2, 6)
    // at rest when it does not turn
    await doc.apply([{ op: 'set', id: 'f', params: { speed: 0 } }])
    player.seek(1)
    expect(angle()).toBeCloseTo(0, 6)
    player.dispose()
  })

  it('the windmill is one node whose rotor follows the hub height and turns', async () => {
    const recipe = await loadGalleryRecipe('windmill')
    const speed = recipe.params?.find((p) => p.id === 'speed')
    expect(speed).toMatchObject({ value: 12, min: -30, max: 30 })
    const doc = SceneDoc.create()
    await doc.apply([
      { op: 'add', id: 'w', node: { kind: 'recipe', recipe, params: { height: 9 } } },
    ])
    const rotor = () => spun(doc.node('w')!)
    expect(rotor().map((o) => o.name)).toEqual(['Rotor'])
    const hub = () => rotor()[0]!.getWorldPosition(new Vector3())
    expect(hub().y).toBeCloseTo(9, 6)
    await doc.apply([{ op: 'set', id: 'w', params: { height: 12 } }])
    expect(hub().y).toBeCloseTo(12, 6)
    const player = new Player(doc)
    const before = rotor()[0]!.quaternion.clone()
    player.seek(0.3)
    expect(rotor()[0]!.quaternion.angleTo(before)).toBeGreaterThan(0.01)
    // turning about its own axis: the hub stays where it is
    expect(hub().y).toBeCloseTo(12, 6)
    // a negative speed turns the sails the other way
    const turned = (speed: number) =>
      doc.apply([{ op: 'set', id: 'w', params: { speed } }]).then(() => {
        player.seek(0.3)
        return new Euler().setFromQuaternion(rotor()[0]!.quaternion, 'XYZ').z
      })
    const forward = await turned(12)
    const back = await turned(-12)
    expect(forward).toBeGreaterThan(0.01)
    expect(back).toBeCloseTo(-forward, 6)
    player.dispose()
    // the rest pose survives a save and opens as one adjustable node
    const again = await SceneDoc.open(await doc.save(), 'mill.glb')
    expect(again.describe()).toHaveLength(1)
    expect(spun(again.node('w')!).map((o) => o.name)).toEqual(['Rotor'])
  })

  it('a video counts a spinning windmill as moving and loops it over the scene', async () => {
    const recipe = await loadGalleryRecipe('windmill')
    const doc = SceneDoc.create()
    await doc.apply([{ op: 'add', id: 'w', node: { kind: 'recipe', recipe } }])
    const glb = await doc.save()
    // no keys and no clips: the spin alone makes it move
    expect(doc.describeAnimation().tracks).toEqual([])
    expect(modelMoves(glb)).toBe(true)
    const still = SceneDoc.create()
    await still.apply([
      { op: 'add', id: 't', node: { kind: 'recipe', recipe: await loadGalleryRecipe('table') } },
    ])
    expect(modelMoves(await still.save())).toBe(false)
    // at a speed of 0 the sails stand still: a video shows the poster
    const calm = SceneDoc.create()
    await calm.apply([
      { op: 'add', id: 'w', node: { kind: 'recipe', recipe, params: { speed: 0 } } },
    ])
    expect(modelMoves(await calm.save())).toBe(false)

    // the video's clip loops over the scene and turns the sails
    const clip = await openModelClip(
      {
        glb,
        camera: { azimuth: 30, elevation: 10, distance: 30, fov: 45, target: [0, 5, 0] },
        width: 160,
        height: 90,
      },
      {
        stage: (options) => ({
          canvas: { width: 160, height: 90 } as unknown as OffscreenCanvas,
          options,
          draw: () => () => undefined,
          dispose: () => undefined,
        }),
        canvas: (width, height) =>
          ({ width, height, getContext: () => null }) as unknown as OffscreenCanvas,
      },
    )
    expect(clip.loop).toBe(5)
    const rotorAt = (t: number) => spun(clip.pose(t).root)[0]!.quaternion.clone()
    expect(rotorAt(1).angleTo(rotorAt(0))).toBeGreaterThan(0.1)
    expect(rotorAt(5).angleTo(rotorAt(0))).toBeCloseTo(0, 6)
    clip.dispose()
  })
})
