// SPDX-License-Identifier: Apache-2.0
// Blur Background's pixels (docs/spec/image-editor.md, Blur Background and Remove Scratches &
// Dust): a lens blur of the background, the subject kept by the cut-out model's mask. The
// filter (`src/filters/blur-background.ts`) carries the mask as its data into the filter worker.
import { blurValues } from '../filters/blur'
import type { FilterData } from '../filters/def'
import { scaleMask } from '../agent/cut-out'
import type { Pixels } from '../pixels'

/** the disc's largest radius at the size it is blurred at: a larger blur runs on a reduced copy */
const MAX_DISC = 8
const GAMMA = 2.2
/** 0–255 to linear light, so a highlight spreads into a bright disc as through a lens */
const LINEAR = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** GAMMA)
/**
 * keeps a region with no weighted pixel at all (all subject) from dividing by nothing; small
 * enough that the subject's pixels add no visible halo where any background is near
 */
const FLOOR = 1e-6

/**
 * `src`'s colours blurred by a flat disc of `radius` px, in linear light, each pixel counted
 * by `weight` (0–1) times its alpha; as 0–255 RGB triples, one a pixel
 */
export function lensBlur(src: Pixels, radius: number, weight?: Float32Array): Float32Array {
  const { width: W, height: H, data } = src
  const n = Math.max(1, Math.ceil(radius / MAX_DISC))
  const r = radius / n
  const w = Math.ceil(W / n)
  const h = Math.ceil(H / n)
  // the reduced copy: each cell the weighted sum of its n × n pixels (the disc divides by the weights)
  const planes: Float32Array[] = [0, 1, 2, 3].map(() => new Float32Array(w * h))
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const q = y * W + x
      const a = (data[q * 4 + 3]! / 255) * ((weight ? weight[q]! : 1) + FLOOR)
      if (!a) continue
      const cell = Math.floor(y / n) * w + Math.floor(x / n)
      for (let c = 0; c < 3; c++) planes[c]![cell]! += LINEAR[data[q * 4 + c]!]! * a
      planes[3]![cell]! += a
    }
  const R = Math.floor(r)
  const half = Int32Array.from({ length: 2 * R + 1 }, (_, i) =>
    Math.floor(Math.sqrt(Math.max(0, r * r - (i - R) ** 2))),
  )
  // the disc as rows of a running sum, each source row adding its stretch to the rows it
  // reaches; the sum is 64-bit, so a stretch of floor-weighted subject pixels beside bright
  // background is not lost to rounding (one row at a time keeps the memory to the planes)
  const sums = new Float64Array(w + 1)
  const disc = (plane: Float32Array): Float32Array => {
    const out = new Float32Array(w * h)
    for (let sy = 0; sy < h; sy++) {
      for (let x = 0; x < w; x++) sums[x + 1] = sums[x]! + plane[sy * w + x]!
      for (let dy = -R; dy <= R; dy++) {
        const y = sy - dy
        if (y < 0 || y >= h) continue
        const hw = half[dy + R]!
        for (let x = 0; x < w; x++)
          out[y * w + x]! += sums[Math.min(w, x + hw + 1)]! - sums[Math.max(0, x - hw)]!
      }
    }
    return out
  }
  for (let c = 0; c < 4; c++) planes[c] = disc(planes[c]!)
  const [rs, gs, bs, ws] = planes as [Float32Array, Float32Array, Float32Array, Float32Array]
  const small = new Float32Array(w * h * 3)
  for (let q = 0; q < w * h; q++) {
    const total = ws[q]!
    if (!(total > 0)) continue
    small[q * 3] = 255 * (rs[q]! / total) ** (1 / GAMMA)
    small[q * 3 + 1] = 255 * (gs[q]! / total) ** (1 / GAMMA)
    small[q * 3 + 2] = 255 * (bs[q]! / total) ** (1 / GAMMA)
  }
  if (n === 1) return small
  // back to the picture's size, bilinear
  const out = new Float32Array(W * H * 3)
  for (let y = 0; y < H; y++) {
    const sy = Math.min(h - 1, Math.max(0, (y + 0.5) / n - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(h - 1, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1, Math.max(0, (x + 0.5) / n - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(w - 1, x0 + 1)
      const fx = sx - x0
      for (let c = 0; c < 3; c++) {
        const top = small[(y0 * w + x0) * 3 + c]! * (1 - fx) + small[(y0 * w + x1) * 3 + c]! * fx
        const bottom = small[(y1 * w + x0) * 3 + c]! * (1 - fx) + small[(y1 * w + x1) * 3 + c]! * fx
        out[(y * W + x) * 3 + c] = top * (1 - fy) + bottom * fy
      }
    }
  }
  return out
}

/** whether the model found a subject: some pixel at least half the subject's */
export const hasSubject = (mask: ArrayLike<number>): boolean => {
  for (let q = 0; q < mask.length; q++) if (mask[q]! >= 128) return true
  return false
}

/**
 * `src` with its background (or with `invert`, its subject) lens-blurred by `blur` px, the
 * subject `mask` scaled to it and softened by `feather` px mixing the two
 */
export function blurBehind(
  src: Pixels,
  dst: Pixels,
  mask: FilterData,
  { blur, feather, invert }: { blur: number; feather: number; invert: boolean },
): void {
  const { width, height } = src
  const n = width * height
  const m = scaleMask(mask.data, mask.width, mask.height, width, height)
  // the side that is blurred counts; the other is kept out of its average (no halo)
  const weight = new Float32Array(n)
  const soft = new Float32Array(n)
  for (let q = 0; q < n; q++) {
    soft[q] = m[q]! / 255
    weight[q] = invert ? soft[q]! : 1 - soft[q]!
  }
  const blurred = lensBlur(src, blur, weight)
  if (feather > 0) blurValues(soft, width, height, feather / 2)
  const s = src.data
  const d = dst.data
  for (let q = 0; q < n; q++) {
    const keep = invert ? 1 - soft[q]! : soft[q]!
    for (let c = 0; c < 3; c++)
      d[q * 4 + c] = keep * s[q * 4 + c]! + (1 - keep) * blurred[q * 3 + c]!
    d[q * 4 + 3] = s[q * 4 + 3]!
  }
}
