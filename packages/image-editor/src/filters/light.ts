// SPDX-License-Identifier: Apache-2.0
// What the light and style effects share (docs/spec/image-editor.md, More adjustments and
// filters → Light and style effects): linear light, and chance that is the same on every run.

const GAMMA = 2.2
/** a channel's value (0–255) as linear light (0–1), and back */
export const LINEAR = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** GAMMA)
export const encodeLinear = (v: number) => 255 * v ** (1 / GAMMA)

/** a hash of (x, y, layer) as a number in [−1, 1) (lowbias32) */
export function hash(x: number, y: number, layer: number): number {
  let k = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(layer + 1, 0x9e3779b9)
  k ^= 0x5f3759df
  k = Math.imul(k ^ (k >>> 16), 0x7feb352d)
  k = Math.imul(k ^ (k >>> 15), 0x846ca68b)
  return ((k ^ (k >>> 16)) >>> 0) / 2147483648 - 1
}

/** the numbers (0–1) of one Variation, one after the other */
export function chance(variation: number): () => number {
  let i = 0
  return () => (hash(i++, Math.round(variation), 31) + 1) / 2
}

/** smooth noise (−1 to 1) with one hash a whole step of `x` and `y` */
export function smoothNoise(x: number, y: number, layer: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const tx = x - x0
  const ty = y - y0
  const u = tx * tx * (3 - 2 * tx)
  const v = ty * ty * (3 - 2 * ty)
  const a = hash(x0, y0, layer)
  const b = hash(x0 + 1, y0, layer)
  const c = hash(x0, y0 + 1, layer)
  const d = hash(x0 + 1, y0 + 1, layer)
  return a + (b - a) * u + (c - a + (a - b - c + d) * u) * v
}
