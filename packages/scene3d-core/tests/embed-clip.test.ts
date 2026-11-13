// SPDX-License-Identifier: Apache-2.0
// A 3D clip in a video (docs/spec/scene3d.md, Phase 2: 3D in the other editors › Video):
// the GLB posed by its player at the element's time, the camera turned, and a frame drawn
// on one stage (a fake one here: Node has no WebGL).
import { describe, expect, it } from 'vitest'
import {
  BoxGeometry,
  Euler,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Vector3,
  type Mesh as MeshType,
  type Object3D,
} from 'three'
import { SceneDoc } from '../src/doc/index'
import { writeGlb } from '../src/io/save'
import { modelMoves, orbitEye, turnedCamera, type Model3dCamera } from '../src/embed'
import { openModelClip, type ClipOptions } from '../src/embed/clip'
import type { Stage, StageOptions } from '../src/render/stage'
import { animatedModel, cameraDolly, cameraOnDolly } from './anim-helpers'

const roll = (o: Object3D) => MathUtils.radToDeg(new Euler().setFromQuaternion(o.quaternion).z)
const CAMERA: Model3dCamera = {
  azimuth: 30,
  elevation: 10,
  distance: 5,
  fov: 45,
  target: [0, 1, 0],
}

/** a stage that records what it is asked to draw */
function fakeStage() {
  const drawn: { camera: Vector3; options: StageOptions }[] = []
  let restored = 0
  let disposed = 0
  const canvas = { width: 0, height: 0 } as unknown as OffscreenCanvas
  const stage: NonNullable<ClipOptions['stage']> = (options): Stage => ({
    canvas,
    options,
    draw(source) {
      drawn.push({ camera: source.camera!.position.clone(), options })
      return () => restored++
    },
    dispose: () => disposed++,
  })
  return { stage, canvas, drawn, restored: () => restored, disposed: () => disposed }
}

/** a 2D canvas that records its copies */
function fakeCanvas() {
  const copies: unknown[][] = []
  const made: { width: number; height: number }[] = []
  const canvas: NonNullable<ClipOptions['canvas']> = (width, height) => {
    made.push({ width, height })
    return {
      width,
      height,
      getContext: () => ({
        clearRect: () => undefined,
        drawImage: (...args: unknown[]) => copies.push(args),
      }),
    } as unknown as OffscreenCanvas
  }
  return { canvas, copies, made }
}

const open = (glb: Uint8Array, extra: Partial<Parameters<typeof openModelClip>[0]> = {}) =>
  openModelClip(
    { glb, camera: CAMERA, width: 320, height: 240, ...extra },
    { stage: fakeStage().stage, canvas: fakeCanvas().canvas },
  )

const find = (root: Object3D, name: string) => root.getObjectByName(name)!

async function stillModel() {
  const root = new Group().add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()))
  return writeGlb(root, {})
}

