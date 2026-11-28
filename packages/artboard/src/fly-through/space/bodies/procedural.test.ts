// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { PROCEDURAL_BODIES, paintBody } from './procedural'

const W = 128
const H = 64

/** the mean colour of each row and each column */
function means(data: Uint8ClampedArray) {
  const rows = Array.from({ length: H }, () => [0, 0, 0])
  const cols = Array.from({ length: W }, () => [0, 0, 0])
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      for (let k = 0; k < 3; k++) {
        const v = data[(y * W + x) * 4 + k]!
        rows[y]![k]! += v / W
        cols[x]![k]! += v / H
      }
  return { rows, cols }
}

const spread = (list: number[][]) => {
  const lum = list.map(([r, g, b]) => r! + g! + b!)
  const mean = lum.reduce((a, b) => a + b, 0) / lum.length
  return lum.reduce((a, v) => a + (v - mean) ** 2, 0) / lum.length
}

describe('procedural bodies', () => {
  it('the planets without a public-domain map are painted procedurally, seeded and banded by latitude', () => {
    expect([...PROCEDURAL_BODIES].sort()).toEqual(['neptune', 'saturn', 'uranus', 'venus'])
    expect(paintBody('mars', W, H)).toBeNull()
    expect(paintBody('planet-x', W, H)).toBeNull()
    for (const body of PROCEDURAL_BODIES) {
      const a = paintBody(body, W, H, 3)!
      expect(a).toHaveLength(W * H * 4)
      expect(paintBody(body, W, H, 3)).toEqual(a)
      expect(paintBody(body, W, H, 4)).not.toEqual(a)
      // opaque
      for (let i = 3; i < a.length; i += 4) expect(a[i]).toBe(255)
    }
    // the giants' colour changes with latitude far more than with longitude
    for (const body of ['saturn', 'neptune'] as const) {
      const { rows, cols } = means(paintBody(body, W, H)!)
      expect(spread(rows)).toBeGreaterThan(4 * spread(cols))
    }
    // their colours: Neptune blue, Uranus cyan, Saturn and Venus warm
    const mean = (body: string) => {
      const { rows } = means(paintBody(body, W, H)!)
      return [0, 1, 2].map((k) => rows.reduce((a, r) => a + r[k]!, 0) / H)
    }
    const [nr, , nb] = mean('neptune')
    expect(nb).toBeGreaterThan(nr! * 1.5)
    const [ur, ug, ub] = mean('uranus')
    expect(Math.min(ug!, ub!)).toBeGreaterThan(ur!)
    for (const body of ['saturn', 'venus']) {
      const [r, , b] = mean(body)
      expect(r).toBeGreaterThan(b!)
    }
  })
})
