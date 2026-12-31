// SPDX-License-Identifier: Apache-2.0
/**
 * Remove Background › One-click remove (docs/spec/editors.md, Remove Background): the
 * pure steps around the model. The picture goes in as a 320 × 320 tensor normalised as
 * U²-Net expects (rembg's preprocessing); the model's saliency map comes back min-max
 * normalised, scaled to the picture with bilinear sampling and feathered a little, and
 * becomes the picture's alpha. No DOM, so the worker and the tests share it.
 */
import type { Pixels } from './colour'

/** the model's input side (U²-Net small takes 320 × 320) */
export const MODEL_SIZE = 320
/** the desktop app's larger model's (BiRefNet lite, docs/spec/desktop.md, Larger AI models) */
export const LARGER_SIZE = 1024
const MEAN = [0.485, 0.456, 0.406] as const
const STD = [0.229, 0.224, 0.225] as const

/**
 * For each target index along one axis, the source indices and weights that make it: the
 * area each target pixel covers when shrinking, bilinear between the two nearest centres
 * when growing.
 */
function axis(from: number, to: number): { index: Int32Array; weight: Float32Array; taps: number } {
  const scale = from / to
  if (scale > 1) {
    const taps = Math.ceil(scale) + 1
    const index = new Int32Array(to * taps)
    const weight = new Float32Array(to * taps)
    for (let d = 0; d < to; d++) {
      const start = d * scale
      const end = start + scale
      let k = 0
      for (let s = Math.floor(start); s < end && s < from && k < taps; s++, k++) {
        index[d * taps + k] = s
        weight[d * taps + k] = (Math.min(end, s + 1) - Math.max(start, s)) / scale
      }
    }
    return { index, weight, taps }
  }
  const index = new Int32Array(to * 2)
  const weight = new Float32Array(to * 2)
  for (let d = 0; d < to; d++) {
    const s = Math.min(Math.max((d + 0.5) * scale - 0.5, 0), from - 1)
    const s0 = Math.floor(s)
    const s1 = Math.min(s0 + 1, from - 1)
    const f = s - s0
    index[d * 2] = s0
    index[d * 2 + 1] = s1
    weight[d * 2] = 1 - f
    weight[d * 2 + 1] = f
  }
  return { index, weight, taps: 2 }
}

/**
 * Resample `channels` interleaved planes of `width × height` floats to `toWidth × toHeight`
 * (separable: rows first, then columns).
 */
export function resample(
  source: ArrayLike<number>,
  width: number,
  height: number,
  channels: number,
  toWidth: number,
  toHeight: number,
): Float32Array {
  const ax = axis(width, toWidth)
  const rows = new Float32Array(toWidth * height * channels)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < toWidth; x++)
      for (let c = 0; c < channels; c++) {
        let sum = 0
        for (let k = 0; k < ax.taps; k++) {
          const w = ax.weight[x * ax.taps + k]!
          if (w) sum += w * source[(y * width + ax.index[x * ax.taps + k]!) * channels + c]!
        }
        rows[(y * toWidth + x) * channels + c] = sum
      }
  const ay = axis(height, toHeight)
  const out = new Float32Array(toWidth * toHeight * channels)
  for (let y = 0; y < toHeight; y++)
    for (let k = 0; k < ay.taps; k++) {
      const w = ay.weight[y * ay.taps + k]!
      if (!w) continue
      const row = ay.index[y * ay.taps + k]! * toWidth * channels
      const target = y * toWidth * channels
      for (let i = 0; i < toWidth * channels; i++)
        out[target + i] = out[target + i]! + w * rows[row + i]!
    }
  return out
}

/**
 * The model's input: the picture's colours (alpha ignored) at `size × size`, divided by
 * their largest value (`white` when given), then ImageNet's mean and deviation per channel, planar
 * (1 × 3 × size × size).
 */
export function modelInput(
  { width, height, data }: Pixels,
  size = MODEL_SIZE,
  white?: number,
): Float32Array {
  const rgb = new Float32Array(width * height * 3)
  for (let p = 0; p < width * height; p++) {
    rgb[p * 3] = data[p * 4]!
    rgb[p * 3 + 1] = data[p * 4 + 1]!
    rgb[p * 3 + 2] = data[p * 4 + 2]!
  }
  const small = resample(rgb, width, height, 3, size, size)
  let max = white ?? 1e-6
  if (!white) for (const v of small) if (v > max) max = v
  const plane = size * size
  const input = new Float32Array(plane * 3)
  for (let p = 0; p < plane; p++)
    for (let c = 0; c < 3; c++)
      input[c * plane + p] = (small[p * 3 + c]! / max - MEAN[c]!) / STD[c]!
  return input
}

/** soften the cut by a box blur of `radius` pixels, rows then columns */
export function feather(mask: Float32Array, width: number, height: number, radius: number) {
  if (radius < 1) return mask
  const blur = (
    from: Float32Array,
    to: Float32Array,
    n: number,
    lines: number,
    step: number,
    next: number,
  ) => {
    for (let l = 0; l < lines; l++) {
      const base = l * next
      for (let i = 0; i < n; i++) {
        let sum = 0
        let count = 0
        for (let j = Math.max(0, i - radius); j <= Math.min(n - 1, i + radius); j++) {
          sum += from[base + j * step]!
          count++
        }
        to[base + i * step] = sum / count
      }
    }
  }
  const across = new Float32Array(mask.length)
  blur(mask, across, width, height, 1, width)
  const out = new Float32Array(mask.length)
  blur(across, out, height, width, width, 1)
  return out
}

/**
 * The picture's alpha from the model's first output (`size × size` saliency): stretched to
 * 0–1 (unless the model gives probabilities, which a stretch would turn into a subject where
 * there is none), scaled to `width × height` (bilinear), feathered by a pixel per 640 of the
 * longer side (for a map of 320; a finer one needs less), near-0 and near-1 snapped so the
 * background is fully clear. 0–255 per pixel.
 */
export function subjectMask(
  output: ArrayLike<number>,
  width: number,
  height: number,
  size = MODEL_SIZE,
  stretch = true,
): Uint8ClampedArray {
  let min = stretch ? Infinity : 0
  let max = stretch ? -Infinity : 1
  for (let i = 0; stretch && i < size * size; i++) {
    const v = output[i]!
    if (v < min) min = v
    if (v > max) max = v
  }
  const range = Math.max(max - min, 1e-6)
  const small = new Float32Array(size * size)
  for (let i = 0; i < small.length; i++) small[i] = (output[i]! - min) / range
  const radius = Math.round((Math.max(width, height) / 640) * (MODEL_SIZE / size))
  const mask = feather(resample(small, size, size, 1, width, height), width, height, radius)
  const alpha = new Uint8ClampedArray(width * height)
  for (let i = 0; i < alpha.length; i++) {
    const m = mask[i]!
    alpha[i] = m < 0.02 ? 0 : m > 0.98 ? 255 : Math.round(m * 255)
  }
  return alpha
}

/** multiply the picture's alpha by the mask (in place) */
export function applyMask(pixels: Pixels, mask: Uint8ClampedArray): void {
  const { data } = pixels
  for (let p = 0; p < mask.length; p++)
    data[p * 4 + 3] = Math.round((data[p * 4 + 3]! * mask[p]!) / 255)
}
