// SPDX-License-Identifier: Apache-2.0
/**
 * Drawing a 3D model with three.js (docs/spec/scene3d-embed.md): the model read by core's
 * `./io`, and its poster drawn by core's `./render`. Loaded on use: the first poster to draw,
 * the first turn, the first insert.
 */
import { Group, Matrix4, PerspectiveCamera, type Object3D } from 'three'
import { disposeObject, loadModel } from '@gladoffice/scene3d-core/io'
import { renderPicture } from '@gladoffice/scene3d-core/render'
import type { Model3dCamera } from '../types'
import { orbitEye } from './camera'
import type { PosterRequest } from './poster'

/** the last model read, kept for the next poster or turn of the same model */
let last: { glb: Uint8Array; matrix: string; root: Group } | null = null

const same = (a: Uint8Array, b: Uint8Array) =>
  a === b || (a.length === b.length && a.every((v, i) => v === b[i]))

/** the model as a group in the element's scene (its matrix applied); kept until another is read */
export async function modelRoot(glb: Uint8Array, matrix?: number[]): Promise<Object3D> {
  const key = matrix?.join(',') ?? ''
  if (last && last.matrix === key && same(last.glb, glb)) return last.root
  const { object } = await loadModel(glb, 'model.glb')
  const root = new Group()
  if (matrix) {
    root.matrixAutoUpdate = false
    root.matrix.copy(new Matrix4().fromArray(matrix))
  }
  root.add(object)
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
