// SPDX-License-Identifier: Apache-2.0
// Onion skin (docs/spec/image-editor.md, Animation): the previous and next frames, each at
// 30 % opacity, over the current one on the view canvas only, while not playing. It never
// touches the document, the composite, Apply or an export.
import type { PictureDoc } from '../doc'
import { composite } from '../layers/composite'
import type { Layer } from '../pixels'
import { frameOfLayer, framesGroup, framesOf } from './frames'

const ONION_OPACITY = 0.3

/** the layers with `frame` alone visible (no shared layers): what onion skin draws of it */
function frameAlone(layers: readonly Layer[], frame: Layer): Layer[] {
  const group = framesGroup(layers)
  return layers.map((l) => ({
    ...l,
    visible: l === group || l === frame || (l.visible && frameOfLayer(layers, l) === frame),
  }))
}

/** the frames before and after `current` in play order (none past the ends) */
function neighbours(layers: readonly Layer[], current: Layer | undefined): Layer[] {
  const frames = framesOf(layers)
  const at = current ? frames.indexOf(current) : -1
  if (at < 0) return []
  return [frames[at - 1], frames[at + 1]].filter((f): f is Layer => !!f)
}

/** draws onion skin for `current` over the picture placed at x, y, w × h; `cache` keeps the frames' pictures */
export function drawOnion(
  ctx: CanvasRenderingContext2D,
  doc: PictureDoc,
  current: Layer | undefined,
  cache: WeakMap<Layer, { version: number; picture: HTMLCanvasElement }>,
  [x, y, w, h]: readonly [number, number, number, number],
): void {
  ctx.save()
  ctx.globalAlpha = ONION_OPACITY
  for (const frame of neighbours(doc.layers, current)) {
    let kept = cache.get(frame)
    if (!kept || kept.version !== doc.version) {
      const pixels = composite(frameAlone(doc.layers, frame), doc.width, doc.height)
      const picture = kept?.picture ?? document.createElement('canvas')
      picture.width = doc.width
      picture.height = doc.height
      picture
        .getContext('2d')
        ?.putImageData(
          new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, doc.width, doc.height),
          0,
          0,
        )
      cache.set(frame, (kept = { version: doc.version, picture }))
    }
    ctx.drawImage(kept.picture, x, y, w, h)
  }
  ctx.restore()
}
