// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What a 3D clip plays in an exported video (docs/spec/video.md, 12): the exported viewer's
// plan agrees with the 3D editor's own reading of the file (core's SceneDoc, openModelClip).
import { describe, expect, it } from 'vitest'
import {
  AnimationClip,
  BoxGeometry,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  Vector3,
  VectorKeyframeTrack,
} from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { openModelClip, type ClipOptions } from '@gladoffice/scene3d-core/embed/clip'
import { actionTime, CLOCK, clipPlan, clockSeconds, loopTime } from './clip-plan'

/** a plain GLB: a bar with the clips Spin (2 s) and Lift (3 s) */
async function plainGlb(): Promise<Uint8Array> {
  const bar = new Mesh(new BoxGeometry(0.2, 1, 0.2), new MeshStandardMaterial())
  bar.name = 'Bar'
  const scene = new Scene()
  scene.add(bar)
  const half = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI).toArray()
  const spin = new AnimationClip('Spin', 2, [
    new QuaternionKeyframeTrack('Bar.quaternion', [0, 2], [0, 0, 0, 1, ...half]),
  ])
  const lift = new AnimationClip('Lift', 3, [
    new VectorKeyframeTrack('Bar.position', [0, 3], [0, 0, 0, 0, 1, 0]),
  ])
  const out = await new GLTFExporter().parseAsync(scene, { binary: true, animations: [spin, lift] })
  return new Uint8Array(out as ArrayBuffer)
}

/** the GLB's scene extras and its animations' names and lengths, as the viewer reads them */
function read(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const length = view.getUint32(12, true)
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as {
    scenes?: { extras?: { gladoffice?: unknown } }[]
    animations?: { name?: string; channels: { sampler: number }[]; samplers: { input: number }[] }[]
    accessors: { max?: number[] }[]
  }
  const animations = (json.animations ?? []).map((a) => ({
    name: a.name ?? '',
    duration: Math.max(...a.samplers.map((s) => json.accessors[s.input]!.max?.[0] ?? 0)),
  }))
  // each node's ancestors' ids, as the viewer finds them in the loaded scene
  const nodes =
    (json as { nodes?: { children?: number[]; extras?: { gladoffice?: { id?: string } } }[] })
      .nodes ?? []
  const parentOf = new Map<number, number>()
  nodes.forEach((n, i) => n.children?.forEach((c) => parentOf.set(c, i)))
  const ancestors = (id: string) => {
    const out: string[] = []
    let at = nodes.findIndex((n) => n.extras?.gladoffice?.id === id)
    while (parentOf.has(at)) {
      at = parentOf.get(at)!
      const own = nodes[at]?.extras?.gladoffice?.id
      if (own) out.push(own)
    }
    return out
  }
  return { extras: json.scenes?.[0]?.extras?.gladoffice, animations, ancestors }
}

/** core's loop for the file (openModelClip on a stage that draws nothing) */
async function coreLoop(glb: Uint8Array) {
  const stage: NonNullable<ClipOptions['stage']> = (options) =>
    ({ canvas: {}, options, draw: () => () => {}, dispose: () => {} }) as never
  const canvas: NonNullable<ClipOptions['canvas']> = () => ({ getContext: () => null }) as never
  const clip = await openModelClip(
    {
      glb,
      width: 64,
      height: 64,
      camera: { azimuth: 0, elevation: 0, distance: 3, fov: 40, target: [0, 0, 0] },
    },
    { stage, canvas },
  )
  const loop = clip.loop
  clip.dispose()
  return loop
}

/** the names of the clips core plays, the scene clip left out */
const corePlaying = async (glb: Uint8Array) =>
  (await SceneDoc.open(glb, 'model.glb'))
    .describeAnimation()
    .clips.filter((c) => !c.scene && c.playing)
    .map((c) => c.name)

