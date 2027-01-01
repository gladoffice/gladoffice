// SPDX-License-Identifier: Apache-2.0
// docs/spec/living-photo.md, 3.3: the nearness field of the depth layer.
import { describe, expect, it } from 'vitest'
import { nearField } from '../src/near-field'
import { LIVING_K } from '../src/reference'

const W = 200
const H = 100
type Rect = [x0: number, y0: number, x1: number, y1: number]
type Hints = { sky?: Rect; freeze?: Rect[]; near?: Rect; far?: Rect }

/** the field 0–1 of a photo with its horizon in the middle */
function field(hints: Hints = {}) {
  const m = new Uint8ClampedArray(W * H * 4)
  for (let i = 3; i < m.length; i += 4) m[i] = 255
  const put = (r: Rect | undefined, channel: number, value: number) => {
    if (!r) return
    for (let y = r[1]; y < r[3]; y++)
      for (let x = r[0]; x < r[2]; x++) m[(y * W + x) * 4 + channel] = value
  }
  put(hints.sky, 1, 255)
  for (const r of hints.freeze ?? []) put(r, 2, 255)
  put(hints.near, 3, 254)
  put(hints.far, 3, 253)
  const has = [0, hints.sky ? 1 : 0, hints.freeze ? 1 : 0]
  const out = nearField(W, H, 0.5, m, has, m, LIVING_K.depth)
  return (x: number, y: number) => out[y * W + x]! / 255
}

describe('nearField', () => {
  it('the ground rises in nearness from the horizon to the bottom edge', () => {
    const at = field()
    expect(at(100, 20)).toBeCloseTo(0.15, 1)
    expect(at(100, 99)).toBeCloseTo(1, 1)
    for (let y = 51; y < H; y++) expect(at(100, y)).toBeGreaterThanOrEqual(at(100, y - 1))
  })

  it('the sky is farthest', () => {
    const at = field({ sky: [0, 0, W, 30] })
    expect(at(100, 5)).toBe(0)
    // what stands before it keeps its nearness up to its edge
    expect(at(100, 30)).toBeCloseTo(0.15, 1)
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
    const feet = at(95, 74)
    expect(feet).toBeCloseTo(0.15 + 0.85 * 0.49, 1)
    for (const [x, y] of [
      [95, 22],
      [110, 22],
      [117, 45],
    ] as const)
      expect(at(x, y)).toBeCloseTo(feet, 2)
  })

  it('nearness falls off outside a subject, smoothly', () => {
    const at = field({ freeze: [[90, 10, 110, 99]] })
    for (let x = 90; x < 110; x++) expect(at(x, 30)).toBeCloseTo(at(100, 30), 2)
    expect(at(130, 30)).toBeCloseTo(0.15, 2)
    for (let x = 110; x < 130; x++) {
      expect(at(x, 30)).toBeLessThanOrEqual(at(x - 1, 30))
      expect(at(x - 1, 30) - at(x, 30)).toBeLessThan(0.2)
    }
  })

  it('the near and the far brush override', () => {
    const at = field({
      freeze: [
        [20, 20, 40, 60],
        [160, 20, 180, 60],
      ],
      near: [28, 30, 32, 34],
      far: [150, 10, 190, 99],
    })
    // near takes the whole part it touches along
    expect(at(22, 22)).toBeCloseTo(1, 2)
    expect(at(170, 40)).toBe(0)
    expect(at(170, 90)).toBe(0)
  })

  it('without hints only the ground counts', () => {
    const out = nearField(W, H, 0.5, null, [0, 0, 0], null, LIVING_K.depth)
    const at = field()
    expect(out[20 * W + 7]! / 255).toBe(at(7, 20))
    expect(out[90 * W + 7]! / 255).toBe(at(7, 90))
  })
})
