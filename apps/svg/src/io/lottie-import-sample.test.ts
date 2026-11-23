// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ImportContext, ParsedProperty } from './lottie-import-read'
import { bakedTrack, valueAt } from './lottie-import-sample'

const context = { fps: 10 } as ImportContext
const linear = { kind: 'linear' } as const

const ramp: ParsedProperty<number> = {
  value: 0,
  keyframes: [
    { time: 0, value: 0, easing: linear },
    { time: 300, value: 30, easing: linear },
  ],
}

describe('Lottie import baking', () => {
  it('a value is read between keys as players ease it', () => {
    expect(valueAt(ramp, 150)).toBe(15)
    expect(valueAt(ramp, -10)).toBe(0)
    expect(valueAt(ramp, 900)).toBe(30)
    const hold: ParsedProperty<number[]> = {
      value: [1, 2],
      keyframes: [
        { time: 0, value: [1, 2], easing: { kind: 'hold' } },
        { time: 100, value: [3, 4], easing: linear },
      ],
    }
    expect(valueAt(hold, 50)).toEqual([1, 2])
    expect(valueAt(hold, 100)).toEqual([3, 4])
  })

  it('an affine value of one animated property keeps its keys, else every frame is sampled', () => {
    const still: ParsedProperty<number> = { value: 2, keyframes: null }
    expect(bakedTrack('x', [still], () => 0, context)).toBeNull()
    const affine = bakedTrack('x', [ramp, still], (time) => valueAt(ramp, time) * 2, context, true)
    expect(affine?.keyframes.map((key) => [key.time, key.value])).toEqual([
      [0, 0],
      [300, 60],
    ])
    const sampled = bakedTrack('x', [ramp], (time) => valueAt(ramp, time) ** 2, context)
    expect(sampled?.keyframes.map((key) => key.time)).toEqual([0, 100, 200, 300])
    expect(sampled?.keyframes.map((key) => Math.round(key.value as number))).toEqual([
      0, 100, 400, 900,
    ])
  })
})
