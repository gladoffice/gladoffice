// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  addLap,
  addTime,
  countdown,
  countdownText,
  elapsed,
  hasEnded,
  lapTimes,
  leftOf,
  LONGEST,
  newStopwatch,
  pauseOrGo,
  readCountdowns,
  readStopwatch,
  settle,
  startOrStop,
  stopwatchText,
} from '../../src/timer'

const MINUTE = 60_000
const T = Date.UTC(2027, 0, 1, 12)

describe('a countdown', () => {
  it('measures against the clock, however long nobody looked', () => {
    const timer = countdown(1, 10 * MINUTE, T)
    expect(leftOf(timer, T + 4 * MINUTE)).toBe(6 * MINUTE)
    expect(settle(timer, T + 4 * MINUTE)).toBe(timer)
    const woken = settle(timer, T + 300 * MINUTE)
    expect(hasEnded(woken)).toBe(true)
    expect(leftOf(woken, T + 301 * MINUTE)).toBe(0)
  })
  it('keeps what is left while paused, and goes on from there', () => {
    const paused = pauseOrGo(countdown(1, 10 * MINUTE, T), T + MINUTE)
    expect(leftOf(paused, T + 60 * MINUTE)).toBe(9 * MINUTE)
    expect(pauseOrGo(paused, T + 60 * MINUTE).ends).toBe(T + 69 * MINUTE)
  })
  it('starts again with its whole length once it ended', () => {
    const ended = settle(countdown(1, MINUTE, T), T + MINUTE)
    expect(pauseOrGo(ended, T + 5 * MINUTE)).toEqual(countdown(1, MINUTE, T + 5 * MINUTE))
  })
  it('takes a minute more while running, paused and ended', () => {
    const timer = countdown(1, 2 * MINUTE, T)
    expect(leftOf(addTime(timer, MINUTE, T + MINUTE), T + MINUTE)).toBe(2 * MINUTE)
    const paused = pauseOrGo(timer, T + MINUTE)
    expect(addTime(paused, MINUTE, T)).toMatchObject({ left: 2 * MINUTE, ends: null })
    const ended = settle(timer, T + 9 * MINUTE)
    const again = addTime(ended, MINUTE, T + 9 * MINUTE)
    expect(leftOf(again, T + 9 * MINUTE)).toBe(MINUTE)
    expect(again.length).toBe(3 * MINUTE)
  })
  it('a short countdown that ended runs for the whole minute added', () => {
    const ended = settle(countdown(1, 10_000, T), T + MINUTE)
    const again = addTime(ended, MINUTE, T + MINUTE)
    expect(leftOf(again, T + MINUTE)).toBe(MINUTE)
    expect(leftOf(again, T + MINUTE + 1000)).toBe(MINUTE - 1000)
  })
  it('never grows past the longest', () => {
    const timer = addTime(countdown(1, LONGEST, T), MINUTE, T)
    expect(leftOf(timer, T)).toBe(LONGEST)
  })
  it('never shows more than the whole when the clock is set back', () => {
    expect(leftOf(countdown(1, MINUTE, T), T - 60 * MINUTE)).toBe(MINUTE)
  })
  it('is kept across a reload, ended when its time was over meanwhile', () => {
    const kept = JSON.stringify([
      countdown(1, MINUTE, T),
      countdown(2, 9 * MINUTE, T),
      { id: 3 },
      null,
    ])
    const [first, second, ...rest] = readCountdowns(kept, T + 2 * MINUTE)
    expect(hasEnded(first!)).toBe(true)
    expect(leftOf(second!, T + 2 * MINUTE)).toBe(7 * MINUTE)
    expect(rest).toEqual([])
    expect(readCountdowns('{', T)).toEqual([])
    expect(readCountdowns(null, T)).toEqual([])
  })
})

describe('the stopwatch', () => {
  it('adds up its runs', () => {
    let watch = startOrStop(newStopwatch(), T)
    watch = startOrStop(watch, T + 1000)
    expect(elapsed(watch, T + 9000)).toBe(1000)
    watch = startOrStop(watch, T + 10_000)
    expect(elapsed(watch, T + 12_000)).toBe(3000)
  })
  it('takes laps only while it runs', () => {
    let watch = startOrStop(newStopwatch(), T)
    watch = addLap(addLap(watch, T + 2000), T + 5000)
    expect(lapTimes(watch)).toEqual([
      { lap: 2000, total: 2000 },
      { lap: 3000, total: 5000 },
    ])
    const stopped = startOrStop(watch, T + 6000)
    expect(addLap(stopped, T + 7000)).toBe(stopped)
  })
  it('is kept across a reload, a broken one begins anew', () => {
    const watch = addLap(startOrStop(newStopwatch(), T), T + 1000)
    expect(readStopwatch(JSON.stringify(watch))).toEqual(watch)
    expect(readStopwatch('{"before":-1}')).toEqual(newStopwatch())
    expect(readStopwatch(null)).toEqual(newStopwatch())
  })
})

it('writes times', () => {
  expect([300_000, 299_001, 1, 0, 3_600_000, 3_599_001].map(countdownText)).toEqual([
    '5:00',
    '5:00',
    '0:01',
    '0:00',
    '1:00:00',
    '1:00:00',
  ])
  expect([0, 5379, 65_000, 3_605_370].map(stopwatchText)).toEqual([
    '0:00.00',
    '0:05.37',
    '1:05.00',
    '1:00:05.37',
  ])
})
