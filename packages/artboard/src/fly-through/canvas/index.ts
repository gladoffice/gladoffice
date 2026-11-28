// SPDX-License-Identifier: Apache-2.0
/**
 * The canvas fly-through kind (docs/spec/fly-through.md, 10): boards anywhere on a plane, the camera
 * panning, zooming and turning between them; a DOM layer, SVG stills and the boards' planes.
 */
import type { CanvasFlyThrough } from '../../types-fly-through'
import type { FlyThroughKindModule } from '../kind'
import { svgDataUrl } from '../../utils/generated-icon'
import { canvasPlanes, rememberCanvas } from './camera'
import { mountCanvas } from './layer'
import { canvasStillSvg } from './paint'

/** a still at most this many px a side is a thumbnail: drawn in the light mode */
const LIGHT_STILL = 640

export const kind: FlyThroughKindModule = {
  mount: mountCanvas,
  async still(flyThrough, track, t, size) {
    const canvas = flyThrough as CanvasFlyThrough
    rememberCanvas(track, canvas)
    const light = Math.max(size.width, size.height) <= LIGHT_STILL
    return svgDataUrl(await canvasStillSvg(canvas, track, t, size, light))
  },
  planes: canvasPlanes,
}
