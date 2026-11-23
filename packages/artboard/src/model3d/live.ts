// SPDX-License-Identifier: Apache-2.0
/**
 * The live view of the 3D model being turned (docs/spec/scene3d-embed.md, On the canvas):
 * core's shared view (`@gladoffice/scene3d-core/embed/live`) on the element's model.
 */
import { liveView as coreLiveView, type LiveView } from '@gladoffice/scene3d-core/embed/live'
import type { Model3dElement } from '../types'
import { glbBytes } from '@gladoffice/scene3d-core/embed'

export type { LiveView }
export { clampCamera } from './camera'

/** A live view of `el` filling `host`; `pixelRatio` is the device's times the canvas zoom. */
export function liveView(
  host: HTMLElement,
  el: Model3dElement,
  pixelRatio: number,
): Promise<LiveView> {
  const glb = glbBytes(el.src)
  if (!glb) return Promise.reject(new Error('The 3D model is not a GLB.'))
  return coreLiveView(
    host,
    { glb, camera: el.camera, ...(el.matrix ? { matrix: el.matrix } : {}) },
    pixelRatio,
  )
}
