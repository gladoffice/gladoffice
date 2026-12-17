// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D clip's frames (docs/spec/scene3d.md, Phase 2: 3D in the other editors › Video): a
 * 3D model element on a video's scene, its GLB opened as the 3D editor opens it and played
 * by its `Player`, drawn on one stage of `../render` from the element's orbit camera turned
 * by `turn`, or from the scene's own camera when it is keyed. Loaded only when a video
 * draws a moving 3D model.
 */
import { PerspectiveCamera as PerspectiveCameraClass } from 'three'
import type { Camera, Object3D, PerspectiveCamera } from 'three'
import { Player } from '../anim'
import { SceneDoc } from '../doc'
import { dataOf } from '../doc/nodes'
import { disposeObject } from '../io'
import { DEFAULT_SAMPLES, MAX_SIZE, MIN_SIZE } from '../render/options'
import { openStage, type Stage, type StageOptions } from '../render/stage'
import { turnedCamera, type Model3dCamera } from './camera'
import { ktx2Renderer, threeCamera } from './draw'

/** what a 3D clip is drawn from: the element's model, camera and turn, and the frame's pixels */
export interface ClipRequest {
  glb: Uint8Array
  /** 16 numbers, column-major: the GLB's coordinates to the scene */
  matrix?: number[]
  camera: Model3dCamera
  /** degrees a second about the camera's target */
  turn?: number
  /** pixels; the element's aspect */
  width: number
  height: number
}

/** what a frame draws: the posed scene and its camera */
export interface ClipPose {
  root: Object3D
  camera: Camera
}

type Canvas = HTMLCanvasElement | OffscreenCanvas

export interface ModelClip {
  /** seconds after which the animation starts again; 0: nothing plays (the rest pose) */
  readonly loop: number
  /** the frame's pixels */
  readonly width: number
  readonly height: number
  /** poses the scene `seconds` into the element's clock, without a renderer */
  pose(seconds: number): ClipPose
  /** the frame `seconds` into the element's clock, on the clip's own 2D canvas (kept until the next frame) */
  frame(seconds: number): Canvas
  dispose(): void
}

export interface ClipOptions {
  /** the stage a frame is drawn on (tests pass a fake one) */
  stage?: (options: StageOptions) => Stage
  /** the 2D canvas a frame is copied to */
  canvas?: (width: number, height: number) => Canvas
}

const side = (n: number) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(n) || MIN_SIZE))

function newCanvas(width: number, height: number): Canvas {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  }
  return new OffscreenCanvas(width, height)
}

/**
 * Opens a 3D clip: the GLB as a scene document with its player, and its stage. Rejects
 * with `RenderError` `'webgl'` without WebGL (the caller shows the poster then).
 */
export async function openModelClip(
  request: ClipRequest,
  options: ClipOptions = {},
): Promise<ModelClip> {
  const width = side(request.width)
  const height = side(request.height)
  const doc = await SceneDoc.open(request.glb, 'model.glb', {
    renderer: ktx2Renderer(request.glb),
  })
  // the poster has no ambient light; the frames look the same
  doc.ambientLight.visible = false
  if (request.matrix?.length === 16) {
    doc.root.matrixAutoUpdate = false
    doc.root.matrix.fromArray(request.matrix)
  }
  // the loop: the scene clip when it has keys, else the longest playing model clip
  const info = doc.describeAnimation()
  const played = info.clips
    .filter((c) => !c.scene && c.playing)
    .map((c) => (c.end - c.start) / c.speed)
  // a recipe's spinning group turns over the scene clip's length (Spinning groups)
  let spinning = false
  doc.root.traverse((o) => {
    if ((o.userData.gdSpin as { rpm?: number } | undefined)?.rpm) spinning = true
  })
  const loop = Math.min(
    600,
    info.tracks.length || spinning ? info.duration : Math.max(0, ...played),
  )
  // the player poses within the scene clip's length: a longer model clip lengthens it
  if (loop > info.duration) await doc.apply([{ op: 'duration', seconds: loop }])
  const player = new Player(doc)

  let stage: Stage | null = null
  let target: Canvas
  const dispose = () => {
    stage?.dispose()
    stage = null
    player.dispose()
    disposeObject(doc.root)
  }
  try {
    stage = (options.stage ?? openStage)({
      width,
      height,
      samples: DEFAULT_SAMPLES,
      transparent: true,
      ground: false,
    })
    target = (options.canvas ?? newCanvas)(width, height)
  } catch (error) {
    dispose()
    throw error
  }
  const ctx = target.getContext('2d') as CanvasRenderingContext2D | null

  // the scene's own camera when it is keyed, on itself or on any ancestor (a camera on an
  // animated dolly): the clip plays its move, `turn` ignored (scene3d.md, Phase 2 › Video,
  // The scene's camera). A perspective one: the exported website's viewer draws through one.
  const active = doc.scene.activeCamera
  const keyed = new Set(info.tracks.filter((t) => t.keys.length).map((t) => t.id))
  const candidate = active ? doc.node(active) : undefined
  let moves = false
  for (let o: Object3D | null | undefined = candidate; o && o !== doc.root; o = o.parent)
    if (keyed.has(dataOf(o)?.id ?? '')) moves = true
  const sceneCamera =
    moves && (candidate as PerspectiveCamera | undefined)?.isPerspectiveCamera
      ? (candidate as PerspectiveCamera)
      : null
  // one camera for the clip, set from the scene's every frame (as the website's viewer does)
  const view = sceneCamera ? new PerspectiveCameraClass() : null

  const pose = (seconds: number): ClipPose => {
    const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
    player.seek(loop > 0 ? s % loop : 0)
    let camera: Camera
    if (sceneCamera && view) {
      sceneCamera.updateWorldMatrix(true, false)
      sceneCamera.matrixWorld.decompose(view.position, view.quaternion, view.scale)
      view.fov = sceneCamera.fov
      view.near = sceneCamera.near
      view.far = sceneCamera.far
      view.aspect = width / height
      view.updateProjectionMatrix()
      view.updateMatrixWorld(true)
      camera = view
    } else camera = threeCamera(turnedCamera(request.camera, request.turn, s), width / height)
    return { root: doc.root, camera }
  }

  return {
    loop,
    width,
    height,
    pose,
    frame(seconds) {
      if (!stage) throw new Error('The 3D clip is closed')
      const restore = stage.draw(pose(seconds))
      try {
        // copied now, in the task of the draw: a WebGL canvas may be cleared after it
        ctx?.clearRect(0, 0, width, height)
        ctx?.drawImage(stage.canvas, 0, 0, width, height)
      } finally {
        restore()
      }
      return target
    },
    dispose,
  }
}
