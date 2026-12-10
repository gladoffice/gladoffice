// SPDX-License-Identifier: Apache-2.0
// How colourful a layer is (docs/spec/image-editor.md, Colorize): small, so the Filter menu's
// Colorize row can ask it without loading Auto Enhance's analysis.
import type { Pixels } from '../pixels'

/** at most this many pixels are read, evenly spread */
const SAMPLES = 1 << 16

/**
 * The mean chroma (max − min of a pixel's channels, 0–255) of the visible pixels, inside `mask`
 * when given; under 3 is black and white, as Auto Enhance measures it
 */
export function meanChroma({ width, height, data }: Pixels, mask?: Uint8Array | null): number {
  const n = width * height
  const step = Math.max(1, Math.floor(n / SAMPLES))
  let sum = 0
  let count = 0
  for (let p = 0; p < n; p += step) {
    const i = p * 4
    if (!data[i + 3] || (mask && !mask[p])) continue
    sum +=
      Math.max(data[i]!, data[i + 1]!, data[i + 2]!) -
      Math.min(data[i]!, data[i + 1]!, data[i + 2]!)
    count++
  }
  return count ? Math.round((sum / count) * 10) / 10 : 0
}

/** whether the layer has colour (Colorize is for black and white layers) */
export const hasColour = (p: Pixels): boolean => meanChroma(p) >= 3
