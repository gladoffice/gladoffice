// SPDX-License-Identifier: Apache-2.0
// Filter › Film grain (docs/spec/image-editor.md, More adjustments and filters → Film grain and
// Vignette): a blurred noise field that clumps at Size pixels, weighted by luma as on film. The
// noise is a hash of the pixel's place and a fixed seed, so a preview, OK and a repeat agree.
import { blurValues, within } from './blur'
import { defineFilter, type FilterValues } from './def'
import type { Pixels } from '../pixels'

/** the grain's spread (σ, in levels) on a midtone at Amount 100 % */
const STRENGTH = 24
const SEED = 0x5f3759df
/** the spread of a uniform value in [−1, 1) */
const UNIFORM_SIGMA = 1 / Math.sqrt(3)

/** a hash of (x, y, layer) as a number in [−1, 1) (lowbias32) */
function hash(x: number, y: number, layer: number): number {
  let k = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(layer + 1, 0x9e3779b9)
  k ^= SEED
  k = Math.imul(k ^ (k >>> 16), 0x7feb352d)
  k = Math.imul(k ^ (k >>> 15), 0x846ca68b)
  return ((k ^ (k >>> 16)) >>> 0) / 2147483648 - 1
}

/** how much blurring with σ `sigma` narrows white noise's spread: √Σk² of blurValues' kernel */
function narrowing(sigma: number): number {
  const side = 2 * Math.ceil(4 * sigma + 2) + 1
  const impulse = new Float32Array(side * side)
  impulse[(side * side - 1) / 2] = 1
  blurValues(impulse, side, side, sigma)
  let sum = 0
  for (const k of impulse) sum += k * k
  return Math.sqrt(sum)
}

/** how steeply a blurred field is pushed towards ±1: blurred noise alone reads as soft blotches */
const STEEP = 1.4
/** the weight of the half-size grains under grain over 2 px */
const MID = 0.8

/**
 * the grain's contrast curve for a size, as a function of a unit-spread field that keeps unit
 * spread: a blend (by how far the size is past a pixel) of the field and tanh of it, which gives
 * the clumps the crisp edges of real grains
 */
function contrastCurve(size: number): (g: number) => number {
  const t = Math.min(1, Math.max(0, (size - 1) / 2))
  const curve = (g: number) => (1 - t) * g + t * Math.tanh(STEEP * g)
  // the curve's spread over a normal distribution (a blurred field is near normal)
  let sum = 0
  let weights = 0
  for (let g = -5; g <= 5; g += 0.01) {
    const w = Math.exp((-g * g) / 2)
    sum += w * curve(g) ** 2
    weights += w
  }
  const k = 1 / Math.sqrt(sum / weights)
  return (g) => curve(g) * k
}

/**
 * Fills `plane` with noise of unit spread that clumps at `size` px: white noise blurred with
 * σ size / 3, scaled back to unit spread and given crisp edges (contrastCurve). Below a pixel
 * the grains average inside the pixel, so it is the pixel's own value weakened by `size` (σ
 * shrinks as 1 / √(grains a pixel holds)): a reduced copy keeps the look. The plane's first
 * row is the picture's row `top`.
 */
function grainField(
  plane: Float32Array,
  width: number,
  height: number,
  layer: number,
  size: number,
  top: number,
): void {
  if (size <= 1) {
    const k = size / UNIFORM_SIGMA
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) plane[y * width + x] = hash(x, y + top, layer) * k
    return
  }
  const sigma = size / 4
  const curve = contrastCurve(size)
  // the noise goes on past the edges: blurValues repeats its border values, which would
  // strengthen the grain along the edges (and on a tiny picture everywhere). The margin is
  // wider than the blur's kernel (3σ), so a band's rows are blurred exactly as the whole
  // picture's: the bands of `applyGrain` meet without a seam
  const m = Math.ceil(2 * size) + 2
  const w = width + 2 * m
  const h = height + 2 * m
  const padded = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) padded[y * w + x] = hash(x - m, y - m + top, layer)
  blurValues(padded, w, h, sigma)
  const k = 1 / (UNIFORM_SIGMA * narrowing(sigma))
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) plane[y * width + x] = curve(padded[(y + m) * w + x + m]! * k)
}

/**
 * Fills `grain` with the grain of unit spread for channel `c`: the grains of `size`, those of
 * half the size under large grain (film has every size up to the largest; one size alone reads
 * as a pattern) and, by `rough`, a fine layer a pixel across, over the picture's rows from
 * `top`. `layer` is working space; both may be longer than the plane.
 */
