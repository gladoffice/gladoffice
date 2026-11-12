// SPDX-License-Identifier: Apache-2.0
/**
 * The live view of the 3D model being turned (docs/spec/scene3d-embed.md, On the canvas;
 * docs/spec/docs-model3d.md, Turn): one WebGLRenderer for the whole editor, made on the
 * first turn and kept, drawing on a transparent canvas with the neutral rig, Neutral tone
 * mapping and sRGB as `../render` draws posters. `SceneView` clears to the theme's colour
 * and keeps its camera private; this view replaces it here until it can be transparent and
 * take a camera.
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
import { disposeObject, loadModel } from '../io'
import type { Model3dCamera } from './camera'
import { threeCamera } from './draw'

let shared: WebGLRenderer | null = null
/**
 * the live view the shared canvas belongs to: the latest made. An earlier view, made
 * before it and disposed after it (a turn started twice in a row), must neither take the
 * canvas off nor draw on it.
 */
let owner: object | null = null

export interface LiveView {
  /** draws the model from `camera` at the next frame */
  setCamera(camera: Model3dCamera): void
  /** takes the canvas off and frees the model; the renderer stays for the next turn */
  dispose(): void
}

/** A live view of a model filling `host`; `pixelRatio` is the device's times the zoom. */
export async function liveView(
  host: HTMLElement,
  model: { glb: Uint8Array; camera: Model3dCamera; matrix?: number[] },
  pixelRatio: number,
): Promise<LiveView> {
  shared ??= new WebGLRenderer({ alpha: true, antialias: true })
  const renderer = shared
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = NeutralToneMapping
  renderer.outputColorSpace = SRGBColorSpace
  const { object } = await loadModel(model.glb, 'model.glb', { renderer })
  const root = new Group()
  if (model.matrix) {
    root.matrixAutoUpdate = false
    root.matrix.copy(new Matrix4().fromArray(model.matrix))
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
  const self = {}
  owner = self
  host.append(canvas)
  let camera: Model3dCamera = model.camera
  let frame = 0
  const draw = () => {
    frame = 0
    if (owner !== self) return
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
      if (owner === self) {
        owner = null
        if (canvas.parentElement === host) canvas.remove()
      }
      disposeObject(root)
    },
  }
}
