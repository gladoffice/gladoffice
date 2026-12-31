// SPDX-License-Identifier: Apache-2.0
// The ABC reader's types (abc-read.ts): items, groups, voice bars, voices, sections, tunes.
import type { Bar, NoteEvent, TimeSig, TrackClef } from '../model'
import type { AbcKey } from './abc-keys'

export type ReportFn = (kind: 'dropped' | 'approximated', what: string, voice?: Voice) => void

/** One written note, chord or rest; `written` in ticks (fractional until checked). */
export interface Item {
  event: NoteEvent
  written: number
  grace?: boolean
  /** an `x` rest: a spacer that shows nothing */
  invisible?: boolean
  group?: Group
  chords?: string[]
  /** a tempo change at this place (a marker: no event) */
  tempo?: number
  /** the letter (0-6) and octave `pitch` was written with, for ornament auxiliaries */
  spell?: { letter: number; octave: number }
}
/** A tuplet `(p:q:r`: p notes in the time of q, over the next r notes. */
export interface Group {
  p: number
  q: number
  left: number
  members: Item[]
}
export interface VoiceBar {
  section: number
  /** overlay voices (`&`): index 0 is the voice itself */
  layers: Item[][]
  fields: Omit<Bar, 'notes' | 'key' | 'timeSig' | 'chords' | 'tempoAt' | 'partial'>
  key: string
  /** a clef change at the bar's start (Tracks › Clef changes) */
  clef?: TrackClef
  /** undefined: free meter */
  meter?: TimeSig
  /** a multi-measure rest bar: its rest fills whatever the bar's length is */
  measureRest?: boolean
}
export interface Voice {
  id: string
  name?: string
  /** the clef its V: field (or a tune's K:) names (Tracks › Clef) */
  clef?: TrackClef
  /** a clef change inside the bar being read, and how many items stood before it */
  nextClef?: { clef: TrackClef; items: number }
  program?: number
  percussion?: boolean
  bars: VoiceBar[]
  /** reading state */
  key: AbcKey
  meter?: TimeSig
  free: boolean
  unit: number
  cur: VoiceBar
  layer: number
  barAcc: Map<string, number>
  tiedFrom: Map<string, number>
  last?: Item
  /** pending broken rhythm multiplier for the next item */
  broken?: number
  group?: Group
  decos: string[]
  chords: string[]
  words: string[]
  slurs: number[]
  slurStarts: number[]
  hairpinEnd: boolean
  ending?: number[]
  repeatStart: boolean
  lyricNotes: { item: Item; bar: VoiceBar }[]
  /** the last `w:` lines' notes, how many verses they are, and the last one's words */
  lyricBlock?: { notes: Voice['lyricNotes']; verse: number; text: string; version: string }
}
export interface Section {
  label: string
  name?: string
}
export interface Tune {
  lyrics?: import('../lyric-versions').LyricVersions
  x?: number
  /** the clef the header's K: names: the voices' unless their V: names one */
  clef?: TrackClef
  title: string
  composer?: string
  bpm?: number
  key: AbcKey
  meter?: TimeSig
  free: boolean
  voices: Voice[]
  sections: Section[]
  /** header P: play order, as part labels */
  order?: string[]
}