function grainPlane(
  grain: Float32Array,
  layer: Float32Array,
  width: number,
  height: number,
  c: number,
  size: number,
  rough: number,
  top = 0,
): void {
  const n = width * height
  const mid = size > 2 ? MID : 0
  const add = (weight: number) => {
    for (let p = 0; p < n; p++) grain[p]! += weight * layer[p]!
  }
  grainField(grain, width, height, c, size, top)
  if (mid) {
    grainField(layer, width, height, c + 3, size / 2, top)
    add(mid)
  }
  if (rough) {
    grainField(layer, width, height, c + 6, Math.min(size, 1), top)
    add(rough)
  }
  const norm = 1 / Math.sqrt(1 + mid * mid + rough * rough)
  for (let p = 0; p < n; p++) grain[p]! *= norm
}

/**
 * the spread left of the grain of `size` (full picture px) when the picture is reduced by
 * `scale`: each pixel of the copy is the mean of a block of the full picture's, measured on a
 * patch of 24 × 24 such blocks
 */
function reducedSpread(size: number, scale: number, rough: number): number {
  const k = Math.max(1, Math.min(16, Math.round(1 / scale)))
  const side = 24 * k
  const grain = new Float32Array(side * side)
  grainPlane(grain, new Float32Array(side * side), side, side, 0, size, rough)
  let sum = 0
  for (let by = 0; by < side; by += k)
    for (let bx = 0; bx < side; bx += k) {
      let mean = 0
      for (let y = by; y < by + k; y++)
        for (let x = bx; x < bx + k; x++) mean += grain[y * side + x]!
      sum += (mean / (k * k)) ** 2
    }
  return Math.sqrt(sum / 576)
}

export default defineFilter({
  name: 'filmGrain',
  defaults: () => ({ amount: 25, size: 1.5, roughness: 50, monochromatic: true as boolean }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'size', kind: 'range', min: 0.5, max: 8, step: 0.1, px: true },
    { key: 'roughness', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'monochromatic', kind: 'check' },
  ],
  render: (values) => (src, dst, progress) => {
    let amount = (within(values.amount, 0, 100) / 100) * STRENGTH
    // the zoomed preview and a thumbnail pass a size below the field's least
    const size = within(values.size, 0.01, 8)
    // Roughness mixes in a fine layer a pixel across (30 % at the default 50)
    const rough = (within(values.roughness, 0, 100) / 100) * 0.6
    const { width, height } = src
    const s = src.data
    const d = dst.data
    d.set(s)
    if (!amount || !width || !height) return
    // a reduced copy (the zoomed preview, a Looks thumbnail) says by how much: its grain gets
    // the spread the full picture's grain keeps when reduced, which the copy's own texture,
    // already averaged into its pixels, does not have
    // not a field: only a reduced copy's caller sets it (filter.ts, Looks)
    const scale = within((values as FilterValues).scale ?? 1, 0.001, 1)
    if (scale < 1) amount *= reducedSpread(size / scale, scale, rough) / Math.min(1, size)
    const channels = values.monochromatic === false ? 3 : 1
    addGrain(src, dst, { amount, size, rough, channels }, bandRows(width), progress)
  },
})

/** a band's rows: about 2 M pixels (8 MB a plane), at least 64 rows, so the margins stay a small share */
const bandRows = (width: number) => Math.max(64, Math.floor(2_000_000 / width))

/**
 * Adds the grain to `dst` (a copy of `src`) a band of `rows` rows at a time: each band's
 * planes are made with their own margins (grainField), so the result is the same, byte for
 * byte, whatever the band, and a 24 MP picture needs a band's planes, not several of its own
 * size (Film grain and Vignette › Large pictures)
 */
export function addGrain(
  src: Pixels,
  dst: Pixels,
  o: { amount: number; size: number; rough: number; channels: number },
  rows: number,
  progress?: (share: number) => void,
): void {
  const { width, height } = src
  const s = src.data
  const d = dst.data
  const band = Math.min(rows, height)
  const grain = new Float32Array(width * band)
  const layer = new Float32Array(width * band)
  for (let top = 0; top < height; top += band) {
    const h = Math.min(band, height - top)
    for (let c = 0; c < o.channels; c++) {
      grainPlane(grain, layer, width, h, c, o.size, o.rough, top)
      const [from, to] = o.channels === 1 ? [0, 3] : [c, c + 1]
      for (let p = 0, i = top * width * 4; p < width * h; p++, i += 4) {
        const l = (0.299 * s[i]! + 0.587 * s[i + 1]! + 0.114 * s[i + 2]!) / 255
        const n = o.amount * 4 * l * (1 - l) * grain[p]!
        for (let k = i + from; k < i + to; k++) d[k] = s[k]! + n
      }
    }
    progress?.((top + h) / height)
  }
}
