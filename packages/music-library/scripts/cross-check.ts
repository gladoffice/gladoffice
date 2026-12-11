// SPDX-License-Identifier: Apache-2.0
/**
 * Two independent encodings of one movement compared note by note (docs/spec/music-library.md,
 * Cross-checked bulk import): the written notes as they sound in order, every repeat played.
 */
import { arrange, type MusicDoc, type NoteEvent } from '@gladoffice/music-core'

/** Marks that change how a note is played but not which note the encoding writes. */
const PLAYING_MARKS = [
  'art',
  'orn',
  'trem',
  'pedal',
  'arp',
  'slur',
  'tech',
  'dyn',
  'hairpin',
] as const

function writtenOnly(doc: MusicDoc): MusicDoc {
  const strip = (event: NoteEvent): NoteEvent => {
    const copy = { ...event }
    for (const mark of PLAYING_MARKS) delete copy[mark]
    return copy
  }
  return {
    ...doc,
    tracks: doc.tracks.map((t) => ({ ...t, mix: { ...t.mix, mute: false, solo: false } })),
    sections: doc.sections.map((s) => ({
      ...s,
      bars: s.bars.map((b) => ({
        ...b,
        notes: Object.fromEntries(Object.entries(b.notes).map(([id, e]) => [id, e.map(strip)])),
      })),
    })),
  }
}

export interface Played {
  pitch: number
  /** quarter-note beats from the first note */
  start: number
  /** quarter-note beats, ties joined */
  dur: number
  /** the 1-based bar of the played order */
  bar: number
}

const round = (n: number) => Math.round(n * 1e6) / 1e6

/**
 * Every written note in the played order (repeats and jumps followed), from the first note;
 * a pitch doubled at the same time and length by two parts counts once.
 */
export function playedNotes(doc: MusicDoc): Played[] {
  const arrangement = arrange(writtenOnly(doc))
  const notes = arrangement.tracks
    .filter((t) => t.track.kind === 'notes')
    .flatMap((t) =>
      t.events.flatMap((e) =>
        e.pitches.map((pitch) => ({
          pitch,
          start: e.start,
          dur: e.dur - (e.held ?? 0),
          bar: e.bar,
        })),
      ),
    )
  const first = Math.min(...notes.map((n) => n.start))
  const seen = new Map<string, Played>()
  for (const n of notes) {
    const note = {
      pitch: n.pitch,
      start: round(n.start - first),
      dur: round(n.dur),
      bar: n.bar + 1,
    }
    seen.set(`${note.pitch}@${note.start}/${note.dur}`, note)
  }
  return [...seen.values()].sort((a, b) => a.start - b.start || a.pitch - b.pitch)
}

export interface CrossCheck {
  agree: boolean
  /** notes in each encoding */
  notes: [number, number]
  /** notes in both, over the larger encoding's count (1 when they agree) */
  shared: number
  /** the bars of the first encoding's played order where they differ */
  bars: number[]
}

/** Whether two encodings write the same notes: pitch, onset and duration, bar by bar. */
export function crossCheck(a: MusicDoc, b: MusicDoc): CrossCheck {
  const left = playedNotes(a)
  const right = playedNotes(b)
  const key = (n: Played) => `${n.pitch}@${n.start}/${n.dur}`
  const inRight = new Set(right.map(key))
  const inLeft = new Set(left.map(key))
  const bars = new Set<number>()
  for (const n of left) if (!inRight.has(key(n))) bars.add(n.bar)
  // a note only the second has is placed in the first's bar that holds its onset
  const starts = left.map((n) => [n.start, n.bar] as const)
  for (const n of right) {
    if (inLeft.has(key(n))) continue
    let bar = starts[0]?.[1] ?? 1
    for (const [start, b] of starts) if (start <= n.start) bar = b
    bars.add(bar)
  }
  const both = left.filter((n) => inRight.has(key(n))).length
  return {
    agree: bars.size === 0 && left.length > 0,
    notes: [left.length, right.length],
    shared: both / Math.max(left.length, right.length, 1),
    bars: [...bars].sort((x, y) => x - y),
  }
}
