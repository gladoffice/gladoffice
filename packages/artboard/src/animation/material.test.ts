// SPDX-License-Identifier: Apache-2.0
// The material reveal engine (docs/spec/motion.md, 2.6 and 9.7).
import { describe, expect, it } from 'vitest'
import { MATERIAL_PATTERNS, MATERIAL_SOURCE, maskAlpha, materialMask } from './material'

const PARAMS: Record<string, Record<string, string | number>> = {
  'ink-roll': { from: 'left', passes: 2 },
  'brush-reveal': { strokes: 3, edge: 'dry' },
  'hatch-in': { angle: 45, layers: 2, line: 2 },
  'scribble-in': { density: 1.2 },
  'ink-bleed': {},
}

const coverage = (map: Float32Array, p: number) =>
  map.reduce((sum, a) => sum + maskAlpha(a, p), 0) / map.length

describe('material masks', () => {
  for (const pattern of MATERIAL_PATTERNS)
    it(`${pattern}: each material pattern reaches full coverage exactly at the end`, () => {
      for (const [w, h] of [
        [160, 90],
        [60, 140],
      ]) {
        const map = materialMask(pattern, 1234, w!, h!, PARAMS[pattern]!)
        expect(map).toHaveLength(w! * h!)
        expect(map.every((a) => a >= 0 && a <= 1)).toBe(true)
        expect(coverage(map, 0)).toBe(0)
        expect(coverage(map, 1)).toBe(1)
        // it grows, and is neither done nor empty half way
        const half = coverage(map, 0.5)
        expect(half).toBeGreaterThan(0.05)
        expect(half).toBeLessThan(0.97)
        expect(coverage(map, 0.25)).toBeLessThanOrEqual(half)
        expect(coverage(map, 0.75)).toBeGreaterThanOrEqual(half)
      }
    })

  it('material masks are identical for the same seed and size', () => {
    const run = new Function(`return (${MATERIAL_SOURCE})`)() as typeof materialMask
    for (const pattern of MATERIAL_PATTERNS) {
      const a = materialMask(pattern, 7, 80, 50, PARAMS[pattern]!)
      expect(materialMask(pattern, 7, 80, 50, PARAMS[pattern]!)).toEqual(a)
      // the exported engine draws the same mask
      expect(run(pattern, 7, 80, 50, PARAMS[pattern]!)).toEqual(a)
      // another seed, another mask
      expect(materialMask(pattern, 8, 80, 50, PARAMS[pattern]!)).not.toEqual(a)
    }
  })

  it('an ink roll comes from its side', () => {
    const map = materialMask('ink-roll', 3, 100, 40, { from: 'right', passes: 1 })
    const at = (x: number) => map[20 * 100 + x]!
    expect(at(95)).toBeLessThan(at(5))
  })
})
