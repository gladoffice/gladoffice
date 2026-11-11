// SPDX-License-Identifier: Apache-2.0
// Remove background on a layer (docs/spec/picture-editor.md, Tools): the shared dialog
// works on at most 2048 px, so its result's alpha is scaled back up and limits the layer's
// alpha; the layer keeps its own colours at full size.
import { sample, type Pixels } from './pixels'

export function applyAlpha(layer: Pixels, result: { width: number; height: number; data: Uint8ClampedArray }): void {
  const kx = result.width / layer.width
  const ky = result.height / layer.height
  for (let y = 0; y < layer.height; y++)
    for (let x = 0; x < layer.width; x++) {
      const sx = Math.min(result.width - 1, Math.max(0, (x + 0.5) * kx - 0.5))
      const sy = Math.min(result.height - 1, Math.max(0, (y + 0.5) * ky - 0.5))
      const a = sample(result, sx, sy)[3]!
      const i = (y * layer.width + x) * 4 + 3
      layer.data[i] = Math.min(layer.data[i]!, a)
    }
}
