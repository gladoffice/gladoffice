// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/design-animation.md, Animated presentations: the show
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Step } from '../../animation/timeline'
import { SlideClock, stepsFrom, type ClockMoment } from './slide-clock'

const timeline = { length: 3000, segments: [{ start: 0 }, { start: 1000 }, { start: 2000 }] }
let seen: { at: number; run: boolean }[]
let stops: number
let clock: SlideClock

beforeEach(() => {
  vi.useFakeTimers()
  seen = []
  stops = 0
  clock = new SlideClock(
    timeline,
    ({ at, run }) => seen.push({ at, run }),
    () => stops++,
  )
})
afterEach(() => {
  clock.close()
  vi.useRealTimers()
})

it('it plays to the next pause point and waits', () => {
  clock.start()
  vi.advanceTimersByTime(999)
  expect(seen).toEqual([{ at: 0, run: true }])
  vi.advanceTimersByTime(60_000)
  expect(seen).toEqual([
    { at: 0, run: true },
    { at: 1000, run: false },
  ])
  expect(clock.forward()).toBe(true)
  expect(seen.at(-1)).toEqual({ at: 1000, run: true })
  expect(clock.segment).toBe(1)
})

it('forward while it plays jumps to the pause point', () => {
  clock.start()
  vi.advanceTimersByTime(300)
  clock.forward()
  expect(seen.at(-1)).toEqual({ at: 1000, run: false })
  vi.advanceTimersByTime(60_000)
  expect(seen).toHaveLength(2)
})

it('back shows the pause point before', () => {
  clock.start()
  expect(clock.back()).toBe(false)
  clock.forward()
  expect(clock.back()).toBe(false)
  clock.forward()
  vi.advanceTimersByTime(300)
  expect(clock.back()).toBe(true)
  expect(seen.at(-1)).toEqual({ at: 1000, run: false })
  clock.finish()
  expect(clock.back()).toBe(true)
  expect(seen.at(-1)).toEqual({ at: 2000, run: false })
})

it('at the end the slide goes on moving, and forward leaves it', () => {
  clock.start()
  clock.forward()
  clock.forward()
  clock.forward()
  clock.forward()
  vi.advanceTimersByTime(1000)
  expect(seen.at(-1)).toEqual({ at: 2000, run: true })
  expect(stops).toBe(3)
  expect(clock.forward()).toBe(false)
  clock.finish()
  expect(seen.at(-1)).toEqual({ at: 3000, run: true })
})

it('a segment sounds only the steps that start in it', () => {
  const step = (id: string, delay: number) => ({ id, delay, duration: 0, effect: 'fade' }) as Step
  const steps = [step('a', 0), step('b', 1000), step('c', 300), step('d', 700)]
  const moment: ClockMoment = { at: 1000, until: 2000, run: true, since: 0 }
  expect(stepsFrom(steps, moment).map((s) => [s.id, s.delay])).toEqual([
    ['b', 0],
    ['c', 300],
  ])
  expect(stepsFrom(steps, { ...moment, run: false })).toEqual([])
})
