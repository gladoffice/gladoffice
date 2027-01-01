// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { evalEasing } from '../engine/easing'
import { fitKeys, type Series, spanOf } from './fit'
import { frameMs } from './protocol'

const series = (frames: number, value: (ms: number) => number, tolerance = 0.25): Series => ({
  rows: Array.from({ length: frames }, (_, frame) => [value(frameMs(frame))]),
  tolerance: [tolerance],
})
const keysOf = (motion: Series) =>
  fitKeys(
    motion,
    motion.rows.map((_, frame) => frameMs(frame)),
  )

/** the furthest a fit is from its samples */
function errorOf(motion: Series): number {
  const keys = keysOf(motion)
  return Math.max(
    ...keys.slice(0, -1).flatMap((key, index) => {
      const next = keys[index + 1]!
      const [from, to] = [motion.rows[key.row]![0]!, motion.rows[next.row]![0]!]
      return motion.rows.slice(key.row, next.row).map(([value], k) => {
        const u = (frameMs(key.row + k) - frameMs(key.row)) / (frameMs(next.row) - frameMs(key.row))
        return Math.abs(from + (to - from) * evalEasing(key.easing, u) - value!)
      })
    }),
  )
}

describe('fitting samples', () => {
  it('a steady move is two keys, and nothing moving is none', () => {
    expect(keysOf(series(60, (t) => t / 10))).toEqual([
      { row: 0, easing: { kind: 'linear' } },
      { row: 59, easing: { kind: 'linear' } },
    ])
    expect(keysOf(series(60, () => 4))).toEqual([])
  })

  it('a swing keeps few keys, each within the tolerance', () => {
    const swing = series(121, (t) => 100 * Math.sin((t / 4000) * 2 * Math.PI))
    expect(errorOf(swing)).toBeLessThanOrEqual(0.26)
    expect(keysOf(swing).length).toBeLessThan(14)
  })

  it('a jump is held, not drawn through', () => {
    const keys = keysOf(series(61, (t) => (t < 1000 ? 0 : 50)))
    expect(keys.map(({ row }) => row)).toEqual([0, 29, 30, 60])
    expect(keys[1]!.easing).toEqual({ kind: 'hold' })
  })
})

describe('how long a recording is', () => {
  it('a loop ends where it repeats, between two frames too', () => {
    const swing = spanOf([series(601, (t) => 100 * Math.sin(t / 1000), 0.5)])
    expect(swing.kind).toBe('loop')
    expect((swing.frames * 1000) / 30).toBeCloseTo(2000 * Math.PI, -1.5)
    const wrap = spanOf([series(601, (t) => (t * 0.2) % 500, 0.5)])
    expect(wrap).toEqual({ kind: 'loop', frames: 75 })
  })

  it('two motions repeat when both do', () => {
    const turn = (ms: number) => series(601, (t) => 50 * Math.sin((t / ms) * 2 * Math.PI), 0.5)
    expect(spanOf([turn(2000), turn(3000)])).toEqual({ kind: 'loop', frames: 180 })
  })

  it('a motion that comes to rest ends there', () => {
    expect(spanOf([series(601, (t) => Math.min(t, 1000) / 10, 0.5)])).toEqual({
      kind: 'still',
      frames: 30,
    })
    expect(spanOf([series(601, () => 1)])).toEqual({ kind: 'still', frames: 0 })
  })

  it('a drift, however slow, is endless and keeps ten seconds', () => {
    for (const speed of [0.001, 0.005, 0.2])
      expect(spanOf([series(601, (t) => t * speed, 0.5)])).toEqual({ kind: 'endless', frames: 300 })
  })

  it('a blink with a long rest repeats, and one that is seen once does not', () => {
    const blink = (at: (t: number) => number) =>
      spanOf([series(601, (t) => (at(t) >= 1000 && at(t) < 1500 ? 1 : 0), 0.01)])
    expect(blink((t) => (t % 3000) + 1000)).toEqual({ kind: 'loop', frames: 90 })
    expect(blink((t) => t - 9000)).toEqual({ kind: 'still', frames: 315 })
  })
})
