// SPDX-License-Identifier: Apache-2.0
/**
 * Seeded randomness (docs/spec/music.md, Synthesizer): every random value of a render
 * comes from `mulberry32`, seeded from the document seed and the event's own content.
 */

/** FNV-1a over a string, mixed with a seed: a 32-bit unsigned hash. */
export function hash32(text: string, seed = 0): number {
  let h = (0x811c9dc5 ^ seed) >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

export interface Random {
  /** uniform in [0, 1) */
  next(): number
  /** standard normal */
  gaussian(): number
}

export function mulberry32(seed: number): Random {
  let state = seed >>> 0
  let spare: number | null = null
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    gaussian() {
      if (spare !== null) {
        const value = spare
        spare = null
        return value
      }
      // Box-Muller; 1 - u keeps the logarithm finite
      const u = 1 - next()
      const v = next()
      const r = Math.sqrt(-2 * Math.log(u))
      spare = r * Math.sin(2 * Math.PI * v)
      return r * Math.cos(2 * Math.PI * v)
    },
  }
}
