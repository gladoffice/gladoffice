// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D model element's camera and poster key (docs/spec/scene3d-embed.md, The element).
 * The orbit maths live in `@gladoffice/scene3d-core/embed` (shared with Docs); this file
 * keeps what depends on the element.
 */
import { fitCamera, posterKeyOf, type Model3dView } from '@gladoffice/scene3d-core/embed'
import type { Model3dElement } from '../types'
import { uid } from '../utils/id'

export {
  clampCamera,
  fitCamera,
  GLB_DATA_URL,
  MODEL3D_MIME,
  MODEL3D_VIEWS,
  orbitEye,
  orbitOf,
  type Model3dView,
} from '@gladoffice/scene3d-core/embed'

/** the view a poster is drawn for: the camera and the frame's aspect, rounded */
export const posterKey = (el: Pick<Model3dElement, 'camera' | 'width' | 'height'>): string =>
  posterKeyOf(el.camera, el.height > 0 ? el.width / el.height : 1)

/** the poster is missing, or drawn for another view */
export const isPosterStale = (el: Model3dElement): boolean =>
  !el.poster || el.posterOf !== posterKey(el)

/** a new 3D model element, framed from three-quarter (its poster still to draw) */
export function createModel3d(opts: {
  src: string
  bounds: Model3dElement['bounds']
  x?: number
  y?: number
  width?: number
  height?: number
  view?: Model3dView
  poster?: string
  name?: string
}): Model3dElement {
  const width = opts.width ?? 640
  const height = opts.height ?? 480
  const el: Model3dElement = {
    id: uid(),
    type: 'model3d',
    src: opts.src,
    camera: fitCamera(opts.bounds, width / height, opts.view),
    bounds: { center: [...opts.bounds.center], radius: opts.bounds.radius },
    x: opts.x ?? 100,
    y: opts.y ?? 100,
    width,
    height,
    rotation: 0,
    opacity: 1,
    ...(opts.name ? { name: opts.name } : {}),
  }
  if (opts.poster) {
    el.poster = opts.poster
    el.posterOf = posterKey(el)
  }
  return el
}
