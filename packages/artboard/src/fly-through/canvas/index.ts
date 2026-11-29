// SPDX-License-Identifier: Apache-2.0
/**
 * The canvas fly-through kind (docs/spec/fly-through.md, 10): boards anywhere on a plane, the camera
 * panning, zooming and turning between them; a DOM layer, SVG stills and the boards' planes.
 */
import type { CanvasFlyThrough } from '../../types-fly-through'
import type { FlyThroughKindModule } from '../kind'
import { svgDataUrl } from '../../utils/generated-icon'
import { canvasPlanes, rememberCanvas } from './camera'
import { onFlyThroughFaces, type FlyThroughFaces } from '../faces'
import { mountCanvas, type CanvasLayerFaces } from './layer'
import { canvasStillSvg } from './paint'

/** a still at most this many px a side is a thumbnail: drawn in the light mode */
const LIGHT_STILL = 640

/** Edit-mode pictures on the other boards' cards, at the current camera position. */
function editFaces(): CanvasLayerFaces {
  let faces: FlyThroughFaces | null = null
  const draw: CanvasLayerFaces['draw'] = ({ box, el }, t) => {
    if (!box.card) return
    const face = el.firstElementChild as HTMLElement | null
    if (face) face.style.visibility = box.card.index === Math.round(t) ? 'hidden' : ''
  }
  return {
    draw,
    register(layer, rebuild) {
      onFlyThroughFaces(layer, (next) => {
        faces = next
        rebuild()
      })
    },
    show(nodes, track, time) {
      const asked = faces
      if (!asked) return
      for (const node of nodes) {
        const { box, el } = node
        const card = box.card
        if (!card) continue
        void asked(card.index).then((url) => {
          if (!url || faces !== asked) return
          const img = el.ownerDocument.createElement('img')
          img.alt = ''
          img.src = url
          // A circle's slide is the frame inscribed in it.
          const w = track.width * card.scale
          const h = track.height * card.scale
          img.style.cssText =
            card.shape === 'circle'
              ? `position:absolute;left:${(box.width - w) / 2}px;top:${(box.height - h) / 2}px;width:${w}px;height:${h}px`
              : 'position:absolute;inset:0;width:100%;height:100%'
          el.replaceChildren(img)
          draw(node, time())
        })
      }
    },
  }
}

export const kind: FlyThroughKindModule = {
  mount(host, flyThrough, track, frame) {
    return mountCanvas(
      host,
      flyThrough,
      track,
      frame,
      frame.mode === 'edit' && !frame.light ? editFaces() : undefined,
    )
  },
  async still(flyThrough, track, t, size) {
    const canvas = flyThrough as CanvasFlyThrough
    rememberCanvas(track, canvas)
    const light = Math.max(size.width, size.height) <= LIGHT_STILL
    return svgDataUrl(await canvasStillSvg(canvas, track, t, size, light))
  },
  planes: canvasPlanes,
}
