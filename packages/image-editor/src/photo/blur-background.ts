// SPDX-License-Identifier: Apache-2.0
// Blur Background's pixels (docs/spec/image-editor.md, Blur Background and Remove Scratches &
// Dust): a lens blur of the background, the subject kept by the cut-out model's mask. The
// filter is made for one mask, so it runs where the mask is (the page, or the op's thread),
// never in the filter worker, which loads filters by their module's name.
import { blurValues, within } from '../filters/blur'
import { defineFilter, type Field, type FilterDef } from '../filters/def'
import type { Pixels } from '../pixels'
import { scaleMask } from '../selection'

/** a 0–255 mask a pixel, the subject's (the cut-out model's answer) */
interface SubjectMask {
  width: number
  height: number
  data: Uint8Array
}

/** the disc's largest radius at the size it is blurred at: a larger blur runs on a reduced copy */
const MAX_DISC = 8
const GAMMA = 2.2
/** 0–255 to linear light, so a highlight spreads into a bright disc as through a lens */
const LINEAR = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** GAMMA)
/** keeps a region with no weighted pixel at all (all subject) from dividing by nothing */
const FLOOR = 1e-3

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
  const planes = [0, 1, 2, 3].map(() => new Float64Array(w * h))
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
  // the disc as rows of a running sum: each row of the disc one subtraction
  const disc = (plane: Float64Array): Float64Array => {
    const sums = new Float64Array(h * (w + 1))
    for (let y = 0; y < h; y++) {
      let s = 0
      for (let x = 0; x < w; x++) sums[y * (w + 1) + x + 1] = s += plane[y * w + x]!
    }
    const out = new Float64Array(w * h)
    for (let y = 0; y < h; y++)
      for (let dy = -R; dy <= R; dy++) {
        const sy = y + dy
        if (sy < 0 || sy >= h) continue
        const hw = half[dy + R]!
        const row = sy * (w + 1)
        for (let x = 0; x < w; x++)
          out[y * w + x]! += sums[row + Math.min(w, x + hw + 1)]! - sums[row + Math.max(0, x - hw)]!
      }
    return out
  }
  const [rs, gs, bs, ws] = planes.map(disc) as [
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
  ]
  const small = new Float32Array(w * h * 3)
  for (let q = 0; q < w * h; q++) {
    const total = ws[q]!
    if (!total) continue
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

const FIELDS: readonly Field[] = [
  { key: 'blur', kind: 'range', min: 0, max: 100, px: true },
  { key: 'feather', kind: 'range', min: 0, max: 20, px: true },
  { key: 'blurSubject', kind: 'check' },
]

/** Blur Background for the subject `mask`; the preview's scaled copy gets the mask scaled to it */
export function blurBackgroundFilter(mask: SubjectMask): FilterDef {
  return defineFilter({
    name: 'blurBackground',
    defaults: () => ({ blur: 20, feather: 4, blurSubject: false as boolean }),
    fields: FIELDS,
    render: (values) => (src, dst) => {
      const { width, height } = src
      const n = width * height
      const m = scaleMask(mask.data, mask.width, mask.height, width, height)
      const invert = values.blurSubject === true
      // the side that is blurred counts; the other is kept out of its average (no halo)
      const weight = new Float32Array(n)
      const soft = new Float32Array(n)
      for (let q = 0; q < n; q++) {
        soft[q] = m[q]! / 255
        weight[q] = invert ? soft[q]! : 1 - soft[q]!
      }
      const blurred = lensBlur(src, within(values.blur, 0, 100), weight)
      const feather = within(values.feather, 0, 20)
      if (feather > 0) blurValues(soft, width, height, feather / 2)
      const s = src.data
      const d = dst.data
      for (let q = 0; q < n; q++) {
        const keep = invert ? 1 - soft[q]! : soft[q]!
        for (let c = 0; c < 3; c++)
          d[q * 4 + c] = keep * s[q * 4 + c]! + (1 - keep) * blurred[q * 3 + c]!
        d[q * 4 + 3] = s[q * 4 + 3]!
      }
    },
  })
}
