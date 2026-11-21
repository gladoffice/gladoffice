// SPDX-License-Identifier: Apache-2.0
// A film's bloom: the gain's keys, the levels' blurs and the preview's filter
// (docs/spec/motion/film-post.md, 11.8).
import { describe, expect, it } from 'vitest'
import { FAR_SCALE, NEAR_SCALE, bloomFilter, bloomGain, bloomSigmas } from './bloom'
import type { Bloom } from './film'

const bloom = (over: Partial<Bloom> = {}): Bloom => ({
  threshold: 0.6,
  radius: 12,
  gain: 0.2,
  keys: [],
  ...over,
})

describe('film bloom', () => {
  it("the bloom's gain eases between its keys and holds outside them", () => {
    const b = bloom({
      gain: 0.9,
      keys: [
        { at: 1000, value: 0.2 },
        { at: 1033, value: 0.28, ease: 'ease-out' },
        { at: 1233, value: 0.2 },
      ],
    })
    expect(bloomGain(bloom({ gain: 0.3 }), 500)).toBe(0.3)
    expect(bloomGain(b, 0)).toBe(0.2)
    expect(bloomGain(b, 1033)).toBeCloseTo(0.28)
    expect(bloomGain(b, 1016.5)).toBeCloseTo(0.24)
    // eased out: past the halfway value at the halfway time
    expect(bloomGain(b, 1133)).toBeLessThan(0.24)
    expect(bloomGain(b, 1133)).toBeGreaterThan(0.2)
    expect(bloomGain(b, 5000)).toBe(0.2)
  })

  it('the far level is three times smaller and blurred wider than the near one', () => {
    const [near, far] = bloomSigmas(bloom({ radius: 12 }), 1080)
    expect(near).toBe(12)
    expect(far).toBeCloseTo(26.4)
    expect(bloomSigmas(bloom({ radius: 12 }), 720)[0]).toBe(8)
    expect(FAR_SCALE / NEAR_SCALE).toBe(3)
  })

  it("the preview's bloom filter has the export's threshold, blur and gain", () => {
    const svg = bloomFilter('b1', bloom({ threshold: 0.5, radius: 10 }), 0.3, 540)
    expect(svg).toContain('id="b1"')
    expect(svg).toContain('<feFuncR type="linear" slope="2" intercept="-1"/>')
    expect(svg).toContain('stdDeviation="5"')
    expect(svg).toContain('stdDeviation="11"')
    expect(svg).toContain('k2="0.3" k3="0.3"')
    expect(svg).toContain('operator="arithmetic" k2="1" k3="1"')
  })
})
