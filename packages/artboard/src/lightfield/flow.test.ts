// SPDX-License-Identifier: Apache-2.0
// A light field's flow (docs/spec/video.md, 14, Flow): a pure function of time.
import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../animation/random'
import type { LightField } from '../types-lightfield'
import { flowClock, flowPaths, pathAt, velocityField } from './flow'
import { fieldAt } from './params'
import { speckPlaces } from './specks'

const SHAPE = { curl: 300, curlScale: 560, octaves: 3, swirl: -400, radius: 330 }

describe('flow', () => {
  it('curl is the flow’s rms speed and a positive swirl turns counterclockwise', () => {
    const v = velocityField({ ...SHAPE, swirl: 0, radius: 0 }, 5)
    const out = new Float64Array(2)
    const rnd = mulberry32(3)
    let sum = 0
    for (let i = 0; i < 2000; i++) {
      v((rnd() - 0.5) * 6000, (rnd() - 0.5) * 6000, out)
      sum += out[0]! ** 2 + out[1]! ** 2
    }
    expect(Math.sqrt(sum / 2000)).toBeGreaterThan(300 * 0.85)
    expect(Math.sqrt(sum / 2000)).toBeLessThan(300 * 1.15)
    const swirl = velocityField({ curl: 0, curlScale: 560, octaves: 1, swirl: 500, radius: 300 }, 5)
    // right of the centre it goes up, above it goes left; at the radius its full speed
    swirl(300 * 1.6, 0, out)
    expect(out[0]!).toBeCloseTo(0, 6)
    expect(out[1]!).toBeCloseTo(500, 3)
    swirl(0, 300, out)
    expect(out[0]!).toBeCloseTo(-500, 3)
  })

  it('the same moment gives the same places, however the paths were worked out', () => {
    const n = 50
    const rnd = mulberry32(9)
    const rest = Float32Array.from({ length: n * 3 }, () => (rnd() - 0.5) * 800)
    const h = Float32Array.from({ length: n }, () => rnd())
    const a = flowPaths(SHAPE, 4, 'a', rest, h, n)
    a.extend(10)
    a.extend(40)
    const b = flowPaths(SHAPE, 4, 'b', rest, h, n)
    b.extend(40)
    expect(a.knots).toEqual(b.knots)
    const p = new Float32Array(2)
    const q = new Float32Array(2)
    pathAt(a, 7, 3.3, p, 0)
    pathAt(b, 7, 3.3, q, 0)
    expect([...p]).toEqual([...q])
    // flow time 0 is the rest place
    pathAt(a, 7, 0, p, 0)
    expect(p[0]).toBe(rest[21])

    const field: LightField = {
      seed: 3,
      layers: [{ kind: 'dust', count: 200, curl: 250, swirl: 300, radius: 200, scatter: 40 }],
      keys: {
        'layers.0.wind': [
          { at: 0, value: 0 },
          { at: 1000, value: 1 },
        ],
      },
    }
    const late = speckPlaces(fieldAt(field, 2500), 0).pos
    const early = speckPlaces(fieldAt(field, 900), 0).pos
    expect(speckPlaces(fieldAt(field, 2500), 0).pos).toEqual(late)
    expect(early).not.toEqual(late)
  })

  it('wind keys integrate into flow time and the front releases specks left to right', () => {
    const wind = [
      { at: 0, value: 0 },
      { at: 1000, value: 1 },
    ]
    expect(flowClock(wind, 1, undefined, 1e5, 1).time).toBeCloseTo(0.5, 3)
    expect(flowClock(wind, 1, undefined, 1e5, 3).time).toBeCloseTo(2.5, 3)
    expect(flowClock(undefined, 2, undefined, 1e5, 3).time).toBe(6)
    const front = [
      { at: 1000, value: -500 },
      { at: 2000, value: 500 },
    ]
    const c = flowClock(undefined, 1, front, 0, 1.5)
    expect(c.front).toBeCloseTo(0, 6)
    // the left was reached earlier: it has flowed longer
    expect(c.at(-500)).toBeCloseTo(1, 2)
    expect(c.at(-250)).toBeCloseTo(1.25, 2)
    expect(c.at(250)).toBe(-1)
    // a fixed front: left of it released from the start, right of it never
    const still = flowClock(undefined, 1, undefined, 100, 2)
    expect(still.at(99)).toBe(0)
    expect(still.at(101)).toBe(-1)

    const field: LightField = {
      layers: [{ kind: 'dust', count: 300, shape: 'disc', radius: 400, curl: 100 }],
      keys: { 'layers.0.front': front },
    }
    const mid = speckPlaces(fieldAt(field, 1500), 0)
    for (let i = 0; i < 300; i++) {
      const x = mid.pos[i * 3]!
      if (x < -200) expect(mid.shown[i]).toBeGreaterThan(0)
      if (x > 200 && mid.shown[i]! > 0) throw new Error('a speck right of the front shows')
    }
  })
})
