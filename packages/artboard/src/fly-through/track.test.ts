// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { FlyThrough } from '../types-fly-through'
import { KIND_DEFAULTS, flyThroughTrack } from './track'
import { moveDuration, moveT, scrollT, worldAt } from './driver'

const frame = { width: 1920, height: 1080 }
const refs = (...ids: string[]) => ids.map((id) => ({ id }))
const strip = (stops: FlyThrough['stops'] = {}): FlyThrough => ({
  kind: 'strip',
  theme: 'meadow',
  stops,
})

describe('fly-through track', () => {
  it("the track puts each stop at the sum of the gaps before it, with each kind's defaults", () => {
    const track = flyThroughTrack(strip({ b: { gap: 1000 } }), refs('a', 'b', 'c'), frame)
    expect(track.stops.map((s) => s.at)).toEqual([0, 1000, 2920])
    expect(track.stops[2]!.duration).toBe(KIND_DEFAULTS.strip.duration)
    expect(track.stops[2]!.ease).toBe('glide')
    expect(track.length).toBe(2920)
    const road = flyThroughTrack({ kind: 'road', theme: 'neon' }, refs('a', 'b'), frame)
    expect(road.stops[1]!.at).toBe(3000)
    const model = flyThroughTrack(
      { kind: 'model', src: '', bounds: { center: [0, 0, 0], radius: 1 } },
      refs('a', 'b', 'c'),
      frame,
    )
    expect(model.stops.map((s) => s.at)).toEqual([0, 1, 2])
    expect(model.stops[1]!.duration).toBe(1400)
  })

  it('a new slide is a stop at once and a deleted one takes its stop and items with it', () => {
    const flyThrough = strip({ a: {}, b: { gap: 500 }, gone: { gap: 9 } })
    const track = flyThroughTrack(flyThrough, refs('a', 'b', 'new'), frame)
    expect(track.stops.map((s) => s.id)).toEqual(['a', 'b', 'new'])
    expect(track.stops[2]!.gap).toBe(1920)
    expect(track.stops.some((s) => s.id === 'gone')).toBe(false)
  })
})

describe('fly-through driver', () => {
  const track = flyThroughTrack(
    strip({ b: { duration: 1000, ease: 'linear' }, c: { duration: 2000, ease: 'linear' } }),
    refs('a', 'b', 'c', 'd'),
    frame,
  )

  it("moveT eases t from one stop to the next over the arriving stop's duration and back", () => {
    expect(moveDuration(track, 0, 1)).toBe(1000)
    expect(moveT(track, 0, 1, 0)).toBe(0)
    expect(moveT(track, 0, 1, 500)).toBeCloseTo(0.5)
    expect(moveT(track, 0, 1, 1000)).toBe(1)
    expect(moveT(track, 0, 1, 5000)).toBe(1)
    // back: the move that arrived at stop 1, played backwards
    expect(moveDuration(track, 1, 0)).toBe(1000)
    expect(moveT(track, 1, 0, 250)).toBeCloseTo(0.75)
  })

  it('reduced motion cuts: t goes straight to the arriving stop', () => {
    expect(moveT(track, 0, 1, 0, { reduced: true })).toBe(1)
    expect(moveDuration(track, 0, 1, { reduced: true })).toBe(0)
  })

  it("scrollT maps a page's scroll to t over its sections' tops", () => {
    const linear = flyThroughTrack(
      strip({ b: { ease: 'linear' }, c: { ease: 'linear' } }),
      refs('a', 'b', 'c'),
      frame,
    )
    const tops = [0, 1000, 3000]
    expect(scrollT(linear, -50, tops)).toBe(0)
    expect(scrollT(linear, 500, tops)).toBeCloseTo(0.5)
    expect(scrollT(linear, 2000, tops)).toBeCloseTo(1.5)
    expect(scrollT(linear, 9000, tops)).toBe(2)
  })

  it('worldAt interpolates the world position between stops', () => {
    expect(worldAt(track, 0)).toBe(0)
    expect(worldAt(track, 1)).toBe(1920)
    expect(worldAt(track, 1.5)).toBe(1920 * 1.5)
    expect(worldAt(track, 7)).toBe(1920 * 3)
  })
})
