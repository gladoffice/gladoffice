// SPDX-License-Identifier: Apache-2.0
// The playing score cursor glides between its placements only when the music moves on
// (docs/testing/background-tabs.md, In front: Music playing).
import { afterEach, expect, it, vi } from 'vitest'
import { followCursor } from '../src/cursor-follow'
import { glides } from '../src/score-hit'

const at = (system: number, x: number) => ({ system, x, top: 0, height: 40 })

it('a playing cursor glides forward on its system and jumps on a loop wrap, a seek back or a new system', () => {
  expect(glides(at(0, 100), at(0, 112), 0.1, 100)).toBe(true)
  // a count-in: placed where it stands
  expect(glides(at(0, 100), at(0, 100), 0.1, 100)).toBe(true)
  // a loop's wrap or a seek back on the same system
  expect(glides(at(0, 300), at(0, 40), 0.1, 100)).toBe(false)
  // the next system, or one before it
  expect(glides(at(0, 600), at(1, 20), 0.1, 100)).toBe(false)
  expect(glides(at(2, 20), at(1, 500), 0.1, 100)).toBe(false)
  // shown or hidden
  expect(glides(null, at(0, 10), 0.1, 100)).toBe(false)
  expect(glides(at(0, 10), null, 0.1, 100)).toBe(false)
})

it('a seek or the return to a rested tab jumps even further right on the same system', () => {
  // the first place after the loop stopped
  expect(glides(at(0, 100), at(0, 300), NaN, 100)).toBe(false)
  // back to a repeat's first pass, drawn further right
  expect(glides(at(0, 100), at(0, 300), -8, 100)).toBe(false)
  // ahead by half a second
  expect(glides(at(0, 100), at(0, 300), 0.5, 100)).toBe(false)
})

afterEach(() => vi.unstubAllGlobals())

it('at 24 frames a second each glide lasts until the next place', () => {
  let next: FrameRequestCallback = () => {}
  vi.stubGlobal('requestAnimationFrame', (tick: FrameRequestCallback) => ((next = tick), 1))
  vi.stubGlobal('cancelAnimationFrame', () => (next = () => {}))
  let time = 0
  const places: { time: number; moved: number; ms: number }[] = []
  const stop = followCursor(
    () => time / 1000,
    (_at, moved, ms) => places.push({ time, moved, ms }),
  )
  for (let frame = 0; frame < 24; frame++) next((time = (frame * 1000) / 24))
  expect(places[0]).toEqual({ time: 0, moved: NaN, ms: 200 })
  for (const [i, place] of places.slice(1).entries()) {
    expect(place.ms).toBeCloseTo(125)
    expect(place.time - places[i]!.time).toBeCloseTo(place.ms)
    expect(place.moved).toBeCloseTo(0.125)
  }
  const count = places.length
  expect(count).toBe(8)
  stop()
  next(5000)
  expect(places).toHaveLength(count)
})
