// SPDX-License-Identifier: Apache-2.0
/** Staff notation shared by the notes tracks and the accompaniment. Free of VexFlow. */
import {
  DRUM_PRESETS,
  drumKeyForPreset,
  VOICE_NUMBERS,
  eventPitches,
  staffPitch,
  timeVoice,
  type InstrumentPreset,
  type KeyInfo,
  type NoteEvent,
  type TimedEvent,
  type VoiceNo,
} from '@gladoffice/music-core'
import type { DrawnSyllable } from './lyric-text'

export interface StaffEvent extends Omit<NoteEvent, 'pitch' | 'chord' | 'vel'> {
  /** MIDI pitches, ascending; null is a rest */
  pitches: number[] | null
  /** percussion: VexFlow keys of the strokes ("f/4", "g/5/x2") */
  perc?: string[]
  /** tablature: the string and fret of each struck pitch, `pitch` its place in `pitches` */
  frets?: { string: number; fret: number; pitch: number }[]
  /** each verse's syllable as drawn, settled over its voice's whole verse by the layout */
  lyricShown?: Record<number, DrawnSyllable>
}
/** px between two lines of a tablature: wider than a staff's, for the numbers */
export const TAB_LINE = 12
export type Clef = 'treble' | 'bass' | 'alto' | 'tenor' | 'percussion'

/**
 * Each clef's top line as a diatonic index (octave × 7 + letter, C = 0): F5 treble, A3
 * bass, G4 alto, E4 tenor; the percussion staff uses the treble's lines.
 */
export const CLEF_TOP: Record<Clef, number> = {
  treble: 5 * 7 + 3,
  bass: 3 * 7 + 5,
  alto: 4 * 7 + 4,
  tenor: 4 * 7 + 2,
  percussion: 5 * 7 + 3,
}

/** The pitch `steps` lines and spaces below a clef's top line, with the key's accidental. */
export function staffStepPitch(clef: Clef, steps: number, key: KeyInfo): number {
  const diatonic = CLEF_TOP[clef] - steps
  const letter = ((diatonic % 7) + 7) % 7
  return staffPitch(letter, Math.floor(diatonic / 7), key)
}

export const fromNote = ({ pitch, chord, vel: _vel, ...marks }: NoteEvent): StaffEvent => ({
  ...marks,
  pitches: pitch === null ? null : eventPitches({ pitch, chord, ...marks }).sort((a, b) => a - b),
})
export const isRest = (e: StaffEvent) => e.pitches === null && !e.perc?.length

/**
 * A Bravura rest's ink below and above its key line, in staff spaces, measured from the
 * drawn glyphs (VexFlow draws a whole rest under its line, a half rest on it). Keyed by
 * VexFlow's duration names.
 */
export const REST_INK: Record<string, [below: number, above: number]> = {
  w: [0.5, 0],
  h: [0, 0.6],
  q: [1.5, 1.5],
  '8': [1, 0.75],
  '16': [2, 0.75],
  '32': [2, 1.75],
  '64': [3, 1.75],
}
/** free room between a moved rest and the nearest notehead, in staff spaces */
export const REST_CLEARANCE = 0.25
export const staffVoices = (events: StaffEvent[]): readonly VoiceNo[] =>
  (timingOf(events).voices ??= VOICE_NUMBERS.filter((v) =>
    events.some((e) => (e.voice ?? 1) === v),
  ))

/** Where each drum preset sits on a percussion staff (VexFlow keys). */
const KIT: Partial<Record<InstrumentPreset, string>> = {
  kick: 'f/4',
  kickDrum: 'f/4',
  snare: 'c/5',
  snareDrum: 'c/5',
  hat: 'g/5/x2',
  hiHat: 'g/5/x2',
  ride: 'f/5/x2',
  crash: 'a/5/x2',
}
/** Any other drum preset. */
const OTHER_DRUM = 'e/5'
export const kitKey = (preset: InstrumentPreset) => KIT[preset] ?? OTHER_DRUM
export const isDrumPreset = (preset: InstrumentPreset) => DRUM_PRESETS.includes(preset)
/** The General MIDI key a click on a drum track's staff writes: the preset's own key. */
const KIT_KEYS: Partial<Record<InstrumentPreset, number>> = { kick: 36, snare: 38, hat: 42 }
export const drumPitch = (preset: InstrumentPreset) =>
  drumKeyForPreset(preset) ?? KIT_KEYS[preset] ?? 38

/**
 * A notes track played by a drum voice (Schema 4): its General MIDI keys are drawn as
 * strokes at the preset's place on the kit staff, all on one line.
 */
export const drumStroke =
  (preset: InstrumentPreset) =>
  (e: StaffEvent): StaffEvent =>
    e.pitches === null
      ? e
      : {
          ...e,
          pitches: e.pitches.slice(0, 1),
          perc: [kitKey(preset)],
          // the one stroke is tied when any of the event's keys was
          ...(Array.isArray(e.tie) ? { tie: e.tie.length > 0 || undefined } : {}),
        }

