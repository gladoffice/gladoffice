// SPDX-License-Identifier: Apache-2.0
// Out of pixels.ts, which the first open loads (docs/spec/image-editor.md, Budgets).
import { blank, sample, type Pixels } from './pixels'

/** `src` scaled (bilinear) to fit in `width` × `height`, centred on a transparent picture */
export function fitInto(src: Pixels, width: number, height: number): Pixels {
  const k = Math.min(1, width / src.width, height / src.height)
  const w = Math.max(1, Math.round(src.width * k))
  const h = Math.max(1, Math.round(src.height * k))
  const out = blank(width, height)
  const ox = Math.floor((width - w) / 2)
  const oy = Math.floor((height - h) / 2)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = sample(src, ((x + 0.5) / w) * src.width - 0.5, ((y + 0.5) / h) * src.height - 0.5)
      const i = ((y + oy) * width + x + ox) * 4
      out.data.set(px, i)
    }
  return out
}
