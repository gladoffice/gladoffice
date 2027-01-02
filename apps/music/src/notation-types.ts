// SPDX-License-Identifier: Apache-2.0
// The score drawing's specs and drawn positions (notation.ts): bars, staves, systems, events.
import type { KeyInfo, TimeSig, VoiceNo } from '@gladoffice/music-core'
import type { Clef, LyricRow, OttavaLine, StaffEvent } from './staff-events'
import type { BarMarks, RampSpan } from './layout'
import type { SlurSpan } from './slur-spans'

export interface BarSpec {
  section: string
  /** 1-based bar of the section */
  bar: number
  /** the bar's events on each staff, in the order of `SystemSpec.staves` */
  events: StaffEvent[][]
  /** x and width in the system */
  x: number
  width: number
  clefAndKey: boolean
  /** each staff's clef in this bar; only in a score with clef changes, else `StaffSpec.clef` */
  clefs?: Clef[]
  /** the small clef before the bar line, on the staves whose next bar changes it */
  endClefs?: (Clef | undefined)[]
  time: boolean
  /** a double bar line after it (a section ends), a final one after the last bar */
  end: 'single' | 'double' | 'final'
  key?: KeyInfo
  previousKey?: string
  timeSig?: TimeSig
  ticks?: number
  partial?: boolean
  marks?: BarMarks
  ramp?: RampSpan
  endingStart?: boolean
  endingEnd?: boolean
}
export interface StaffSpec {
  /** the track a click on this staff belongs to ("drums" for the merged kit) */
  track: string
  /** in the system's first bar (`BarSpec.clefs`: the others) */
  clef: Clef
  /** semitones it sounds from where it is written: its events are the written ones, the bars' key the sounding one */
  transpose?: number
  /** the previous system's last note on this staff is tied into this one */
  tieIn: boolean
  tieInVoices?: VoiceNo[]
  hairpinIn?: 'cresc' | 'dim'
  /** the running hairpin is written as words: plain, or with a dashed line */
  hairpinTextIn?: 'plain' | 'dashes'
  /** an ottava line running on into the system */
  ottavaIn?: OttavaLine
  /** voices whose trill line runs on into the system over a tie */
  trillIn?: VoiceNo[]
  /** the strings of its tablature, drawn under it at `SystemSpec.tabs` */
  tab?: number
  /** the staff's own id when it is not the track's (the kit, a grand staff's lower half) */
  staff?: string
  /** false: no name at the system's start (a grand staff's lower half) */
  label?: false
  /** the lower half of a grand staff: braced to the staff above */
  grandLower?: true
  /** accompaniment: drawn in the lighter document ink */
  light?: true
}
export interface SystemSpec {
  width: number
  /**
   * Each stave's y and the system's height: the layout's spacing from the content
   * (layout.ts, staffSpacing) or print spacing (score-export.ts); without them, the fixed
   * STAVE_Y and STAFF_GAP
   */
  staffTops?: number[]
  height?: number
  /** from each staff's top line down to its tablature's */
  tabs?: (number | undefined)[]
  bars: BarSpec[]
  key: KeyInfo
  timeSig: [number, number]
  staves: StaffSpec[]
  /** the slurs drawn in this system (slur-spans.ts) */
  slurs?: SlurSpan[]
}

/** A fret number: its left end and width, its string's y, its place in the ascending pitches. */
export interface DrawnFret {
  x: number
  w: number
  y: number
  pitch: number
}
export interface DrawnEvent {
  note: number
  voice: VoiceNo
  /** The event's start in schema 2 ticks from the bar's start. */
  start: number
  ticks: number
  /** notehead x and the box of the drawn note */
  x: number
  /** the notehead's centre x, where a syllable is centred (Lyrics entry) */
  mid: number
  box: { x: number; y: number; w: number; h: number }
  rest: boolean
  /** y of each notehead (a rest's glyph), in the order of the event's ascending pitches */
  heads: number[]
  frets?: DrawnFret[]
  /** the stem's x and its ends, when the note has one: a click there takes the whole chord */
  stem?: { x: number; top: number; bottom: number }
}
export interface DrawnStaff {
  track: string
  /** the staff's id: the track's, or StaffSpec.staff */
  staff: string
  clef: Clef
  transpose?: number
  /** y of the top and bottom staff lines */
  top: number
  bottom: number
  /** y of the tablature's top and bottom lines */
  tab?: { top: number; bottom: number }
  events: DrawnEvent[]
  /** where `drawLyrics` puts this staff's words: its lines (`rows`) from `base` down */
  lyrics?: { base: number; line: number; size: number; rows: LyricRow[] }
}
export interface DrawnBar {
  /** not drawn yet: its place from the layout, and no notes (near-systems.ts) */
  sketch?: true
  section: string
  bar: number
  x: number
  width: number
  /** x where the notes start (after clef, key and time) */
  notesX: number
  ticks: number
  timeSig: TimeSig
  key: KeyInfo
  staves: DrawnStaff[]
}

/** A system's drawing, which can rest after each step; its bars once it is whole. */
export type SystemSteps = Generator<void, DrawnBar[], void>

/** A drawn mark's box, y down. */
export interface Rect {
  x0: number
  x1: number
  y0: number
  y1: number
}
