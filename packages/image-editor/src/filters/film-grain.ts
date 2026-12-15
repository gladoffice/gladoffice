// SPDX-License-Identifier: Apache-2.0
// Filter › Film grain (docs/spec/image-editor.md, More adjustments and filters → Film grain and
// Vignette): value noise that clumps at Size pixels, weighted by luma as on film. Its values
// are a hash of the grid point and a fixed seed, so a preview, OK and a repeat agree.
import { within } from './blur'
import { defineFilter } from './def'

/** the grain's spread (σ, in levels) on a midtone at Amount 100 % */
const STRENGTH = 24
const SEED = 0x5f3759df

/** a hash of (x, y, channel) as a number in [−1, 1) (lowbias32) */
function hash(x: number, y: number, c: number): number {
  let k = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(c + 1, 0x9e3779b9) ^ SEED
  k = Math.imul(k ^ (k >>> 16), 0x7feb352d)
  k = Math.imul(k ^ (k >>> 15), 0x846ca68b)
  return ((k ^ (k >>> 16)) >>> 0) / 2147483648 - 1
}

const smooth = (t: number) => t * t * (3 - 2 * t)

/**
 * Value noise of cell `cell` px at (x, y), about unit spread. Below a pixel the cells average
 * inside the pixel, so the noise is the pixel's own value weakened by `cell` (its σ shrinks as
 * 1 / √(cells a pixel holds)): a reduced copy keeps the grain's look.
 */
function valueNoise(x: number, y: number, c: number, cell: number): number {
  if (cell <= 1) return hash(x, y, c) * 1.73 * cell
  const gx = (x + 0.5) / cell
  const gy = (y + 0.5) / cell
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const tx = smooth(gx - x0)
  const ty = smooth(gy - y0)
  const top = hash(x0, y0, c) + (hash(x0 + 1, y0, c) - hash(x0, y0, c)) * tx
  const bottom = hash(x0, y0 + 1, c) + (hash(x0 + 1, y0 + 1, c) - hash(x0, y0 + 1, c)) * tx
  // interpolation narrows uniform values' spread (σ 0.58 → about 0.4): scaled back
  return (top + (bottom - top) * ty) * 2.4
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
    const rough = within(values.roughness, 0, 100) / 100
    const channels = values.monochromatic === false ? 3 : 1
    // the finer layer adds spread; dividing by the sum's σ keeps Amount's meaning
    const norm = 1 / Math.sqrt(1 + rough * rough * 0.5)
    const { width, height } = src
    const s = src.data
    const d = dst.data
    const n = [0, 0, 0]
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const l = (0.299 * s[i]! + 0.587 * s[i + 1]! + 0.114 * s[i + 2]!) / 255
        const weight = amount * 4 * l * (1 - l)
        for (let c = 0; c < channels; c++) {
          let v = valueNoise(x, y, c, size)
          if (rough > 0) v = (v + rough * 0.7 * valueNoise(x, y, c + 3, size / 2)) * norm
          n[c] = weight * v
        }
        for (let c = 0; c < 3; c++) d[i + c] = s[i + c]! + n[channels === 1 ? 0 : c]!
        d[i + 3] = s[i + 3]!
      }
      if (progress && (y & 63) === 63) progress(y / height)
    }
  },
})
