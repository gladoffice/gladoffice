// SPDX-License-Identifier: Apache-2.0
// Countdowns and the stopwatch (docs/spec/tools.md, Timer). Both keep moments of the clock and
// count nothing, so a sleeping computer, a slowed background tab or a reload loses no time. Times
// are in milliseconds, `now` is the clock's (Date.now()).

/** A countdown: running with an end, resting without one; ended when nothing is left. */
export interface Countdown {
  id: number
  /** how long it was set for, with the minutes added since */
  length: number
  /** what was left when it last rested */
  left: number
  /** when it ends, while it runs */
  ends: number | null
}

/** the longest countdown: 99 h 59 min 59 s */
export const LONGEST = (100 * 3600 - 1) * 1000

export const countdown = (id: number, length: number, now: number): Countdown => ({
  id,
  length,
  left: length,
  ends: now + length,
})

/** What is left; a clock set back never gives more than the whole. */
export const leftOf = ({ ends, left, length }: Countdown, now: number): number =>
  ends === null ? left : Math.min(length, Math.max(0, ends - now))

export const hasEnded = ({ ends, left }: Countdown): boolean => ends === null && left === 0

/** Pauses a running countdown, goes on with a resting one, starts an ended one again. */
export function pauseOrGo(timer: Countdown, now: number): Countdown {
  if (timer.ends !== null) return { ...timer, left: leftOf(timer, now), ends: null }
  const left = timer.left || timer.length
  return { ...timer, left, ends: now + left }
}

/** More time; an ended countdown runs again for just that long. */
export function addTime(timer: Countdown, more: number, now: number): Countdown {
  if (hasEnded(timer)) return { ...countdown(timer.id, more, now), length: timer.length }
  const left = Math.min(LONGEST, leftOf(timer, now) + more)
  const length = Math.max(left, Math.min(LONGEST, timer.length + more))
  return { ...timer, length, left, ends: timer.ends === null ? null : now + left }
}

/** The countdown at rest once its time is over, else as it is. */
export const settle = (timer: Countdown, now: number): Countdown =>
  timer.ends !== null && leftOf(timer, now) === 0 ? { ...timer, left: 0, ends: null } : timer

/** The stopwatch: the time before its last start, that start while it runs, and the laps' ends. */
export interface Stopwatch {
  before: number
  since: number | null
  laps: number[]
}

export const newStopwatch = (): Stopwatch => ({ before: 0, since: null, laps: [] })

export const elapsed = ({ before, since }: Stopwatch, now: number): number =>
  since === null ? before : before + Math.max(0, now - since)

export const startOrStop = (watch: Stopwatch, now: number): Stopwatch =>
  watch.since === null
    ? { ...watch, since: now }
    : { ...watch, before: elapsed(watch, now), since: null }

export const addLap = (watch: Stopwatch, now: number): Stopwatch =>
  watch.since === null ? watch : { ...watch, laps: [...watch.laps, elapsed(watch, now)] }

/** Each lap's own time, and the time on the stopwatch at its end, in order. */
export const lapTimes = ({ laps }: Stopwatch): { lap: number; total: number }[] =>
  laps.map((total, at) => ({ lap: total - (laps[at - 1] ?? 0), total }))

const two = (n: number) => String(n).padStart(2, '0')

/** `5:00`, `1:05:00`; a started second counts as whole, so that zero means the end. */
export function countdownText(left: number): string {
  const seconds = Math.ceil(left / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`
}

/** `0:05.37`, `1:00:05.37`: to the hundredth, never ahead of the time. */
export function stopwatchText(time: number): string {
  const hundredths = Math.floor(time / 10)
  return `${countdownText(Math.floor(hundredths / 100) * 1000)}.${two(hundredths % 100)}`
}

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
const parsed = (text: string | null): unknown => {
  try {
    return JSON.parse(text ?? 'null')
  } catch {
    return null
  }
}

/** Kept countdowns (JSON); one whose time was over meanwhile has ended, and broken ones are left out. */
export function readCountdowns(text: string | null, now: number): Countdown[] {
  const kept = parsed(text)
  return (Array.isArray(kept) ? (kept as (Partial<Countdown> | null)[]) : []).flatMap((timer) =>
    timer &&
    isTime(timer.id) &&
    isTime(timer.length) &&
    isTime(timer.left) &&
    (timer.ends === null || isTime(timer.ends))
      ? [settle(timer as Countdown, now)]
      : [],
  )
}

/** The kept stopwatch (JSON), or a new one. */
export function readStopwatch(text: string | null): Stopwatch {
  const kept = parsed(text) as Partial<Stopwatch> | null
  return kept &&
    isTime(kept.before) &&
    (kept.since === null || isTime(kept.since)) &&
    Array.isArray(kept.laps) &&
    kept.laps.every(isTime)
    ? (kept as Stopwatch)
    : newStopwatch()
}
