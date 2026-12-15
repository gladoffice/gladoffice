// SPDX-License-Identifier: Apache-2.0
// Filter › Film grain (docs/spec/image-editor.md, More adjustments and filters → Film grain and
// Vignette): a blurred noise field that clumps at Size pixels, weighted by luma as on film. The
// noise is a hash of the pixel's place and a fixed seed, so a preview, OK and a repeat agree.
import { blurValues, within } from './blur'
import { defineFilter } from './def'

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

/**
 * Fills `plane` with noise of unit spread that clumps at `size` px: white noise blurred with
 * σ size / 2. Below a pixel the grains average inside the pixel, so it is the pixel's own value
 * weakened by `size` (σ shrinks as 1 / √(grains a pixel holds)): a reduced copy keeps the look.
 */
function grainField(
  plane: Float32Array,
  width: number,
  height: number,
  layer: number,
  size: number,
): void {
  if (size <= 1) {
    const k = size / UNIFORM_SIGMA
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) plane[y * width + x] = hash(x, y, layer) * k
    return
  }
  // the noise goes on past the edges: blurValues repeats its border values, which would
  // strengthen the grain along the edges (and on a tiny picture everywhere)
  const m = Math.ceil(2 * size) + 2
  const w = width + 2 * m
  const h = height + 2 * m
  const padded = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) padded[y * w + x] = hash(x - m, y - m, layer)
  blurValues(padded, w, h, size / 2)
  const k = 1 / (UNIFORM_SIGMA * narrowing(size / 2))
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) plane[y * width + x] = padded[(y + m) * w + x + m]! * k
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
    const amount = (within(values.amount, 0, 100) / 100) * STRENGTH
    // the zoomed preview and a thumbnail pass a size below the field's least
    const size = within(values.size, 0.01, 8)
    const rough = (within(values.roughness, 0, 100) / 100) * 0.7
    const { width, height } = src
    const s = src.data
    const d = dst.data
    d.set(s)
    if (!amount || !width || !height) return
    const grain = new Float32Array(width * height)
    const fine = rough ? new Float32Array(width * height) : null
    // the finer layer adds spread: the sum is scaled back to unit spread
    const norm = 1 / Math.sqrt(1 + rough * rough)
    const channels = values.monochromatic === false ? 3 : 1
    for (let c = 0; c < channels; c++) {
      grainField(grain, width, height, c, size)
      if (fine) {
        grainField(fine, width, height, c + 3, size / 2)
        for (let p = 0; p < grain.length; p++) grain[p] = (grain[p]! + rough * fine[p]!) * norm
      }
      const [from, to] = channels === 1 ? [0, 3] : [c, c + 1]
      for (let p = 0, i = 0; p < grain.length; p++, i += 4) {
        const l = (0.299 * s[i]! + 0.587 * s[i + 1]! + 0.114 * s[i + 2]!) / 255
        const n = amount * 4 * l * (1 - l) * grain[p]!
        for (let k = i + from; k < i + to; k++) d[k] = s[k]! + n
      }
      progress?.((c + 1) / channels)
    }
  },
})
