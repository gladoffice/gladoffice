// SPDX-License-Identifier: Apache-2.0
// docs/spec/living-photo.md, 3.3: the nearness field of the depth layer.
import { describe, expect, it } from 'vitest'
import { components } from '../src/components'
import { nearField } from '../src/near-field'
import { LIVING_K } from '../src/reference'

type Rect = [x0: number, y0: number, x1: number, y1: number]
type Hints = { sky?: Rect; freeze?: Rect[]; near?: Rect; far?: Rect; solid?: Rect }

/** the field 0–1 of a w × h photo with its horizon in the middle; `solid`: all but it see-through */
function field(hints: Hints = {}, w = 200, h = 100) {
  const rgba = (rects: [Rect | undefined, number, number][], alpha: number) => {
    const m = new Uint8ClampedArray(w * h * 4)
    for (let i = 3; i < m.length; i += 4) m[i] = alpha
    for (const [r, channel, value] of rects)
      if (r)
        for (let y = r[1]; y < r[3]; y++)
          for (let x = r[0]; x < r[2]; x++) m[(y * w + x) * 4 + channel] = value
    return m
  }
  const { sky, freeze = [], near, far, solid } = hints
  const m = rgba(
    [
      [sky, 1, 255],
      ...freeze.map((r) => [r, 2, 255] as [Rect, number, number]),
      [near, 3, 254],
      [far, 3, 253],
    ],
    255,
  )
  const has = [0, sky ? 1 : 0, freeze.length]
  const cut = solid ? rgba([[solid, 3, 255]], 0) : null
  const out = nearField(components, w, h, 0.5, m, has, m, cut, LIVING_K.depth)
  return (x: number, y: number) => out[y * w + x]! / 255
}
const ground = (y: number, h: number) => 0.15 + 0.85 * Math.max(0, (y / (h - 1) - 0.5) / 0.5)

describe('nearField', () => {
  it('the ground rises in nearness from the horizon to the bottom edge', () => {
    const at = field()
    expect(at(100, 20)).toBeCloseTo(0.15, 1)
    expect(at(100, 99)).toBeGreaterThan(0.9)
    for (let y = 51; y < 100; y++) expect(at(100, y)).toBeGreaterThanOrEqual(at(100, y - 1))
  })

  it('the sky is farthest', () => {
    const at = field({ sky: [0, 0, 200, 30] })
    expect(at(100, 5)).toBe(0)
    expect(at(100, 45)).toBeCloseTo(0.15, 1)
  })

  it('a subject is as near as the ground it stands on, in one piece', () => {
    // a body with an arm that hangs free of it
    const at = field({
      freeze: [
        [90, 20, 100, 75],
        [90, 20, 120, 25],
        [115, 20, 120, 50],
      ],
    })
    for (const [x, y] of [
      [95, 74],
      [95, 22],
      [110, 22],
      [117, 45],
    ] as const)
      expect(at(x, y)).toBeCloseTo(ground(74, 100), 2)
  })

  it('painted near in one place, a whole U-shaped railing is near', () => {
    const at = field(
      {
        freeze: [
          [150, 100, 160, 235],
          [350, 100, 360, 235],
          [150, 225, 360, 235],
        ],
        near: [150, 100, 160, 110],
      },
      512,
      288,
    )
    expect(at(155, 105)).toBe(1)
    expect(at(355, 105)).toBe(1)
  })

  it('two subjects side by side do not bend each other', () => {
    const at = field(
      {
        freeze: [
          [200, 60, 250, 130],
          [255, 60, 300, 130],
        ],
        near: [210, 70, 220, 80],
      },
      512,
      288,
    )
    for (const x of [200, 225, 249]) expect(at(x, 100)).toBe(1)
    for (const x of [255, 275, 299]) expect(at(x, 100)).toBeCloseTo(0.15, 2)
  })

  it('a stroke of Far is far all through, however narrow', () => {
    const at = field({ far: [254, 100, 258, 288] }, 512, 288)
    for (const x of [254, 255, 256, 257]) expect(at(x, 280)).toBe(0)
    expect(at(300, 280)).toBeGreaterThan(0.8)
  })

  it('nearness falls off outside a subject, smoothly', () => {
    const at = field({ freeze: [[90, 10, 110, 99]] })
    for (let x = 90; x < 110; x++) expect(at(x, 30)).toBe(at(100, 30))
    expect(at(130, 30)).toBeCloseTo(0.15, 1)
    for (let x = 110; x < 130; x++) {
      expect(at(x, 30)).toBeLessThanOrEqual(at(x - 1, 30))
      expect(at(x - 1, 30) - at(x, 30)).toBeLessThan(0.3)
    }
  })

  it('at the left and right edge nothing moves, so nothing is missing there', () => {
    const at = field({ near: [0, 0, 200, 100] })
    for (const x of [0, 199]) expect(at(x, 50)).toBe(0)
    expect(at(100, 50)).toBe(1)
    expect(at(100, 0)).toBe(1)
  })

  it('at the outline of a see-through photo nothing moves, and no place shows twice', () => {
    // a cutout from x = 51 of 512 (100 of 1,000), all painted near, at full strength
    const at = field({ solid: [51, 0, 512, 288], near: [0, 0, 512, 288] }, 512, 288)
    expect(at(51, 150)).toBe(0)
    expect(at(120, 150)).toBe(1)
    // where x is sampled from, as the shader finds it, for both ends of the sway
    for (const sway of [1, -1].map((s) => s * LIVING_K.depth.shift * 512)) {
      const from = (x: number) => {
        let a = x
        for (let i = 0; i < 3; i++) {
          const c = Math.min(510, Math.max(0, a))
          const k = Math.floor(c)
          a = x - sway * (at(k, 150) + (at(k + 1, 150) - at(k, 150)) * (c - k))
        }
        return a
      }
      for (let x = 52; x < 300; x++) {
        expect(from(x)).toBeGreaterThanOrEqual(51)
        expect(from(x)).toBeGreaterThan(from(x - 1))
      }
    }
  })

  it('without hints only the ground counts', () => {
    const out = nearField(components, 200, 100, 0.5, null, [0, 0, 0], null, null, LIVING_K.depth)
    const at = field()
    expect(out[20 * 200 + 7]! / 255).toBe(at(7, 20))
    expect(out[90 * 200 + 7]! / 255).toBe(at(7, 90))
  })
})