describe('3D clip', () => {
  it("a 3D clip poses the GLB's playing clip at the element's time and loops it", async () => {
    // a file never edited in the 3D editor plays as the 3D editor opens it
    const glb = await animatedModel()
    const opened = (await SceneDoc.open(glb, 'model.glb')).describeAnimation()
    const playing = opened.clips.filter((c) => !c.scene && c.playing)
    const clip = await open(glb)
    expect(clip.loop).toBeCloseTo(Math.max(...playing.map((c) => (c.end - c.start) / c.speed)), 5)
    const elbow = () => roll(find(clip.pose(0).root, 'Elbow'))
    clip.pose(0.5)
    const half = roll(find(clip.pose(0.5).root, 'Elbow'))
    expect(half).toBeCloseTo(45, 1)
    // past the loop it starts again
    expect(roll(find(clip.pose(0.5 + clip.loop).root, 'Elbow'))).toBeCloseTo(45, 1)
    expect(elbow()).toBeCloseTo(0, 1)
    clip.dispose()
  })

  it('a 3D clip plays what the 3D editor saved: its scene clip and only its playing model clips', async () => {
    const doc = SceneDoc.create()
    const asset = await doc.addAsset(await animatedModel(), 'arm.glb')
    await doc.apply([
      { op: 'add', id: 'm', node: { kind: 'model', asset } },
      { op: 'duration', seconds: 4 },
      { op: 'key', id: 'm', property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'm', property: 'position', time: 4, value: [4, 0, 0] },
    ])
    // Wave plays, Grow does not
    expect(doc.describeAnimation().clips.map((c) => c.playing)).toEqual([true, true, false])
    const clip = await open(await doc.save())
    expect(clip.loop).toBe(4)
    const at = (s: number) => {
      const root = clip.pose(s).root
      let model: Object3D | undefined
      root.traverse((o) => {
        if (!model && o.getObjectByName('Elbow') && o.parent === root) model = o
      })
      const blob = find(root, 'Blob') as MeshType
      return {
        x: model!.position.x,
        elbow: roll(find(root, 'Elbow')),
        grow: blob.morphTargetInfluences![0]!,
      }
    }
    const one = at(1)
    expect(one.x).toBeCloseTo(1, 5)
    expect(one.elbow).toBeCloseTo(0, 1) // Wave is at the end of its first second, looped to 0
    expect(one.grow).toBe(0)
    expect(at(2.5).elbow).toBeCloseTo(45, 1)
    // the scene clip's length is the loop
    expect(at(5).x).toBeCloseTo(1, 5)
    clip.dispose()
  })

  it('a turning 3D clip moves its camera about the target by turn degrees a second', async () => {
    const clip = await open(await stillModel(), { turn: 90 })
    const eye = (s: number) => clip.pose(s).camera.position
    expect(eye(0).toArray()).toEqual(
      orbitEye(CAMERA).map((v) => expect.closeTo(v, 5)) as unknown as number[],
    )
    const turned = turnedCamera(CAMERA, 90, 2)
    expect(turned.azimuth).toBe(-150)
    expect(eye(2).toArray()).toEqual(
      orbitEye(turned).map((v) => expect.closeTo(v, 5)) as unknown as number[],
    )
    // the camera still looks at its target and keeps its distance
    expect(eye(2).distanceTo(new Vector3(...CAMERA.target))).toBeCloseTo(5, 5)
    // a turn past the limit is cut to it; no turn keeps the camera
    expect(turnedCamera(CAMERA, 1000, 1).azimuth).toBe(turnedCamera(CAMERA, 360, 1).azimuth)
    expect(turnedCamera(CAMERA, undefined, 3)).toEqual(CAMERA)
    clip.dispose()
  })

  it('a model without animation or turn does not move', async () => {
    const still = await stillModel()
    expect(modelMoves(still)).toBe(false)
    expect(modelMoves(still, 0)).toBe(false)
    expect(modelMoves(still, 15)).toBe(true)
    expect(modelMoves(await animatedModel())).toBe(true)
    const clip = await open(still)
    expect(clip.loop).toBe(0)
    clip.dispose()
  })

  it("a 3D clip frame is drawn on one stage and copied to the clip's own canvas", async () => {
    const stage = fakeStage()
    const canvas = fakeCanvas()
    const clip = await openModelClip(
      { glb: await stillModel(), camera: CAMERA, turn: 45, width: 320.4, height: 3 },
      { stage: stage.stage, canvas: canvas.canvas },
    )
    // whole pixels, at least 16 on a side
    expect([clip.width, clip.height]).toEqual([320, 16])
    expect(canvas.made).toEqual([{ width: 320, height: 16 }])
    const first = clip.frame(0)
    const second = clip.frame(1)
    expect(second).toBe(first)
    expect(stage.drawn).toHaveLength(2)
    expect(stage.drawn[0]!.options).toMatchObject({ transparent: true, ground: false })
    // one stage for every frame, its picture copied at once and the scene put back
    expect(new Set(stage.drawn.map((d) => d.options)).size).toBe(1)
    expect(stage.drawn[1]!.camera.distanceTo(stage.drawn[0]!.camera)).toBeGreaterThan(0.1)
    expect(canvas.copies).toEqual([
      [stage.canvas, 0, 0, 320, 16],
      [stage.canvas, 0, 0, 320, 16],
    ])
    expect(stage.restored()).toBe(2)
    clip.dispose()
    expect(stage.disposed()).toBe(1)
    expect(() => clip.frame(2)).toThrow(/closed/)
  })

  // lead decision 2026-11-13: a scene whose only motion is its camera's move plays it
  it('a 3D clip whose active camera has keys is drawn from that camera, turn ignored', async () => {
    const glb = await cameraDolly()
    expect(modelMoves(glb, 0)).toBe(true)
    const stage = fakeStage()
    const clip = await openModelClip(
      { glb, camera: CAMERA, turn: 90, width: 320, height: 160 },
      { stage: stage.stage, canvas: fakeCanvas().canvas },
    )
    expect(clip.loop).toBe(8)
    const eye = (s: number) => clip.pose(s).camera.position.toArray()
    expect(eye(0)).toEqual([-4, 1, 5].map((v) => expect.closeTo(v, 5)))
    expect(eye(4)).toEqual([0, 1, 5].map((v) => expect.closeTo(v, 5)))
    // the element's aspect, in world space, and the frame draws the same camera
    const camera = clip.pose(2).camera as PerspectiveCamera
    expect(camera.aspect).toBe(2)
    clip.frame(4)
    expect(stage.drawn[0]!.camera.toArray()).toEqual([0, 1, 5].map((v) => expect.closeTo(v, 5)))
    clip.dispose()
  })

  it('a 3D clip whose active camera rides a keyed ancestor is drawn from that camera', async () => {
    // the common camera rig: the camera parented to an animated dolly
    const clip = await open(await cameraOnDolly(), { turn: 90 })
    const eye = (s: number) => clip.pose(s).camera.position.toArray()
    expect(eye(0)).toEqual([-4, 1, 5].map((v) => expect.closeTo(v, 5)))
    expect(eye(4)).toEqual([0, 1, 5].map((v) => expect.closeTo(v, 5)))
    // one camera for the clip, reused frame after frame (no new camera per frame)
    expect(clip.pose(1).camera).toBe(clip.pose(2).camera)
    clip.dispose()
  })

  it('a 3D clip whose active camera has no keys keeps the turned element camera', async () => {
    const clip = await open(await cameraDolly(false), { turn: 90 })
    expect(clip.pose(1).camera.position.toArray()).toEqual(
      orbitEye(turnedCamera(CAMERA, 90, 1)).map((v) => expect.closeTo(v, 5)),
    )
    clip.dispose()
  })
})
