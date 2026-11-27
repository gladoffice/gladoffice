// SPDX-License-Identifier: Apache-2.0
/**
 * The space's WebGL layer (docs/spec/slides-stage.md, 9.4): one canvas drawing the stage's 3D
 * objects (each posed per stop, `./motion`) with the space camera at t. three.js loads with
 * this module only: the layer imports it when the stage needs WebGL (`./needs`), the
 * `stage-space-3d.js` runtime bundles it, `stage-space.js` never does. The GLBs are read with
 * three's plain GLTFLoader, as the 3D object's live view reads them.
 */
import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  NeutralToneMapping,
  PerspectiveCamera,
  Quaternion,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { glbBytes } from '@gladoffice/scene3d-core/embed'
import { disposeObject } from '@gladoffice/scene3d-core/io/dispose'
import type { SpaceObject, SpaceStage } from '../../types-stage'
import type { Track } from '../track'
import { UNIT_HEIGHT } from '../road/camera'
import { burstParts, partsOf, type Part } from '../model/live'
import { objectPoseAt } from './motion'
import { spaceShot } from './planes'

/** an object of scale 1 stands as tall as a board: its bounding sphere 1080 units across */
const OBJECT_SIZE = UNIT_HEIGHT

export interface SpaceGl {
  canvas: HTMLCanvasElement
  /** draw the scene at t (`still`: reduced motion, the objects' own spin held) */
  draw(t: number, opts?: { still?: boolean }): void
  /** the stage was edited: its objects are read again when their sources changed */
  update(stage: SpaceStage, track: Track): Promise<void>
  dispose(): void
}

interface Loaded {
  object: SpaceObject
  root: Group
  parts: Part[]
  /** the model's own sphere: its centre and radius in model units */
  center: Vector3
  radius: number
}

async function loadObject(object: SpaceObject, seed: number): Promise<Loaded | null> {
  if (!object.src) return null
  const glb = glbBytes(object.src)
  if (!glb) return null
  const model = (await new GLTFLoader().parseAsync(glb.slice().buffer, '')).scene
  const bounds = object.bounds ?? { center: [0, 0, 0] as [number, number, number], radius: 1 }
  const root = new Group()
  root.matrixAutoUpdate = false
  root.add(model)
  return {
    object,
    root,
    parts: partsOf(model, bounds, seed),
    center: new Vector3(...bounds.center),
    radius: Math.max(1e-6, bounds.radius),
  }
}

const sources = (stage: SpaceStage) => (stage.objects ?? []).map((o) => `${o.id}|${o.src ?? ''}`)

/** A WebGL view of the space's 3D scene filling `host` (appended to it). */
export async function spaceGl(
  host: HTMLElement,
  first: SpaceStage,
  firstTrack: Track,
  frame: { width: number; height: number },
  opts: { pixelRatio: number; light: boolean },
): Promise<SpaceGl> {
  let stage = first
  let track = firstTrack
  const renderer = new WebGLRenderer({ alpha: true, antialias: !opts.light })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = NeutralToneMapping
  renderer.outputColorSpace = SRGBColorSpace
  const canvas = renderer.domElement
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  canvas.setAttribute('aria-hidden', 'true')
  const scene = new Scene()
  scene.add(new HemisphereLight(0xffffff, 0x808080, 1.6))
  const key = new DirectionalLight(0xffffff, 1.4)
  scene.add(key, key.target)
  const camera = new PerspectiveCamera(42, 1, 10, 4_000_000)
  let loaded: Loaded[] = []
  let loadedFrom = ''

  const load = async () => {
    const wanted = sources(stage).join('\n')
    if (wanted === loadedFrom) {
      // same models: only their poses and names changed
      const byId = new Map((stage.objects ?? []).map((o) => [o.id, o]))
      for (const l of loaded) l.object = byId.get(l.object.id) ?? l.object
      return
    }
    const next = (
      await Promise.all(
        (stage.objects ?? []).map((o) => loadObject(o, stage.seed ?? 1).catch(() => null)),
      )
    ).filter((l): l is Loaded => l !== null)
    for (const l of loaded) {
      scene.remove(l.root)
      disposeObject(l.root)
    }
    loaded = next
    loadedFrom = wanted
    for (const l of loaded) scene.add(l.root)
  }
  await load()
  host.append(canvas)

  const m = new Matrix4()
  const squash = new Matrix4()
  const q = new Quaternion()
  const at = new Vector3()
  const s = new Vector3()

  return {
    canvas,
    draw(t, drawOpts = {}) {
      const w = Math.max(1, host.clientWidth || frame.width)
      const h = Math.max(1, host.clientHeight || frame.height)
      renderer.setPixelRatio(opts.pixelRatio)
      renderer.setSize(w, h, false)
      const shot = spaceShot(track, t)
      const c = shot.camera
      camera.fov = c.fov
      camera.aspect = w / h
      camera.position.set(...c.eye)
      camera.up.set(...c.up)
      camera.lookAt(...c.target)
      if (c.roll) camera.rotateZ((c.roll * Math.PI) / 180)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld(true)
      // the key light from the camera's upper left unless the stage sets the sun's direction
      const sun = stage.environment?.light?.sun
      key.position.copy(camera.position)
      if (sun) key.position.add(new Vector3(...sun).multiplyScalar(-1000))
      else
        key.position.add(
          new Vector3(-1, 2, 1).applyQuaternion(camera.quaternion).multiplyScalar(1000),
        )
      key.target.position.copy(camera.position).add(camera.getWorldDirection(new Vector3()))
      key.intensity = 1.4 * (stage.environment?.light?.intensity ?? 1)
      for (const l of loaded) {
        const pose = objectPoseAt(l.object, track, t, { light: opts.light, still: drawOpts.still })
        const k = (OBJECT_SIZE * pose.scale) / (2 * l.radius)
        // the model's sphere centred on its place, scaled to its size, turned
        m.compose(at.set(...pose.at), q.set(...pose.quat), s.set(k, k, k)).multiply(
          squash.makeTranslation(-l.center.x, -l.center.y, -l.center.z),
        )
        if (pose.sx !== 1 || pose.sy !== 1)
          m.premultiply(
            squash
              .makeTranslation(at.x, at.y, at.z)
              .multiply(new Matrix4().makeScale(pose.sx, pose.sy, 1))
              .multiply(new Matrix4().makeTranslation(-at.x, -at.y, -at.z)),
          )
        l.root.matrix.copy(m)
        l.root.matrixWorldNeedsUpdate = true
        burstParts(l.parts, pose.burst)
      }
      renderer.render(scene, camera)
    },
    async update(next, nextTrack) {
      stage = next
      track = nextTrack
      await load()
    },
    dispose() {
      canvas.remove()
      for (const l of loaded) disposeObject(l.root)
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
