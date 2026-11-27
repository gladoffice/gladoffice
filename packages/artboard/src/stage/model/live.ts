// SPDX-License-Identifier: Apache-2.0
// The 3D object playing a move (docs/spec/slides-stage.md, 3.2): one WebGL canvas that draws
// the pose of each draw call, lit and toned as posters are (`@gladoffice/scene3d-core/embed`'s
// camera, core's model reader). A burst moves each mesh along its centre's direction and turns
// it about its own centre. three.js loads with this module only (`import()` in layer.ts). The
// GLB is read with three's plain GLTFLoader, as the website 3D viewer reads it: this module is
// in an exported page's stage runtime, where no decoder files are written, so a compressed
// model fails here and its posters stand in (docs/spec/slides-stage.md, 5).
import {
  Box3,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  NeutralToneMapping,
  PerspectiveCamera,
  Quaternion,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { glbBytes, orbitEye } from '@gladoffice/scene3d-core/embed'
import { disposeObject } from '@gladoffice/scene3d-core/io/dispose'
import type { ModelStage } from '../../types-stage'
import { BURST_DISTANCE, burstTurns, type MovingPose } from './motion'
import { poseMatrix, STAGE_CAMERA } from './pose'

export interface StageLive {
  draw(pose: MovingPose): void
  dispose(): void
}

/** a mesh's place before the burst, and where the burst takes it (in its parent's space) */
export interface Part {
  mesh: Object3D
  position: Vector3
  quaternion: Quaternion
  /** its geometry's centre in its parent's space */
  centre: Vector3
  /** the flight at the burst's peak, in its parent's space */
  away: Vector3
  turn: Quaternion
}

/** the meshes of a loaded model as burst parts (`bounds` the model's sphere) */
export function partsOf(object: Object3D, bounds: ModelStage['bounds'], seed: number): Part[] {
  object.updateMatrixWorld(true)
  const meshes: Mesh[] = []
  object.traverse((node) => {
    if ((node as Mesh).isMesh) meshes.push(node as Mesh)
  })
  const turns = burstTurns(seed, meshes.length)
  const middle = new Vector3(...bounds.center)
  return meshes.map((mesh, i) => {
    const toParent = new Matrix4().copy(mesh.parent?.matrixWorld ?? new Matrix4()).invert()
    const world = new Box3().setFromObject(mesh).getCenter(new Vector3())
    let direction = world.clone().sub(middle)
    if (direction.lengthSq() < 1e-12) direction = new Vector3(...turns[i]!.axis)
    direction.normalize().multiplyScalar(BURST_DISTANCE * bounds.radius)
    // a direction (no translation) into the parent's space
    const away = world.clone().add(direction).applyMatrix4(toParent)
    const centre = world.applyMatrix4(toParent)
    const { axis, angle } = turns[i]!
    return {
      mesh,
      position: mesh.position.clone(),
      quaternion: mesh.quaternion.clone(),
      centre,
      away: away.sub(centre),
      turn: new Quaternion().setFromAxisAngle(new Vector3(...axis), (angle * Math.PI) / 180),
    }
  })
}

const IDENTITY = new Quaternion()
const step = new Quaternion()

/** the parts at a burst of 0 (together) … 1 (flown apart, turned) */
export function burstParts(parts: readonly Part[], burst: number): void {
  for (const part of parts) {
    // turned by the burst about its own centre, then flown out along its direction
    step.slerpQuaternions(IDENTITY, part.turn, burst)
    part.mesh.quaternion.copy(step).multiply(part.quaternion)
    part.mesh.position
      .copy(part.position)
      .sub(part.centre)
      .applyQuaternion(step)
      .add(part.centre)
      .addScaledVector(part.away, burst)
  }
}

/** the stage's fixed camera in a frame of `aspect`, with the poster's near and far planes */
function camera(aspect: number): PerspectiveCamera {
  const c = STAGE_CAMERA
  const view = new PerspectiveCamera(c.fov, aspect, c.distance / 100, c.distance * 100)
  view.position.set(...orbitEye(c))
  view.lookAt(...c.target)
  view.updateMatrixWorld(true)
  return view
}

/** A live view of the stage's object filling `host`. */
export async function stageLive(
  host: HTMLElement,
  stage: ModelStage,
  frame: { width: number; height: number },
  opts: { pixelRatio: number; seed: number },
): Promise<StageLive> {
  const glb = glbBytes(stage.src)
  if (!glb) throw new Error('The 3D object is not a GLB.')
  const renderer = new WebGLRenderer({ alpha: true, antialias: true })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = NeutralToneMapping
  renderer.outputColorSpace = SRGBColorSpace
  const canvas = renderer.domElement
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  let object: Object3D
  try {
    object = (await new GLTFLoader().parseAsync(glb.slice().buffer, '')).scene
  } catch (error) {
    renderer.dispose()
    throw error
  }
  const parts = partsOf(object, stage.bounds, opts.seed)
  const root = new Group()
  root.matrixAutoUpdate = false
  root.add(object)
  const scene = new Scene()
  scene.add(root, new HemisphereLight(0xffffff, 0x808080, 1.6))
  const key = new DirectionalLight(0xffffff, 1.4)
  key.position.set(1, 2, 3)
  host.append(canvas)
  const squash = new Matrix4()
  const centre = new Vector3()
  return {
    draw(pose) {
      const w = Math.max(1, host.clientWidth || frame.width)
      const h = Math.max(1, host.clientHeight || frame.height)
      renderer.setPixelRatio(opts.pixelRatio)
      renderer.setSize(w, h, false)
      root.matrix.fromArray(poseMatrix(stage, pose, frame))
      if (pose.sx !== 1 || pose.sy !== 1) {
        // the squash along the frame's axes, about the object's centre
        centre.set(...stage.bounds.center).applyMatrix4(root.matrix)
        squash
          .makeTranslation(centre.x, centre.y, centre.z)
          .multiply(new Matrix4().makeScale(pose.sx, pose.sy, 1))
          .multiply(new Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z))
        root.matrix.premultiply(squash)
      }
      burstParts(parts, pose.burst)
      const view = camera(w / h)
      view.add(key)
      scene.add(view)
      renderer.render(scene, view)
      scene.remove(view)
    },
    dispose() {
      canvas.remove()
      disposeObject(root)
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
