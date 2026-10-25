// SPDX-License-Identifier: Apache-2.0
/**
 * Selecting bars and looping them (docs/spec/music.md, Transport). A bar is addressed by
 * its place in the score being shown: the melody score lists each section's bars once,
 * in document order; the full score writes the form out, so its n-th bar is the n-th
 * bar played.
 */
import {
  arrange,
  beatAt,
  secondsAt,
  TICKS_PER_QUARTER,
  timeline,
  type Arrangement,
  type MusicDoc,
} from '@gladoffice/music-core'

export type ScoreView = 'melody' | 'full'

/** A bar selection: the bar clicked first and the bar clicked last. */
export interface BarSelection {
  anchor: number
  focus: number
}
export interface BarRange {
  from: number
  to: number
}
/** Seconds into the song. */
export interface TimeRange {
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

/** The bars a view shows, in order: where each is in the score, by section and bar. */
export function displayBars(doc: MusicDoc, view: ScoreView): { section: string; bar: number }[] {
  if (view === 'full') return timeline(doc).map((t) => ({ section: t.section.id, bar: t.bar }))
  return doc.sections.flatMap((s) => s.bars.map((_, i) => ({ section: s.id, bar: i + 1 })))
}

/**
 * The time a range of a view's bars plays, or the whole song without a range. In the
 * melody score a bar plays where the form first has it, and the range ends at the last
 * bar's first time after that.
 */
export function loopRange(doc: MusicDoc, view: ScoreView, range: BarRange | null): TimeRange {
  const arrangement = arrange(doc)
  const played = arrangement.bars
  if (!played.length) return { start: 0, end: 0 }
  const end = played.at(-1)!
  const whole = { start: 0, end: secondsAt(arrangement, end.start + end.beats) }
  if (!range) return whole
  let first: number
  let last: number
  if (view === 'full') {
    first = Math.max(0, Math.min(range.from, played.length - 1))
    last = Math.max(first, Math.min(range.to, played.length - 1))
  } else {
    const bars = displayBars(doc, 'melody')
    const where = (index: number, after = 0) => {
      const bar = bars[index]
      return bar
        ? played.findIndex(
            (t, i) => i >= after && t.section.id === bar.section && t.bar === bar.bar,
          )
        : -1
    }
    // the first bar of the range that the form plays at all
    first = -1
    for (let i = range.from; i <= range.to && first < 0; i++) first = where(i)
    if (first < 0) return whole
    last = first
    for (let i = range.to; i >= range.from; i--) {
      const found = where(i, first)
      if (found >= 0) {
        last = found
        break
      }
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

/** The bars of a view that a time range covers (to show a loop after the view changes). */
export function barsAt(doc: MusicDoc, view: ScoreView, range: TimeRange): BarRange | null {
  const arrangement = arrange(doc)
  const played = arrangement.bars
  const from = beatAt(arrangement, range.start)
  const to = beatAt(arrangement, range.end)
  const first = played.findIndex((b) => b.start + b.beats > from + 1e-6)
  const last = played.reduce((found, b, i) => (b.start < to - 1e-6 ? i : found), -1)
  if (first < 0) return null
  if (last < first) return null
  if (view === 'full') return { from: first, to: last }
  const bars = displayBars(doc, 'melody')
  const indexes = played
    .slice(first, last + 1)
    .map((t) => bars.findIndex((b) => b.section === t.section.id && b.bar === t.bar))
    .filter((i) => i >= 0)
  return indexes.length ? { from: Math.min(...indexes), to: Math.max(...indexes) } : null
}

/** Seconds at `tick` into the timeline's bar `index`: the inverse of `playbackAt`. */
export function secondsAtTick(arrangement: Arrangement, index: number, tick: number): number {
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
  arrangement: Arrangement,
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

/** Locate the playback cursor in the expanded timeline, from the player's seconds. */
export function playbackAt(arrangement: Arrangement, seconds: number) {
  const beat = beatAt(arrangement, seconds)
  const index = arrangement.bars.findIndex((b) => beat >= b.start && beat < b.start + b.beats)
  if (index < 0) return null
  const bar = arrangement.bars[index]!
  return { index, bar, tick: (beat - bar.start) * TICKS_PER_QUARTER }
}
