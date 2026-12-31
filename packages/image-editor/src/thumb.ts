// SPDX-License-Identifier: Apache-2.0
// A layer's thumbnail (docs/spec/image-editor.md, Look › Layers): a small picture of its
// pixels (nearest pixels), drawn into a canvas. The Layers lists and the frame strip use it.
import { partIn, type Pixels } from './pixels'

/** a small picture of `p` (nearest pixels), at most `size` px a side, drawn into `canvas` */
export function drawThumb(canvas: HTMLCanvasElement, p: Pixels, size = 32): void {
  const c = canvas.getContext('2d')
  if (!c || !p.width) return
  const k = Math.max(p.width, p.height) / size
  const w = Math.max(1, Math.round(p.width / k))
  const h = Math.max(1, Math.round(p.height / k))
  canvas.width = w
  canvas.height = h
  const data = new Uint8ClampedArray(w * h * 4)
  const held = partIn(p, [0, 0, p.width, p.height])
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = Math.min(p.width - 1, Math.floor((x + 0.5) * k))
      const py = Math.min(p.height - 1, Math.floor((y + 0.5) * k))
      if (!held || px < held.at[0] || py < held.at[1] || px >= held.at[2] || py >= held.at[3])
        continue
      const from = ((py - held.at[1]) * held.from.width + px - held.at[0]) * 4
      data.set(held.from.data.subarray(from, from + 4), (y * w + x) * 4)
    }
  c.putImageData(new ImageData(data, w, h), 0, 0)
}

/**
 * A Svelte attachment drawing `source()` into its canvas, again whenever `version()` moves
 * (`{@attach layerThumb(() => layer.pixels, () => ctx.version)}`).
 */
export const layerThumb =
  (source: () => Pixels, version: () => unknown) =>
  (canvas: HTMLCanvasElement): void => {
    void version()
    drawThumb(canvas, source())
  }