export interface TimedStaffEvent extends Omit<TimedEvent, 'event'> {
  event: StaffEvent
}
/**
 * The times of a bar's events, worked out once: the layout and the drawing ask for them many
 * times over, and a bar an edit leaves alone keeps its list (full-score.ts). A list is never
 * changed once made.
 */
interface Timing {
  voices?: readonly VoiceNo[]
  staves: (readonly TimedStaffEvent[] | undefined)[]
  order?: readonly (TimedStaffEvent & { voice: VoiceNo })[]
}
const timings = new WeakMap<StaffEvent[], Timing>()
function timingOf(events: StaffEvent[]): Timing {
  let timing = timings.get(events)
  if (!timing) timings.set(events, (timing = { staves: [] }))
  return timing
}

/** Placement and indices inside one voice, using the format core's tuplet/grace rules. */
export function timeStaff(events: StaffEvent[], voice: VoiceNo = 1): readonly TimedStaffEvent[] {
  const { staves } = timingOf(events)
  return (staves[voice] ??= timeVoiceOf(events.filter((e) => (e.voice ?? 1) === voice)))
}
const timeVoiceOf = (own: StaffEvent[]): TimedStaffEvent[] =>
  timeVoice(own.map((e) => ({ ...e, pitch: e.pitches?.[0] ?? null }))).map((t) => ({
    ...t,
    event: own[t.index]!,
  }))

/** A beat's key: tuplet starts are fractions, so one beat in two voices may differ in the last bits. */
export const beatKey = (start: number) => Math.round(start * 1000) / 1000

/** Two timed events sound together at some tick (a tuplet's end compared by its beat key). */
export const overlaps = (
  a: { start: number; ticks: number },
  b: { start: number; ticks: number },
) => beatKey(a.start) < beatKey(b.start + b.ticks) && beatKey(b.start) < beatKey(a.start + a.ticks)

/** Every voice's events in time order (voice order at one start), graces included. */
export const timeOrder = (events: StaffEvent[]) =>
  (timingOf(events).order ??= staffVoices(events)
    .flatMap((voice) => timeStaff(events, voice).map((t) => ({ ...t, voice })))
    .sort((a, b) => a.start - b.start || a.voice - b.voice))

/** One line of words under a staff: a verse, or one voice's words of it. */
export interface LyricRow {
  verse: number
  voice?: VoiceNo
}
/**
 * The lines of words under a staff's bars: one a verse, or one a voice of a verse in which two
 * voices sing different words on the same beat (score-model.md, Lyrics on the score).
 */
export function lyricRows(bars: StaffEvent[][]): LyricRow[] {
  const voices = new Map<number, Set<VoiceNo>>()
  const apart = new Set<number>()
  for (const events of bars) {
    const words = new Map<string, string>()
    for (const { event, start, voice } of timeOrder(events)) {
      if (event.grace || isRest(event)) continue
      for (const { verse = 1, text } of event.lyric ?? []) {
        voices.set(verse, (voices.get(verse) ?? new Set()).add(voice))
        // a tuplet's starts are fractions
        const beat = `${verse}:${Math.round(start)}`
        if ((words.get(beat) ?? text) !== text) apart.add(verse)
        words.set(beat, text)
      }
    }
  }
  return [...voices]
    .sort(([a], [b]) => a - b)
    .flatMap(([verse, own]) =>
      apart.has(verse) ? [...own].sort().map((voice) => ({ verse, voice })) : [{ verse }],
    )
}

/** Drawn octave shift of each ottava line: notes under 8va are written an octave lower. */
export const OTTAVA_SHIFT = { '8va': -12, '15ma': -24, '8vb': 12, '15mb': 24 } as const
export type OttavaLine = keyof typeof OTTAVA_SHIFT

/** The ottava line over each event of one bar of a staff, and the line running on after it. */
export function ottavaBar(events: StaffEvent[], current?: OttavaLine) {
  const at = new Map<StaffEvent, OttavaLine>()
  for (const { event: e } of timeOrder(events)) {
    if (e.ottava) current = e.ottava === 'end' ? undefined : e.ottava
    if (current) at.set(e, current)
  }
  return { at, out: current }
}

export const hasTrillLine = (e: StaffEvent) => e.orn?.type === 'trill' && !!e.orn.line

/** Whether a trill's wavy line runs on past the voice's last note of the bar (over a tie). */
export function trillOut(events: StaffEvent[], voice: VoiceNo, incoming: boolean): boolean {
  let active = incoming
  let tied = true
  for (const { event: e } of timeStaff(events, voice)) {
    if (e.grace) continue
    active = hasTrillLine(e) || (active && tied)
    tied = !!e.tie
  }
  return active && tied
}
