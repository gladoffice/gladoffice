// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { FlyThrough } from '../types-fly-through'
import { JUMP_MAX, jumpWay, moveDuration, moveT, scrollT } from './driver'
import { span } from './kind'
import { jumpTrack, flyThroughTrack } from './track'

const frame = { width: 1920, height: 1080 }
const refs = (...ids: string[]) => ids.map((id) => ({ id }))
const linear = (duration: number) => ({ duration, ease: 'linear' })

describe('jumps (docs/spec/fly-through.md, 11.1)', () => {
  it('a strip or road jump plays the moves on the way in order, compressed to at most 2.5 s, and back in reverse', () => {
    const flyThrough: FlyThrough = {
      kind: 'strip',
      theme: 'meadow',
      stops: { b: linear(1000), c: linear(2000), d: linear(1600) },
    }
    const track = flyThroughTrack(flyThrough, refs('a', 'b', 'c', 'd'), frame)
    // 1000 + 2000 + 1600 ms on the way, compressed to 2.5 s
    expect(moveDuration(track, 0, 3)).toBe(JUMP_MAX)
    // each move keeps its share of the run: the first ends at 1000 / 4600 of it
    expect(moveT(track, 0, 3, (JUMP_MAX * 1000) / 4600)).toBeCloseTo(1)
    expect(moveT(track, 0, 3, JUMP_MAX / 2)).toBeCloseTo(1 + 1300 / 2000)
    expect(moveT(track, 0, 3, JUMP_MAX)).toBe(3)
    // back: the same run, time reversed
    expect(moveT(track, 3, 0, 0)).toBeCloseTo(3)
    expect(moveT(track, 3, 0, JUMP_MAX / 2)).toBeCloseTo(1 + 1300 / 2000)
    expect(moveT(track, 3, 0, JUMP_MAX * (1 - 1000 / 4600))).toBeCloseTo(1)
    // a short run keeps its own time
    const short = flyThroughTrack(
      { kind: 'road', theme: 'neon', stops: { b: linear(500), c: linear(700) } },
      refs('a', 'b', 'c'),
      frame,
    )
    expect(moveDuration(short, 0, 2)).toBe(1200)
    expect(moveT(short, 0, 2, 500)).toBeCloseTo(1)
    expect(jumpWay('strip')).toBe('sequence')
    expect(jumpWay('road')).toBe('sequence')
  })

  it('a canvas jump passes over the boards between in one move at most 1.6 times the arriving duration', () => {
    const track = flyThroughTrack(
      { kind: 'canvas', stops: { d: linear(1000) } },
      refs('a', 'b', 'c', 'd'),
      frame,
    )
    expect(jumpWay('canvas')).toBe('sequence')
    expect(moveDuration(track, 0, 3)).toBe(1600)
    // the driver crosses the boards between, eased once over the whole move
    expect(moveT(track, 0, 3, 800)).toBeCloseTo(1.5)
    const slow = flyThroughTrack(
      { kind: 'canvas', stops: { d: linear(3000) } },
      refs('a', 'b', 'c', 'd'),
      frame,
    )
    expect(moveDuration(slow, 0, 3)).toBe(JUMP_MAX)
  })

  it('a direct jump goes straight from the leaving stop to the arriving one in at most 2.5 s', () => {
    const model: FlyThrough = {
      kind: 'model',
      src: '',
      bounds: { center: [0, 0, 0], radius: 1 },
      stops: { d: linear(1400) },
    }
    const track = flyThroughTrack(model, refs('a', 'b', 'c', 'd'), frame)
    expect(jumpWay('model')).toBe('direct')
    expect(jumpWay('space')).toBe('direct')
    expect(jumpWay('fixed')).toBe('direct')
    expect(moveDuration(track, 0, 3)).toBe(1400 * 1.6)
    // the jump view: the same stops, the move read from the leaving stop to the arriving one
    const view = jumpTrack(track, 0, 3)
    expect(view.stops).toBe(track.stops)
    expect(jumpTrack(track, 0, 3)).toBe(view)
    expect(span(view, 1.5)).toEqual({ a: 0, b: 3, u: 0.5 })
    expect(span(view, 0)).toEqual({ a: 0, b: 3, u: 0 })
    expect(span(view, 3)).toEqual({ a: 0, b: 3, u: 1 })
    expect(span(jumpTrack(track, 3, 0), 2)).toEqual({ a: 0, b: 3, u: 2 / 3 })
    expect(span(track, 1.5)).toEqual({ a: 1, b: 2, u: 0.5 })
  })
})

describe('the website scroll (docs/spec/fly-through.md, 2.5)', () => {
  it('scrollT rests at a stop until its rest ends', () => {
    const track = flyThroughTrack(
      { kind: 'road', theme: 'neon', stops: { b: linear(800), c: linear(800) } } as FlyThrough,
      refs('a', 'b', 'c'),
      frame,
    )
    const tops = [0, 1000, 2000]
    // without rest ends the move fills the segment, as before
    expect(scrollT(track, 500, tops)).toBeCloseTo(0.5)
    // stop 0 rests until 600 (a section 400 px taller than the viewport): the move is 600..1000
    const ends = [600, 1000, 2000]
    expect(scrollT(track, 300, tops, ends)).toBe(0)
    expect(scrollT(track, 600, tops, ends)).toBe(0)
    expect(scrollT(track, 800, tops, ends)).toBeCloseTo(0.5)
    expect(scrollT(track, 1000, tops, ends)).toBe(1)
    expect(scrollT(track, 1500, tops, ends)).toBeCloseTo(1.5)
  })
})
