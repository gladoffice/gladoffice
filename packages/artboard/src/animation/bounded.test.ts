// SPDX-License-Identifier: Apache-2.0
// Loops are bounded (docs/spec/motion.md, 1.5)
import { describe, expect, it } from 'vitest'
import { boundLoops, longMotion, loopReps } from './bounded'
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

  it('motion longer than five seconds is found', () => {
    const short: Timeline = boundLoops({ auto: [], clicks: [], loops: [loop('a', 600), loop('b', 5000)] })
    expect(longMotion(short)).toBe(false)
    expect(longMotion(boundLoops({ auto: [], clicks: [], loops: [loop('a', 12000)] }))).toBe(true)
    // an endless loop, and a long entrance, too
    expect(longMotion({ auto: [], clicks: [], loops: [loop('a', 600)] })).toBe(true)
    expect(longMotion({ auto: [{ ...loop('a', 8000), kind: 'entrance' }], clicks: [] })).toBe(true)
  })
})