describe("a 3D clip's plan in an exported video", () => {
  it('the exported viewer plays what the 3D editor plays, with the same loop', async () => {
    // a plain GLB: its first clip
    const plain = await plainGlb()
    const p = read(plain)
    const plan = clipPlan(p.extras, p.animations)
    expect(plan.actions.map((a) => p.animations[a.index]!.name)).toEqual(await corePlaying(plain))
    expect(plan.actions.map((a) => p.animations[a.index]!.name)).toEqual(['Spin'])
    expect(plan.loop).toBeCloseTo(await coreLoop(plain), 5)

    // saved by the 3D editor: Lift trimmed and faster, Spin off
    const doc = await SceneDoc.open(plain, 'model.glb')
    const [spin, lift] = doc.describeAnimation().clips.filter((c) => !c.scene)
    await doc.apply([
      { op: 'clip', clip: spin!.id, playing: false },
      { op: 'clip', clip: lift!.id, playing: true, start: 0.5, end: 2.5, speed: 2, loop: false },
    ])
    const saved = await doc.save()
    const s = read(saved)
    const savedPlan = clipPlan(s.extras, s.animations)
    expect(savedPlan.actions.map((a) => s.animations[a.index]!.name)).toEqual(
      await corePlaying(saved),
    )
    expect(savedPlan.actions[0]).toMatchObject({ start: 0.5, end: 2.5, speed: 2, loop: false })
    expect(savedPlan.loop).toBeCloseTo(await coreLoop(saved), 5)

    // with keys on the scene clip, the scene's length is the loop
    const node = doc.describe()[0]!.id
    await doc.apply([
      { op: 'key', id: node, property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: node, property: 'position', time: 2, value: [1, 0, 0] },
    ])
    const keyed = await doc.save()
    const k = read(keyed)
    const keyedPlan = clipPlan(k.extras, k.animations)
    expect(keyedPlan.actions.some((a) => a.scene)).toBe(true)
    expect(keyedPlan.loop).toBeCloseTo(await coreLoop(keyed), 5)
  })

  it("the exported viewer draws from the scene's keyed camera when core does", async () => {
    const dolly = async (keyed: boolean) => {
      const doc = SceneDoc.create()
      await doc.apply([
        { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
        { op: 'add', id: 'c', node: { kind: 'camera', camera: 'perspective' } },
        { op: 'scene', activeCamera: 'c' },
        { op: 'duration', seconds: 8 },
        ...(keyed
          ? [
              { op: 'key', id: 'c', property: 'position', time: 0, value: [-4, 1, 5] },
              { op: 'key', id: 'c', property: 'position', time: 8, value: [4, 1, 5] },
            ]
          : [{ op: 'transform', id: 'c', position: [-4, 1, 5] }]),
      ] as never)
      return doc.save()
    }
    // core draws a keyed active camera; the plan names it, else none
    const keyed = read(await dolly(true))
    expect(clipPlan(keyed.extras, keyed.animations, keyed.ancestors).camera).toBe('c')
    const still = read(await dolly(false))
    expect(clipPlan(still.extras, still.animations, still.ancestors).camera).toBeUndefined()
    // a camera on a keyed dolly (its ancestor) is the scene's, in core and in the plan
    const rigged = SceneDoc.create()
    await rigged.apply([
      { op: 'add', id: 'b', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', id: 'rig', node: { kind: 'group' } },
      { op: 'add', id: 'c', parent: 'rig', node: { kind: 'camera', camera: 'perspective' } },
      { op: 'scene', activeCamera: 'c' },
      { op: 'duration', seconds: 8 },
      { op: 'key', id: 'rig', property: 'position', time: 0, value: [-4, 1, 5] },
      { op: 'key', id: 'rig', property: 'position', time: 8, value: [4, 1, 5] },
    ] as never)
    const r = read(await rigged.save())
    expect(clipPlan(r.extras, r.animations, r.ancestors).camera).toBe('c')
    // keys on another node do not make the camera the scene's
    expect(
      clipPlan(
        { sceneClip: 'Scene', activeCamera: 'c', tracks: [{ id: 'b', keys: [{ time: 0 }] }] },
        [],
      ).camera,
    ).toBeUndefined()
  })

  it("a model clip's time follows its trim, speed and loop", () => {
    const looped = { index: 0, scene: false, start: 0.5, end: 2.5, loop: true, speed: 2 }
    expect(actionTime(looped, 0)).toBe(0.5)
    expect(actionTime(looped, 0.5)).toBeCloseTo(1.5)
    expect(actionTime(looped, 1.25)).toBeCloseTo(1)
    expect(actionTime({ ...looped, loop: false }, 5)).toBe(2.5)
    expect(loopTime({ loop: 4, actions: [] }, 9)).toBe(1)
    expect(loopTime({ loop: 0, actions: [] }, 9)).toBe(0)
  })

  it("the clip's clock is its box's CSS animation, less its delay", () => {
    const box = (name: string, currentTime: number | null, delay: number) => ({
      getAnimations: () =>
        [
          { animationName: 'artboard-fade', currentTime: 9000, effect: { getTiming: () => ({}) } },
          { animationName: name, currentTime, effect: { getTiming: () => ({ delay }) } },
        ] as unknown as Animation[],
    })
    expect(clockSeconds(box(CLOCK, 2500, 1500))).toBe(1)
    // before its delay ends, and when the scene is not shown, nothing plays
    expect(clockSeconds(box(CLOCK, 1000, 1500))).toBeNull()
    expect(clockSeconds(box(CLOCK, null, 0))).toBeNull()
    expect(clockSeconds(box('other', 2500, 0))).toBeNull()
  })
})
