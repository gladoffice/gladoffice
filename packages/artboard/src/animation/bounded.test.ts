// SPDX-License-Identifier: Apache-2.0
// Loops are bounded (docs/spec/motion.md, 1.5)
import { describe, expect, it } from 'vitest'
import { boundLoops, endlessMotion, loopReps } from './bounded'
import type { Step, Timeline } from './timeline'

const loop = (id: string, duration: number, more: Partial<Step> = {}): Step =>
  ({ id, effect: 'wiggle', duration, delay: 0, kind: 'loop', ...more }) as Step

describe('bounded loops', () => {
  it('a loop plays the periods that fit in five seconds, one to three', () => {
    expect([600, 2400, 5000, 12000].map(loopReps)).toEqual([3, 2, 1, 1])
    const t = boundLoops({ auto: [], clicks: [], loops: [loop('a', 600), loop('b', 12000)] })
    expect(t.loops!.map((s) => s.reps)).toEqual([3, 1])
  })

  it('a loop with its own stop keeps it', () => {
    const t = boundLoops({ auto: [], clicks: [], loops: [loop('a', 1000, { reps: 8 })] })
    expect(t.loops![0]!.reps).toBe(8)
  })

  it('the shader and the lens rest with their loop', () => {
    const gl = { p: 'aurora', f: '', c: [], i: 1, s: 1, st: 0, d: 2000, sd: [0, 0] as [number, number] }
    const lens = { v: {}, r: 0.2, l: 0, sd: [0, 0] as [number, number], d: 1500, loop: 1 as const }
    const t = boundLoops({ auto: [], clicks: [], loops: [loop('a', 2000, { gl }), loop('b', 1500, { lens })] })
    expect(t.loops![0]!.gl!.r).toBe(2)
    expect(t.loops![1]!.lens!.n).toBe(3)
    // the lens's radius is its own
    expect(t.loops![1]!.lens!.r).toBe(0.2)
  })

  it('a living photo loops as long as its page shows while other loops rest after five seconds', () => {
    const lp = { d: 15000 } as unknown as NonNullable<Step['lp']>
    const t = boundLoops({
      auto: [],
      clicks: [],
      loops: [loop('photo', 15000, { effect: 'living-photo', lp }), loop('w', 600)],
    })
    const [photo, wiggle] = t.loops!
    // the living photo has no bound, its clock none either: still moving after 5 s
    expect(photo!.reps).toBeUndefined()
    expect(photo!.lp!.r).toBeUndefined()
    // the wiggle beside it rests after its three periods (1.8 s)
    expect(wiggle!.reps).toBe(3)
    expect(endlessMotion(t)).toBe(true)
  })

  it('endless motion is found, a long single pass is not', () => {
    const short: Timeline = boundLoops({ auto: [], clicks: [], loops: [loop('a', 600), loop('b', 5000)] })
    expect(endlessMotion(short)).toBe(false)
    expect(endlessMotion(boundLoops({ auto: [], clicks: [], loops: [loop('a', 14000)] }))).toBe(false)
    expect(endlessMotion({ auto: [{ ...loop('a', 8000), kind: 'entrance' }], clicks: [] })).toBe(false)
    expect(endlessMotion({ auto: [], clicks: [], loops: [loop('a', 600)] })).toBe(true)
  })
})
