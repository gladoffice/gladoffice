// SPDX-License-Identifier: Apache-2.0
// The labels of a one-track sound, a WAV's cue points and an MP3's or FLAC's chapters, move with
// the sound they mark (docs/spec/audio.md, More effects › Labels).
import type { Label } from './model'

/** an edit of the timeline: [from, to) became `length` frames */
export interface Moved {
  from: number
  /** Infinity: all that follows */
  to: number
  length: number
  /** the same sound at another speed or backwards, so a place inside it is known too */
  how?: 'stretched' | 'reversed' | undefined
}

/** whether what plays after `from` plays at another time than before */
export const movesSound = ({ from, to, length, how }: Moved): boolean =>
  how !== undefined || length !== to - from

/**
 * The labels after the edit, the same list where none moved. What was cut out takes its labels
 * with it, and a range is cut to what is left of it. Inside a sound that came back shorter in
 * another way (Remove silence) no place is known: a label that starts there goes, a range that
 * ends there is a point at its start. A sound played backwards takes the labels in it to where
 * their sound is now; a range over its edge stays, as its sound is in two places.
 */
export function movedLabels(labels: readonly Label[], edit: Moved): readonly Label[] {
  const { from, to, length, how } = edit
  if (how === 'reversed') {
    const last = from + length
    const out = labels.map((l) => {
      // a point where it ends marks what follows, if anything does
      if (l.at < from || l.end > last || l.at >= to) return l
      // a point marks the frame that starts there, so a second Reverse brings it back
      const end = Math.max(l.end, l.at + 1)
      const at = from + last - end
      return { ...l, at, end: l.end > l.at ? from + last - l.at : at }
    })
    return out.every((l, i) => l === labels[i])
      ? labels
      : out.sort((a, b) => a.at - b.at || a.end - b.end)
  }
  const cut = length === 0
  const inside = (t: number): number | undefined => {
    if (how === 'stretched') return from + Math.round(((t - from) * length) / (to - from))
    return length >= to - from ? t : undefined
  }
  const after = (t: number) => t - to + from + length
  const start = (t: number) => {
    // a label where the cut begins marks what now follows it, if anything does
    if (t < from || (t === from && from < to && to < Infinity)) return t
    return t >= to ? after(t) : inside(t)
  }
  const end = (t: number) => (t <= from ? t : t >= to ? after(t) : inside(t))
  const out = labels.flatMap((label): Label[] => {
    const isRange = label.end > label.at
    const at = start(label.at) ?? (isRange && cut ? from : undefined)
    if (at === undefined) return []
    const last = isRange ? (end(label.end) ?? (cut ? from : at)) : at
    if (isRange && cut && last <= at) return []
    return at === label.at && last === label.end ? [label] : [{ ...label, at, end: last }]
  })
  return out.length === labels.length && out.every((l, i) => l === labels[i]) ? labels : out
}

/** the labels of `before` that `after` has no more */
export function goneLabels(before: readonly Label[], after: readonly Label[]): Label[] {
  if (before === after) return []
  const ids = new Set(after.map((l) => l.id))
  return before.filter((l) => !ids.has(l.id))
}
