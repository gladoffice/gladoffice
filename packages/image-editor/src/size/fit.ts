// SPDX-License-Identifier: Apache-2.0
// Fit canvas to content (docs/spec/image-editor.md, Fit canvas to content): the canvas cut
// to the smallest box holding every pixel layer's content (alpha above 0), as one undo step.
// Layers keep no pixels beyond the canvas, so the box only ever shrinks it.
import type { PictureDoc } from '../doc'
import { translate } from '../text/affine'
import { cropPixels } from '../tools/select/crop-frame'
import { resizeMapped } from './map-texts'

/** trims the fully transparent edges of the picture; nothing when it is empty or already fits */
export function fitCanvas(doc: PictureDoc): void {
  const { width, height } = doc
  let [x0, y0, x1, y1] = [width, height, 0, 0]
  for (const layer of doc.layers) {
    if (layer.kind) continue
    const d = layer.pixels.data
    for (let y = 0; y < height; y++)
      for (let x = 0, i = y * width * 4 + 3; x < width; x++, i += 4)
        if (d[i]) {
          if (x < x0) x0 = x
          if (x >= x1) x1 = x + 1
          if (y < y0) y0 = y
          if (y >= y1) y1 = y + 1
        }
  }
  if (x1 <= x0 || (x0 === 0 && y0 === 0 && x1 === width && y1 === height)) return
  const w = x1 - x0
  const h = y1 - y0
  let selection: Uint8Array | null = null
  if (doc.selection) {
    selection = new Uint8Array(w * h)
    for (let y = 0; y < h; y++)
      selection.set(doc.selection.subarray((y0 + y) * width + x0, (y0 + y) * width + x1), y * w)
    if (!selection.some(Boolean)) selection = null
  }
  resizeMapped(
    doc,
    w,
    h,
    (p) => cropPixels(p, x0, y0, w, h, 0),
    'fitCanvas',
    translate(-x0, -y0),
    selection,
  )
}
