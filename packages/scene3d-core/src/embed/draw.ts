// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing a 3D model's poster with three.js (docs/spec/scene3d-embed.md, docs/spec/docs-model3d.md):
 * the model read by `../io`, the picture drawn by `../render`. Loaded on use: the first
 * poster to draw, the first turn, the first insert.
 */
import { Group, Matrix4, PerspectiveCamera, WebGLRenderer, type Object3D } from 'three'
import { disposeObject, gltfJson, loadModel, neededDecoders } from '../io'
import { renderPicture } from '../render'
import { orbitEye, type Model3dCamera, type PosterRequest } from './camera'

/** the last model read, kept for the next poster or turn of the same model */
let last: { glb: Uint8Array; matrix: string; root: Group } | null = null

let shared: WebGLRenderer | null = null
/** the page's one WebGLRenderer, made on first use: the live turn draws with it */
export const sharedRenderer = () => (shared ??= new WebGLRenderer({ alpha: true, antialias: true }))

/**
 * the renderer a GLB's KTX2 pictures are transcoded for, when it has any: without one they
 * stay blank textures that WebGL draws black (scene3d-embed.md, posters). None where WebGL
 * cannot start.
 */
export function ktx2Renderer(glb: Uint8Array): WebGLRenderer | undefined {
  try {
    return neededDecoders(gltfJson(glb)).includes('KTX2') ? sharedRenderer() : undefined
  } catch {
    return undefined
  }
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a === b || (a.length === b.length && a.every((v, i) => v === b[i]))

/**
 * `object` in a scene root, through `matrix` when there is one. The matrix sits on a group
 * inside the root: the render adds its lights to the root itself, and a matrix there would
 * carry them away with the model (a posed stage object drew black).
 */
export function posedRoot(object: Object3D, matrix?: number[]): Group {
  const root = new Group()
  if (!matrix) return root.add(object)
  const posed = new Group()
  posed.matrixAutoUpdate = false
  posed.matrix.copy(new Matrix4().fromArray(matrix))
  return root.add(posed.add(object))
}

/** the model as a group in the element's scene (its matrix applied); kept until another is read */
async function modelRoot(glb: Uint8Array, matrix?: number[]): Promise<Object3D> {
  const key = matrix?.join(',') ?? ''
  if (last && last.matrix === key && same(last.glb, glb)) return last.root
  const { object } = await loadModel(glb, 'model.glb', { renderer: ktx2Renderer(glb) })
  const root = posedRoot(object, matrix)
  if (last) disposeObject(last.root)
  last = { glb, matrix: key, root }
  return root
}

/** a three.js camera for an orbit camera in a frame of `aspect` */
export function threeCamera(camera: Model3dCamera, aspect: number): PerspectiveCamera {
  const view = new PerspectiveCamera(
    camera.fov,
    aspect > 0 ? aspect : 1,
    Math.max(1e-4, camera.distance / 100),
    camera.distance * 100,
  )
  view.position.set(...orbitEye(camera))
  view.up.set(0, 1, 0)
  view.lookAt(...camera.target)
  view.updateMatrixWorld(true)
  return view
}

/** a poster: a transparent PNG of the model from its camera */
export async function drawPoster(request: PosterRequest): Promise<Uint8Array> {
  const root = await modelRoot(request.glb, request.matrix)
  const picture = await renderPicture(
    { root, camera: threeCamera(request.camera, request.width / request.height) },
    { width: request.width, height: request.height, format: 'png', background: 'transparent' },
  )
  return picture.bytes
}
