// SPDX-License-Identifier: Apache-2.0
/**
 * The live view of the 3D model being turned (docs/spec/scene3d-embed.md, On the canvas):
 * one WebGLRenderer for the whole editor, made on the first turn and kept, drawing on a
 * transparent canvas with the neutral rig, Neutral tone mapping and sRGB as core's `./render`
 * draws posters. Core's `SceneView` clears to the theme's colour and keeps its camera
 * private; this view replaces it here until it can be transparent and take a camera.
 */
import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  NeutralToneMapping,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
} from 'three'
import { disposeObject, loadModel } from '@gladoffice/scene3d-core/io'
import type { Model3dCamera, Model3dElement } from '../types'
import { threeCamera } from './draw'
import { glbBytes } from './glb'

let shared: WebGLRenderer | null = null

export interface LiveView {
  /** draws the model from `camera` at the next frame */
  setCamera(camera: Model3dCamera): void
  /** takes the canvas off and frees the model; the renderer stays for the next turn */
  dispose(): void
}

/** A live view of `el` filling `host`; `pixelRatio` is the device's times the canvas zoom. */
export async function liveView(
  host: HTMLElement,
  el: Model3dElement,
  pixelRatio: number,
): Promise<LiveView> {
  const glb = glbBytes(el.src)
  if (!glb) throw new Error('The 3D model is not a GLB.')
  shared ??= new WebGLRenderer({ alpha: true, antialias: true })
  const renderer = shared
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = NeutralToneMapping
  renderer.outputColorSpace = SRGBColorSpace
  const { object } = await loadModel(glb, 'model.glb', { renderer })
  const root = new Group()
  if (el.matrix) {
    root.matrixAutoUpdate = false
    root.matrix.copy(new Matrix4().fromArray(el.matrix))
  }
  root.add(object)
  const scene = new Scene()
  scene.add(root, new HemisphereLight(0xffffff, 0x808080, 1.6))
  const key = new DirectionalLight(0xffffff, 1.4)
  key.position.set(1, 2, 3)
  const canvas = renderer.domElement
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.display = 'block'
  host.append(canvas)
  let camera: Model3dCamera = el.camera
  let frame = 0
  const draw = () => {
    frame = 0
    const w = Math.max(1, host.clientWidth)
    const h = Math.max(1, host.clientHeight)
    renderer.setPixelRatio(Math.min(3, pixelRatio))
    renderer.setSize(w, h, false)
    const view = threeCamera(camera, w / h)
    // the key light over the camera's shoulder, as the 3D viewer's rig
    view.add(key)
    scene.add(view)
    renderer.render(scene, view)
    scene.remove(view)
  }
  draw()
  return {
    setCamera(next) {
      camera = next
      frame ||= requestAnimationFrame(draw)
    },
    dispose() {
      cancelAnimationFrame(frame)
      if (canvas.parentElement === host) canvas.remove()
      disposeObject(root)
    },
  }
}
