// SPDX-License-Identifier: Apache-2.0
/** The arranger's sustain pedal spans (docs/spec/music.md, Arranger) and its sorted-list search. */
import type { NoteEvent } from './model'

export const EPS = 1e-9

/** a pedal mark at a time (the arranger's marks) */
interface PedalMark {
  at: number
  event: Pick<NoteEvent, 'pedal'>
}

/** How many leading items of `list` pass `test`, which holds for a prefix of the list. */
export function prefixLength<T>(list: readonly T[], test: (item: T) => boolean): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (test(list[mid]!)) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The sustain pedal's down spans from its marks; one never lifted lifts at `end`. */
export function pedalSpans(marks: PedalMark[], end: number): [number, number][] {
  const spans: [number, number][] = []
  let down: number | null = null
  for (const { at, event } of marks) {
    if (!event.pedal) continue
    if (down !== null && event.pedal !== 'down') {
      spans.push([down, at])
      down = null
    }
    if (event.pedal !== 'up' && down === null) down = at
  }
  if (down !== null) spans.push([down, end])
  return spans
}

/**
 * The first pedal span that holds `stop` inside it. Each span starts at or after the one
 * before ends, so only the first span ending after `stop` can hold it.
 */
export function pedalLookup(
  spans: [number, number][],
): (stop: number) => [number, number] | undefined {
  const ordered = spans.every(
    ([from, to], i) => from <= to && (i === 0 || from >= spans[i - 1]![1]),
  )
  return (stop) => {
    if (!ordered) return spans.find(([from, to]) => from < stop - EPS && stop < to - EPS)
    const span = spans[prefixLength(spans, ([, to]) => !(stop < to - EPS))]
    return span && span[0] < stop - EPS ? span : undefined
  }
}
