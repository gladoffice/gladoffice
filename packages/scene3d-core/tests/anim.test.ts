// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import {
  AnimationMixer,
  Euler,
  MathUtils,
  Quaternion,
  Vector3,
  type Bone,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type PerspectiveCamera,
  type PointLight,
  type SkinnedMesh,
} from 'three'
import { Player } from '../src/anim/index'
import { gltfJson } from '../src/io/gltf'
import { loadModel } from '../src/io/load'
import { SceneDoc, SceneOpError, type SceneOp } from '../src/doc/index'
import { animatedModel, twoClipArm } from './anim-helpers'

/** the Y angle of a node, degrees */
const yaw = (o: Object3D) => MathUtils.radToDeg(new Euler().setFromQuaternion(o.quaternion).y)
/** the Z angle of a bone, degrees */
const roll = (o: Object3D) => MathUtils.radToDeg(new Euler().setFromQuaternion(o.quaternion).z)
const anim = (doc: SceneDoc) => JSON.parse(JSON.stringify(doc.describeAnimation())) as unknown

async function boxDoc() {
  const doc = SceneDoc.create()
  await doc.apply([{ op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } }])
  return doc
}

/** the model of `animatedModel()` added as the node `m` */
async function modelDoc() {
  const doc = SceneDoc.create()
  const asset = await doc.addAsset(await animatedModel(), 'arm.glb')
  await doc.apply([{ op: 'add', id: 'm', node: { kind: 'model', asset } }])
  return doc
}

