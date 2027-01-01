// SPDX-License-Identifier: Apache-2.0
/**
 * Selecting bars and looping them (docs/spec/music.md, Transport). A bar is addressed by
 * its place in the score, which shows the form as written: each section's bars once, in
 * document order (One score).
 */
import {
  beatAt,
  secondsAt,
  TICKS_PER_QUARTER,
  type ArrangedTime,
  type MusicDoc,
} from '@gladoffice/music-core'
import { arrangedTime } from './score-read'

/** A bar selection: the bar clicked first and the bar clicked last. */
export interface BarSelection {
  anchor: number
  focus: number
}
export interface BarRange {
  from: number
  to: number
}
export const inRange = (range: BarRange | null, index: number) =>
  !!range && index >= range.from && index <= range.to

/** Seconds into the song. */
interface TimeRange {
  start: number
  end: number
}

/** A click on bar `index`; with Shift it extends the selection from its anchor. */
export function selectBar(
  selection: BarSelection | null,
  index: number,
  extend: boolean,
): BarSelection {
  return extend && selection
    ? { anchor: selection.anchor, focus: index }
    : { anchor: index, focus: index }
}

export const barsOf = (selection: BarSelection | null): BarRange | null =>
  selection
    ? {
        from: Math.min(selection.anchor, selection.focus),
        to: Math.max(selection.anchor, selection.focus),
      }
    : null

/** The bars the score shows, in order: where each is, by section and bar. */
export function displayBars(doc: MusicDoc): { section: string; bar: number }[] {
  return doc.sections.flatMap((s) => s.bars.map((_, i) => ({ section: s.id, bar: i + 1 })))
}

/**
 * The time a range of the score's bars plays, or the whole song without a range. A bar
 * plays where the form first has it, and the range ends at the last bar's first time
 * after that.
 */
export function loopRange(doc: MusicDoc, range: BarRange | null): TimeRange {
  const arrangement = arrangedTime(doc)
  const played = arrangement.bars
  if (!played.length) return { start: 0, end: 0 }
  const end = played.at(-1)!
  const whole = { start: 0, end: secondsAt(arrangement, end.start + end.beats) }
  if (!range) return whole
  const bars = displayBars(doc)
  const where = (index: number, after = 0) => {
    const bar = bars[index]
    return bar
      ? played.findIndex((t, i) => i >= after && t.section.id === bar.section && t.bar === bar.bar)
      : -1
  }
  // the first bar of the range that the form plays at all
  let first = -1
  for (let i = range.from; i <= range.to && first < 0; i++) first = where(i)
  if (first < 0) return whole
  let last = first
  for (let i = range.to; i >= range.from; i--) {
    const found = where(i, first)
    if (found >= 0) {
      last = found
      break
    }
  }
  return {
    start: secondsAt(arrangement, played[first]!.start),
    end: secondsAt(arrangement, played[last]!.start + played[last]!.beats),
  }
}

/** Where playback is at `at` seconds, inside the loop once it has reached its end. */
export function wrapPosition(at: number, loop: TimeRange | null): number {
  if (!loop || at < loop.end) return at
  const span = loop.end - loop.start
  return span > 0 ? loop.start + ((at - loop.start) % span) : loop.start
}

/** A loop on the sound's own samples. */
export interface SampleLoop {
  first: number
  length: number
}

/** `loop` at `rate` samples a second, where it is longer than `most` samples. */
export function longLoop(loop: TimeRange | null, rate: number, most: number): SampleLoop | null {
  if (!loop) return null
  const first = Math.round(loop.start * rate)
  const length = Math.round(loop.end * rate) - first
  return length > most ? { first, length } : null
}

/** The sample that sounds at `at`, which counts on past the loop's end. */
export const wrapSample = (at: number, { first, length }: SampleLoop): number =>
  first + ((at - first) % length)

