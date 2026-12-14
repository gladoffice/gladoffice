// SPDX-License-Identifier: Apache-2.0
// Seeded variation (docs/spec/image-editor.md, Brush engine › Variation). Each value is a
// hash of (seed, dab, channel) rather than the next draw of a generator, so a dab's jitter
// does not depend on how many dabs came before it: a stroke resampled at another spacing
// keeps the jitter of the dabs it shares.

/** uniform in [0, 1) for a seed, a dab index and a channel */
export function hash01(seed: number, index: number, channel: number): number {
  // lowbias32 (Chris Wellons' hash-prospector) over the three inputs mixed in turn
  let h = (seed ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(channel + 1, 0x85ebca77)) >>> 0
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** `dynamics.scatter`, `sizeJitter` (shares 0–1) and `angleJitter` (degrees) */
export interface Variation {
  scatter?: number
  sizeJitter?: number
  angleJitter?: number
}

export interface Jitter {
  /** offset in diameters, picture axes */
  dx: number
  dy: number
  /** size factor */
  size: number
  /** radians added to the tip's angle */
  angle: number
}

/** dab `index`'s jitter: moved inside a disc of `scatter` diameters, its size scaled down by up to `sizeJitter`, turned up to `angleJitter` either way */
export function jitter(seed: number, index: number, v: Variation): Jitter {
  const r = v.scatter ? v.scatter * Math.sqrt(hash01(seed, index, 0)) : 0
  const a = 2 * Math.PI * hash01(seed, index, 1)
  return {
    dx: r ? r * Math.cos(a) : 0,
    dy: r ? r * Math.sin(a) : 0,
    size: 1 - (v.sizeJitter ?? 0) * hash01(seed, index, 2),
    angle: v.angleJitter ? ((2 * hash01(seed, index, 3) - 1) * v.angleJitter * Math.PI) / 180 : 0,
  }
}

/** which of `count` tip variants dab `index` uses */
export function pickVariant(seed: number, index: number, count: number): number {
  return Math.min(count - 1, Math.floor(hash01(seed, index, 4) * count))
}