describe('animation', () => {
  test('a key at the playhead is one undo step and reads back at that time', async () => {
    const doc = await boxDoc()
    const player = new Player(doc)
    await doc.apply([{ op: 'key', id: 'b', property: 'position', time: 0 }])
    player.seek(1.5)
    await doc.apply([
      { op: 'key', id: 'b', property: 'position', time: player.time, value: [3, 0, 0] },
    ])
    expect(doc.describeAnimation().tracks).toEqual([
      {
        id: 'b',
        property: 'position',
        keys: [
          { time: 0, value: [0, 0, 0], ease: 'linear' },
          { time: 1.5, value: [3, 0, 0], ease: 'linear' },
        ],
      },
    ])
    player.seek(1.5)
    expect(doc.node('b')!.position.toArray()).toEqual([3, 0, 0])
    player.seek(0.75)
    expect(doc.node('b')!.position.x).toBeCloseTo(1.5, 5)
    expect(doc.undo()).toBe(true)
    expect(doc.describeAnimation().tracks[0]!.keys).toHaveLength(1)
    expect(doc.redo()).toBe(true)
    expect(doc.describeAnimation().tracks[0]!.keys).toHaveLength(2)
    player.dispose()
  })

  test('seek poses position, rotation, scale and visibility between keys by their interpolation', async () => {
    const doc = await boxDoc()
    await doc.apply([
      { op: 'add', id: 's', node: { kind: 'primitive', shape: 'sphere' } },
      { op: 'key', id: 'b', property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'b', property: 'position', time: 2, value: [2, 0, 0] },
      { op: 'key', id: 'b', property: 'rotation', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'b', property: 'rotation', time: 2, value: [0, 90, 0] },
      { op: 'key', id: 'b', property: 'scale', time: 0, value: [1, 1, 1], ease: 'step' },
      { op: 'key', id: 'b', property: 'scale', time: 1, value: [2, 2, 2] },
      { op: 'key', id: 'b', property: 'visible', time: 0, value: true },
      { op: 'key', id: 'b', property: 'visible', time: 1, value: false },
      // smooth: a cubic with flat ends, so a quarter of the way it has gone 0.15625
      { op: 'key', id: 's', property: 'position', time: 0, value: [0, 0, 0], ease: 'smooth' },
      { op: 'key', id: 's', property: 'position', time: 2, value: [0, 2, 0] },
    ])
    const player = new Player(doc)
    const b = doc.node('b')!
    const s = doc.node('s')!
    player.seek(0.5)
    expect(b.position.x).toBeCloseTo(0.5, 5)
    expect(yaw(b)).toBeCloseTo(22.5, 3)
    expect(b.scale.toArray()).toEqual([1, 1, 1])
    expect(b.visible).toBe(true)
    expect(s.position.y).toBeCloseTo(2 * 0.15625, 5)
    player.seek(1)
    expect(b.position.x).toBeCloseTo(1, 5)
    expect(yaw(b)).toBeCloseTo(45, 3)
    expect(b.scale.toArray()).toEqual([2, 2, 2])
    expect(b.visible).toBe(false)
    expect(s.position.y).toBeCloseTo(1, 5)
    player.seek(1.5)
    expect(s.position.y).toBeCloseTo(2 * (1 - 0.15625), 5)
    // past the last key the last value holds
    player.seek(4)
    expect(b.position.x).toBeCloseTo(2, 5)
    const quarter = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    expect(MathUtils.radToDeg(b.quaternion.angleTo(quarter))).toBeCloseTo(0, 1)
    // a visible key is always a step
    expect(
      doc.describeAnimation().tracks.find((t) => t.property === 'visible')!.keys[0]!.ease,
    ).toBe('step')
  })

  test('seek gives the exact pose of every frame at 30 fps, in any order', async () => {
    const doc = await boxDoc()
    await doc.apply([
      { op: 'key', id: 'b', property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'b', property: 'position', time: 3, value: [3, 0, 0] },
    ])
    const player = new Player(doc)
    const fps = doc.describeAnimation().fps
    expect(fps).toBe(30)
    const frames = Array.from({ length: 3 * fps + 1 }, (_, n) => n)
    const pose = (n: number) => {
      player.seek(n / fps)
      return doc.node('b')!.position.x
    }
    const forward = frames.map(pose)
    frames.forEach((n) => expect(forward[n]).toBeCloseTo(n / fps, 5))
    const shuffled = [...frames].sort((x, y) => ((x * 37) % 91) - ((y * 37) % 91))
    for (const n of shuffled) expect(pose(n)).toBe(forward[n])
  })

  test('removing the last key removes the track', async () => {
    const doc = await boxDoc()
    await doc.apply([
      { op: 'key', id: 'b', property: 'scale', time: 0 },
      { op: 'key', id: 'b', property: 'scale', time: 1, value: [2, 2, 2] },
    ])
    await doc.apply([{ op: 'unkey', id: 'b', property: 'scale', time: 0 }])
    expect(doc.describeAnimation().tracks).toHaveLength(1)
    await doc.apply([{ op: 'unkey', id: 'b', property: 'scale', time: 1 }])
    expect(doc.describeAnimation().tracks).toEqual([])
    await expect(doc.apply([{ op: 'unkey', id: 'b', property: 'scale', time: 1 }])).rejects.toThrow(
      /has no keys of scale/,
    )
    doc.undo()
    expect(doc.describeAnimation().tracks[0]!.keys).toEqual([
      { time: 1, value: [2, 2, 2], ease: 'linear' },
    ])
  })

  test("a model's skinned and morph clips play and are kept on save", async () => {
    const doc = await modelDoc()
    const info = doc.describeAnimation()
    expect(info.clips.map((c) => [c.id, c.name, c.model, c.playing])).toEqual([
      ['scene', 'Scene', null, true],
      ['c1', 'Wave', 'm', true],
      ['c2', 'Grow', 'm', false],
    ])
    expect(info.clips[1]!.duration).toBeCloseTo(1, 5)
    expect(doc.describe()[0]!.clips).toEqual(['c1', 'c2'])
    expect(doc.keyable('m')).toContain('morph:grow')
    await doc.apply([{ op: 'clip', clip: 'c2', playing: true }])

    /** the elbow's angle and the morph weight at `time` */
    const pose = (d: SceneDoc, time: number) => {
      const player = new Player(d)
      player.seek(time)
      const model = d.node('m')!
      const elbow = model.getObjectByName('Elbow') as Bone
      const blob = model.getObjectByName('Blob') as Mesh
      // the skinned mesh is bound to this copy's bones
      let skinned: SkinnedMesh | undefined
      model.traverse((o) => {
        if ((o as SkinnedMesh).isSkinnedMesh) skinned = o as SkinnedMesh
      })
      expect(skinned!.skeleton.bones).toContain(elbow)
      const out = [roll(elbow), blob.morphTargetInfluences![0]!]
      player.dispose()
      return out
    }
    const check = (d: SceneDoc) => {
      const [angle, weight] = pose(d, 0.5)
      expect(angle).toBeCloseTo(45, 2)
      expect(weight).toBeCloseTo(0.25, 5)
      const [late, full] = pose(d, 2.5)
      // Wave loops (2.5 s is half way again); Grow ends at 2 s and loops too
      expect(late).toBeCloseTo(45, 2)
      expect(full).toBeCloseTo(0.25, 5)
    }
    check(doc)
    const once = await SceneDoc.open(await doc.save(), 'scene.glb')
    expect(once.describeAnimation().clips).toEqual(doc.describeAnimation().clips)
    check(once)
    const twice = await SceneDoc.open(await once.save(), 'scene.glb')
    expect(twice.describeAnimation().clips).toEqual(doc.describeAnimation().clips)
    check(twice)
    // a duplicate gets its own copies of the model's clips
    await twice.apply([{ op: 'duplicate', id: 'm', newId: 'm2' }])
    const copies = twice.describeAnimation().clips.filter((c) => c.model === 'm2')
    expect(copies.map((c) => c.name)).toEqual(['Wave 2', 'Grow 2'])
  })

  test('the scene clip saves as a glTF animation and opens with the same keys', async () => {
    const doc = await modelDoc()
    await doc.apply([
      { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', id: 'l', node: { kind: 'light', light: 'point' } },
      { op: 'add', id: 'c', node: { kind: 'camera', camera: 'perspective' } },
      { op: 'duration', seconds: 4, fps: 24 },
      { op: 'clip', clip: 'scene', name: 'Intro' },
      { op: 'key', id: 'b', property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'b', property: 'position', time: 2, value: [2, 1, 0] },
      { op: 'key', id: 'b', property: 'rotation', time: 0, value: [0, 0, 0], ease: 'smooth' },
      { op: 'key', id: 'b', property: 'rotation', time: 1, value: [0, 90, 0], ease: 'smooth' },
      { op: 'key', id: 'b', property: 'rotation', time: 2, value: [0, 0, 0], ease: 'smooth' },
      { op: 'key', id: 'b', property: 'scale', time: 0, value: [1, 1, 1], ease: 'step' },
      { op: 'key', id: 'b', property: 'scale', time: 1, value: [1, 2, 1], ease: 'linear' },
      { op: 'key', id: 'b', property: 'scale', time: 3, value: [1, 1, 1] },
      { op: 'key', id: 'b', property: 'visible', time: 3.5, value: false },
      { op: 'key', id: 'b', property: 'color', time: 0, value: '#FF0000' },
      { op: 'key', id: 'b', property: 'color', time: 2, value: '#0000ff' },
      { op: 'key', id: 'b', property: 'opacity', time: 2, value: 0.5 },
      { op: 'key', id: 'l', property: 'intensity', time: 1, value: 50 },
      { op: 'key', id: 'c', property: 'fov', time: 0, value: 30 },
      { op: 'key', id: 'c', property: 'fov', time: 4, value: 60 },
      { op: 'key', id: 'm', property: 'morph:grow', time: 1, value: 0.5 },
    ])
    const before = anim(doc)
    const bytes = await doc.save()
    const json = gltfJson(bytes) as unknown as {
      scenes: { extras: { gladoffice: Record<string, unknown> } }[]
      animations: {
        name: string
        channels: { target: { path: string } }[]
        samplers: { interpolation: string }[]
      }[]
    }
    expect(json.scenes[0]!.extras.gladoffice).toMatchObject({
      sceneClip: 'Intro',
      duration: 4,
      fps: 24,
    })
    const intro = json.animations.find((a) => a.name === 'Intro')!
    expect(intro.channels.map((c) => c.target.path).sort()).toEqual([
      'rotation',
      'scale',
      'translation',
      'weights',
    ])
    expect(intro.samplers.map((s) => s.interpolation).sort()).toEqual([
      'CUBICSPLINE',
      'LINEAR',
      'LINEAR',
      'LINEAR',
    ])
    // a reader that ignores our extras still gets the animation
    const plain = await loadModel(bytes, 'scene.glb')
    const clip = plain.animations.find((a) => a.name === 'Intro')!
    const mixer = new AnimationMixer(plain.object)
    mixer.clipAction(clip).play()
    const reference = new Player(doc)
    for (const t of [0.4, 1.3, 2.5]) {
      mixer.setTime(t)
      reference.seek(t)
      const theirs = plain.object.getObjectByName('Box')!
      const ours = doc.node('b')!
      expect(theirs.position.distanceTo(ours.position), `position at ${t}`).toBeLessThan(1e-4)
      expect(theirs.quaternion.angleTo(ours.quaternion), `rotation at ${t}`).toBeLessThan(1e-3)
      expect(theirs.scale.distanceTo(ours.scale), `scale at ${t}`).toBeLessThan(1e-4)
    }
    reference.dispose()

    const again = await SceneDoc.open(bytes, 'scene.glb')
    expect(anim(again)).toEqual(before)
    const poses = (d: SceneDoc) => {
      const player = new Player(d)
      return [0.25, 1, 1.6, 2.5, 3.75].map((t) => {
        player.seek(t)
        const b = d.node('b')!
        const m = (b as Mesh).material as MeshStandardMaterial
        return [
          ...b.position.toArray(),
          ...b.quaternion.toArray(),
          ...b.scale.toArray(),
          b.visible ? 1 : 0,
          ...m.color.toArray(),
          m.opacity,
          (d.node('l') as PointLight).intensity,
          (d.node('c') as PerspectiveCamera).fov,
        ].map((n) => Math.round(n * 1e4) / 1e4)
      })
    }
    expect(poses(again)).toEqual(poses(doc))
    const camera = doc.node('c') as PerspectiveCamera
    expect(camera.fov).toBeCloseTo(58.125, 4)
    expect(((doc.node('b') as Mesh).material as MeshStandardMaterial).transparent).toBe(true)
  })

  test("auto key adds the key in the edit's undo step", async () => {
    const doc = await boxDoc()
    await doc.apply([{ op: 'add', id: 'l', node: { kind: 'light', light: 'spot' } }])
    await doc.apply(
      [
        { op: 'transform', id: 'b', position: [1, 0, 0], rotation: [0, 30, 0] },
        { op: 'material', id: 'b', material: { color: '#00ff00', roughness: 0.2 } },
        { op: 'set', id: 'l', params: { intensity: 9, angle: 20 } },
        { op: 'rename', id: 'b', name: 'Crate' },
      ],
      'drag',
      { autoKey: 2 },
    )
    const tracks = doc.describeAnimation().tracks
    // each new track also starts at 0 s with the value from before the edit
    expect(tracks.every((t) => t.keys.length === 2 && t.keys[0]!.time === 0)).toBe(true)
    expect(tracks.map((t) => [t.id, t.property, t.keys.slice(1)])).toEqual([
      ['b', 'position', [{ time: 2, value: [1, 0, 0], ease: 'linear' }]],
      ['b', 'rotation', [{ time: 2, value: [0, 30, 0], ease: 'linear' }]],
      ['b', 'color', [{ time: 2, value: '#00ff00', ease: 'linear' }]],
      ['l', 'intensity', [{ time: 2, value: 9, ease: 'linear' }]],
    ])
    expect(doc.undo()).toBe(true)
    expect(doc.describeAnimation().tracks).toEqual([])
    expect(doc.node('b')!.position.toArray()).toEqual([0, 0, 0])
    expect(doc.redo()).toBe(true)
    expect(doc.describeAnimation().tracks).toHaveLength(4)
    // a key past the end fails the edit's batch, which changes nothing
    const error = await doc
      .apply([{ op: 'transform', id: 'b', position: [5, 0, 0] }], undefined, { autoKey: 9 })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SceneOpError)
    expect(doc.node('b')!.position.toArray()).toEqual([1, 0, 0])
  })

  test('auto key starting a track after 0 s also keys the old value at 0 s', async () => {
    const doc = await boxDoc()
    const keys = () =>
      doc.describeAnimation().tracks.map((t) => [t.property, t.keys.map((k) => [k.time, k.value])])
    await doc.apply([{ op: 'transform', id: 'b', position: [4, 0, 0] }], 'move', { autoKey: 3 })
    expect(keys()).toEqual([
      [
        'position',
        [
          [0, [0, 0, 0]],
          [3, [4, 0, 0]],
        ],
      ],
    ])
    // the track has keys: a later change keys only its own time
    await doc.apply([{ op: 'transform', id: 'b', position: [5, 0, 0] }], 'move', { autoKey: 1.5 })
    expect(keys()[0]![1]).toEqual([
      [0, [0, 0, 0]],
      [1.5, [5, 0, 0]],
      [3, [4, 0, 0]],
    ])
    // both keys of the first change are one undo step with it
    expect(doc.undo()).toBe(true)
    expect(doc.undo()).toBe(true)
    expect(keys()).toEqual([])
    expect(doc.node('b')!.position.toArray()).toEqual([0, 0, 0])
    expect(doc.redo()).toBe(true)
    expect(keys()[0]![1]).toEqual([
      [0, [0, 0, 0]],
      [3, [4, 0, 0]],
    ])
    // at 0 s there is one key
    const other = await boxDoc()
    await other.apply([{ op: 'transform', id: 'b', position: [1, 0, 0] }], 'move', { autoKey: 0 })
    expect(other.describeAnimation().tracks[0]!.keys).toHaveLength(1)
  })

  test('animation operations undo and redo, and a bad one names its usage', async () => {
    const doc = await modelDoc()
    await doc.apply([
      { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
      { op: 'key', id: 'b', property: 'position', time: 1, value: [1, 1, 1] },
    ])
    const ops: SceneOp[] = [
      { op: 'key', id: 'b', property: 'position', time: 1, value: [2, 2, 2], ease: 'smooth' },
      { op: 'unkey', id: 'b', property: 'position', time: 1 },
      { op: 'retime', id: 'b', property: 'position', from: 1, to: 2.5 },
      { op: 'clip', clip: 'c1', name: 'Hello', start: 0.25, end: 0.75, loop: false, speed: 2 },
      { op: 'clip', clip: 'c2', playing: true },
      { op: 'clipRemove', clip: 'c1' },
      { op: 'duration', seconds: 12 },
      { op: 'duration', fps: 60 },
    ]
    for (const op of ops) {
      const before = anim(doc)
      const changes: unknown[] = []
      const stop = doc.onChange((c) => changes.push(c))
      await doc.apply([op])
      stop()
      expect(changes).toEqual([expect.objectContaining({ animation: true })])
      const after = anim(doc)
      expect(after, op.op).not.toEqual(before)
      doc.undo()
      expect(anim(doc), `undo ${op.op}`).toEqual(before)
      doc.redo()
      expect(anim(doc), `redo ${op.op}`).toEqual(after)
      doc.undo()
    }
    const bad: [SceneOp, RegExp][] = [
      [{ op: 'key', id: 'b', property: 'position', time: 9 }, /time must be a time from 0/],
      [{ op: 'key', id: 'b', property: 'fov', time: 1 }, /no keyable property "fov"/],
      [{ op: 'key', id: 'b', property: 'opacity', time: 1, value: 2 }, /from 0 to 1/],
      [{ op: 'clip', clip: 'scene', loop: false }, /the scene clip has no loop/],
      [{ op: 'clip', clip: 'c1', name: 'Grow' }, /another clip is named "Grow"/],
      [{ op: 'clip', clip: 'c9' }, /no clip "c9"/],
      [{ op: 'clipRemove', clip: 'scene' }, /cannot be removed/],
      [{ op: 'duration', seconds: 0.5 }, /seconds must be from 1 to 600/],
    ]
    const before = anim(doc)
    for (const [op, reason] of bad) {
      const error = (await doc.apply([op]).catch((e: unknown) => e)) as SceneOpError
      expect(error, op.op).toBeInstanceOf(SceneOpError)
      expect(error.message).toMatch(reason)
      expect(error.usage).toContain(`op: '${op.op}'`)
    }
    expect(anim(doc)).toEqual(before)
    // a removed model's clips leave the list and come back with it
    await doc.apply([{ op: 'remove', id: 'm' }])
    expect(doc.describeAnimation().clips).toHaveLength(1)
    doc.undo()
    expect(doc.describeAnimation().clips).toHaveLength(3)
  })

  test('a trimmed, faster clip plays its part of the model clip', async () => {
    const doc = await modelDoc()
    await doc.apply([{ op: 'clip', clip: 'c1', start: 0.5, end: 1, speed: 0.5, loop: false }])
    const player = new Player(doc)
    const elbow = doc.node('m')!.getObjectByName('Elbow')!
    player.seek(0)
    expect(roll(elbow)).toBeCloseTo(45, 2)
    player.seek(0.5)
    expect(roll(elbow)).toBeCloseTo(67.5, 2)
    player.seek(3)
    expect(roll(elbow)).toBeCloseTo(90, 2)
    // playing: update advances and stops at the end without loop
    player.loop = false
    player.seek(0)
    const ticks: number[] = []
    player.onTick((t) => ticks.push(t))
    player.play()
    for (let i = 0; i < 10; i++) player.update(0.6)
    expect(player.isPlaying).toBe(false)
    expect(player.time).toBe(player.duration)
    expect(ticks.at(-1)).toBe(5)
    expect(new Vector3().copy(doc.node('m')!.position).length()).toBe(0)
    expect(new Quaternion().copy(elbow.quaternion).w).toBeCloseTo(Math.SQRT1_2, 4)
  })
})

describe('a plain GLB with several clips', () => {
  test('a plain GLB with two clips on one skeleton opens playing only the first', async () => {
    const doc = await SceneDoc.open(await twoClipArm(), 'arm.glb')
    const clips = doc.describeAnimation().clips.filter((c) => !c.scene)
    expect(clips.map((c) => [c.name, c.playing])).toEqual([
      ['Wave', true],
      ['Bend', false],
    ])
    // as added: the same choice
    const added = SceneDoc.create()
    const asset = await added.addAsset(await twoClipArm(), 'arm.glb')
    await added.apply([{ op: 'add', node: { kind: 'model', asset }, id: 'm' }])
    expect(
      added
        .describeAnimation()
        .clips.filter((c) => !c.scene)
        .map((c) => c.playing),
    ).toEqual([true, false])
    // a file the editor saved keeps its choice: Bend playing, Wave not
    const wave = clips[0]!.id
    const bend = clips[1]!.id
    await doc.apply([
      { op: 'clip', clip: wave, playing: false },
      { op: 'clip', clip: bend, playing: true },
    ])
    const again = await SceneDoc.open(await doc.save(), 'arm.glb')
    expect(
      again
        .describeAnimation()
        .clips.filter((c) => !c.scene)
        .map((c) => [c.name, c.playing]),
    ).toEqual([
      ['Wave', false],
      ['Bend', true],
    ])
  })
})
