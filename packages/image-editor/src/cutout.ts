// SPDX-License-Identifier: Apache-2.0
// Remove background on a layer (docs/spec/image-editor.md, Tools): the shared dialog
// works on at most 2048 px, so its result's alpha is scaled back up and limits the layer's
// alpha; the layer keeps its own colours at full size.
import type { Pixels } from './pixels'

export function applyAlpha(
  layer: Pixels,
  result: { width: number; height: number; data: Uint8ClampedArray },
): void {
  // bilinear, the alpha alone: up to 16.8 million pixels on the page, where a full colour
  // sample for each took seconds
  const scaled = (size: number, from: number) =>
    Float64Array.from({ length: size }, (_, i) =>
      Math.min(from - 1, Math.max(0, ((i + 0.5) * from) / size - 0.5)),
    )
  const xs = scaled(layer.width, result.width)
  const ys = scaled(layer.height, result.height)
  const { data, width } = result
  for (let y = 0, i = 3; y < layer.height; y++) {
    const y0 = Math.floor(ys[y]!)
    const fy = ys[y]! - y0
    const top = y0 * width
    const bottom = fy ? top + width : top
    for (let x = 0; x < layer.width; x++, i += 4) {
      const x0 = Math.floor(xs[x]!)
      const fx = xs[x]! - x0
      const x1 = fx ? x0 + 1 : x0
      const above = data[(top + x0) * 4 + 3]! * (1 - fx) + data[(top + x1) * 4 + 3]! * fx
      const under = data[(bottom + x0) * 4 + 3]! * (1 - fx) + data[(bottom + x1) * 4 + 3]! * fx
      layer.data[i] = Math.min(layer.data[i]!, above * (1 - fy) + under * fy)
    }
  }
}
