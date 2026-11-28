// SPDX-License-Identifier: Apache-2.0
// Choose a tracing preset from sampled colour and local detail.
import type { ImageKind, Rgba } from './types'

export function detectKind({ width, height, data }: Rgba): ImageKind {
  const stride = Math.max(1, Math.ceil(Math.max(width, height) / 128))
  const across = stride * 4
  const down = across * width
  const histogram = new Uint32Array(4096)
  let opaque = 0
  let compared = 0
  let flat = 0
  let chroma = 0
  let paper = 0
  let ink = 0

  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const p = (y * width + x) * 4
      if (data[p + 3]! < 128) continue
      opaque++
      const r = data[p]!
      const g = data[p + 1]!
      const b = data[p + 2]!
      const bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
      histogram[bin] = histogram[bin]! + 1
      const spread = Math.max(r, g, b) - Math.min(r, g, b)
      chroma += spread
      const lightness = (299 * r + 587 * g + 114 * b) / 1000
      if (spread <= 16 && lightness >= 170) paper++
      if (spread <= 16 && lightness <= 90) ink++

      if (
        x >= stride &&
        y >= stride &&
        data[p - across + 3]! >= 128 &&
        data[p - down + 3]! >= 128
      ) {
        compared++
        if (
          r === data[p - across] &&
          r === data[p - down] &&
          g === data[p - across + 1] &&
          g === data[p - down + 1] &&
          b === data[p - across + 2] &&
          b === data[p - down + 2]
        )
          flat++
      }
    }
  }

  if (opaque === 0) return 'flat'
  const ranked = histogram
    .filter((count) => count > 0)
    .sort()
    .reverse()
  const top8 = ranked.subarray(0, 8).reduce((sum, n) => sum + n, 0) / opaque
  const top16 = ranked.subarray(0, 16).reduce((sum, n) => sum + n, 0) / opaque
  const flatShare = flat / Math.max(1, compared)
  const opaqueShare = opaque / (Math.ceil(width / stride) * Math.ceil(height / stride))

  if (ranked.length <= 4) return 'flat'
  if (chroma / opaque < 12 && paper / opaque > 0.5 && ink / opaque > 0.015 && ink / opaque < 0.35) {
    return 'lineart'
  }
  if (top8 > 0.9 && (flatShare > 0.55 || opaqueShare < 0.65)) return 'flat'
  if (top16 > 0.57 || flatShare > 0.14 || opaqueShare < 0.7) return 'illustration'
  return 'photo'
}