/** The written bars a time range covers. */
export function barsAt(doc: MusicDoc, range: TimeRange): BarRange | null {
  const arrangement = arrangedTime(doc)
  const played = arrangement.bars
  const from = beatAt(arrangement, range.start)
  const to = beatAt(arrangement, range.end)
  const first = played.findIndex((b) => b.start + b.beats > from + 1e-6)
  const last = played.reduce((found, b, i) => (b.start < to - 1e-6 ? i : found), -1)
  if (first < 0) return null
  if (last < first) return null
  const bars = displayBars(doc)
  const indexes = played
    .slice(first, last + 1)
    .map((t) => bars.findIndex((b) => b.section === t.section.id && b.bar === t.bar))
    .filter((i) => i >= 0)
  return indexes.length ? { from: Math.min(...indexes), to: Math.max(...indexes) } : null
}

/** Seconds at `tick` into the timeline's bar `index`: the inverse of `playbackAt`. */
export function secondsAtTick(arrangement: ArrangedTime, index: number, tick: number): number {
  const bar = arrangement.bars[index]
  if (!bar) return 0
  return secondsAt(
    arrangement,
    bar.start + Math.max(0, Math.min(tick / TICKS_PER_QUARTER, bar.beats)),
  )
}

/**
 * Where a melody-score bar plays nearest to `near` seconds, `tick` into it: the form may
 * play it more than once (or not at all: null).
 */
export function secondsAtBar(
  arrangement: ArrangedTime,
  section: string,
  bar: number,
  tick: number,
  near: number,
): number | null {
  let best: number | null = null
  arrangement.bars.forEach((b, i) => {
    if (b.section.id !== section || b.bar !== bar) return
    const at = secondsAtTick(arrangement, i, tick)
    if (best === null || Math.abs(at - near) < Math.abs(best - near)) best = at
  })
  return best
}

/**
 * Locate the playback cursor in the expanded timeline, from the player's seconds; its
 * `bar` names the written bar of the current pass.
 */
export function playbackAt(arrangement: ArrangedTime, seconds: number) {
  const beat = beatAt(arrangement, seconds)
  const last = arrangement.bars.at(-1)
  if (last && beat >= last.start + last.beats)
    return {
      index: arrangement.bars.length - 1,
      bar: last,
      tick: last.beats * TICKS_PER_QUARTER,
    }
  const index = arrangement.bars.findIndex((b) => beat >= b.start && beat < b.start + b.beats)
  if (index < 0) return null
  const bar = arrangement.bars[index]!
  return { index, bar, tick: (beat - bar.start) * TICKS_PER_QUARTER }
}

/**
 * From seconds of one side of a run to the same bar and beat of the other (docs/spec/ai.md,
 * Hear an AI edit before it is kept): the bar's section, its number there and the time round
 * tell it; where the other side has no such bar, the nearest one before it that both have.
 */
export function samePlace(from: MusicDoc, to: MusicDoc): (seconds: number) => number {
  if (from === to) return (seconds) => seconds
  let sides: [ArrangedTime, ArrangedTime] | undefined
  return (seconds) => {
    if (seconds <= 0) return 0
    const [here, there] = (sides ??= [arrangedTime(from), arrangedTime(to)])
    const at = playbackAt(here, seconds)
    for (let i = at?.index ?? -1; i >= 0; i--) {
      const own = here.bars[i]!
      const same = (b: ArrangedTime['bars'][number]) =>
        b.section.id === own.section.id &&
        b.bar === own.bar &&
        b.pass === own.pass &&
        b.repeatPass === own.repeatPass
      // D.C. and D.S. play a bar again in the same pass
      const nth = here.bars.slice(0, i).filter(same).length
      const found = there.bars.filter(same)[nth]
      if (found) return secondsAtTick(there, there.bars.indexOf(found), at!.tick)
    }
    return 0
  }
}

/** Seconds a scrub key moves the playhead by */
const SCRUB_KEYS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowDown: -1,
  ArrowRight: 1,
  ArrowUp: 1,
  PageDown: -10,
  PageUp: 10,
}

/** Where a key on the time slider moves the playhead, in seconds; null for another key. */
export function scrubTarget(key: string, position: number, duration: number): number | null {
  const step = SCRUB_KEYS[key]
  return key === 'Home' ? 0 : key === 'End' ? duration : step === undefined ? null : position + step
}
