// SPDX-License-Identifier: Apache-2.0
/**
 * The score model of `.gladmusic` (docs/spec/music.md, Score model): types, durations
 * in ticks (1/192 of a whole note), instrument presets with their parameters, and defaults.
 */

import { CLASSIC_KEYS } from './synth/instruments'
import { CORE_VOICES } from './synth/core-voices'
import { VOICES } from './synth/instruments/index'
import type { Voice } from './synth/instruments/voice'
import type { VoiceData } from './synth/voice-data'
import type { LyricVersions } from './lyric-versions'
import type { MusicReference } from './reference'
import type { TrackCurves } from './curves'
import type { TrackTab } from './tab'
import type { Metadata } from '@gladoffice/gladformat/metadata'

export const MUSIC_MIME = 'application/vnd.gladoffice.music+json'
export const MUSIC_EXTENSION = 'gladmusic'

export type DurationBase = 1 | 2 | 4 | 8 | 16 | 32 | 64
export interface Duration {
  base: DurationBase
  dots?: 1 | 2
}
/** The articulations (Schema 2; staccatissimo and marcato: Schema 4). */
export const ARTICULATIONS = [
  'staccato',
  'accent',
  'tenuto',
  'fermata',
  'staccatissimo',
  'marcato',
] as const
export type Articulation = (typeof ARTICULATIONS)[number]
/** Schema 2's dynamics; the schema 3 ones follow. */
export const BASIC_DYNAMICS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'] as const
export const LEVEL_DYNAMICS = ['pppp', 'ppp', ...BASIC_DYNAMICS, 'fff', 'ffff'] as const
/** Dynamics that play a momentary level (docs/spec/music.md, Schema 3). */
export const ACCENT_DYNAMICS = [
  'sf',
  'sfz',
  'sffz',
  'fz',
  'rf',
  'rfz',
  'fp',
  'sfp',
  'sfpp',
  'fzp',
] as const
export const DYNAMICS = [...LEVEL_DYNAMICS, ...ACCENT_DYNAMICS] as const
export type Dynamic = (typeof DYNAMICS)[number]
export type LevelDynamic = (typeof LEVEL_DYNAMICS)[number]
export type AccentDynamic = (typeof ACCENT_DYNAMICS)[number]
export const isAccentDynamic = (d: Dynamic | undefined): d is AccentDynamic =>
  (ACCENT_DYNAMICS as readonly string[]).includes(d ?? '')
/** The velocity scale of each level dynamic (docs/spec/music.md, Schema 2 and 3). */
export const DYNAMIC_LEVELS: Record<LevelDynamic, number> = {
  pppp: 0.1,
  ppp: 0.16,
  pp: 0.25,
  p: 0.4,
  mp: 0.55,
  mf: 0.7,
  f: 0.85,
  ff: 1,
  fff: 1.15,
  ffff: 1.3,
}
/** An accent's peak from the level before it, and the level after it (undefined: unchanged). */
export function accentLevels(dyn: AccentDynamic, before: number): { peak: number; after?: number } {
  const sf = Math.max(0.85, before * 1.3)
  switch (dyn) {
    case 'sffz':
      return { peak: Math.max(1, before * 1.3) }
    case 'fp':
      return { peak: 0.85, after: DYNAMIC_LEVELS.p }
    case 'sfp':
    case 'fzp':
      return { peak: sf, after: DYNAMIC_LEVELS.p }
    case 'sfpp':
      return { peak: sf, after: DYNAMIC_LEVELS.pp }
    default:
      return { peak: sf }
  }
}
export type Hairpin = 'cresc' | 'dim' | 'end'
export type Pedal = 'down' | 'up' | 'change'
/** A sustain pedal mark inside an event: ticks after its start (schema 4). */
export interface PedalAt {
  at: number
  pedal: Pedal
}
export type Arpeggio = 'up' | 'down'
export type GraceKind = 'acciaccatura' | 'appoggiatura'
/** Slurs that end and start at an event, by number (docs/spec/music.md, Schema 3). */
export interface SlurMarks {
  start?: number[]
  end?: number[]
}
export interface HairpinText {
  text: string
  dashes?: true
}
export interface Tremolo {
  marks: 1 | 2 | 3 | 4
  /** a two-note tremolo with the voice's next event */
  pair?: true
  unmeasured?: true
}
export const ORNAMENTS = [
  'trill',
  'turn',
  'delayedTurn',
  'invertedTurn',
  'delayedInvertedTurn',
  'mordent',
  'invertedMordent',
] as const
export type OrnamentType = (typeof ORNAMENTS)[number]
export type WrittenAlter = -2 | -1 | 0 | 1 | 2
export interface Ornament {
  type: OrnamentType
  /** MIDI pitch of the auxiliary above */
  upper?: number
  /** MIDI pitch of the auxiliary below */
  lower?: number
  /** a written accidental above the sign; 0 is a natural */
  accUpper?: WrittenAlter
  accLower?: WrittenAlter
  /** a trill's wavy line */
  line?: true
}
/** Which auxiliaries an ornament plays. */
export const ornamentNeeds = (type: OrnamentType): { upper: boolean; lower: boolean } => ({
  upper: type !== 'mordent',
  lower: type !== 'trill' && type !== 'invertedMordent',
})
export type Technique = 'pizz' | 'arco'
export const OTTAVAS = ['8va', '8vb', '15ma', '15mb', 'end'] as const
export type Ottava = (typeof OTTAVAS)[number]
export interface TempoAt {
  /** ticks from the bar's start */
  at: number
  bpm: number
}
/** n notes of `unit` in the time of m, starting at the event that carries it */
export interface Tuplet {
  n: number
  m: number
  unit: DurationBase
}
export interface NoteEvent {
  /** MIDI 0-127; null is a rest */
  pitch: number | null
  /** more pitches struck with `pitch` on the same stem, lowest first */
  chord?: number[]
  /** names of its pitches written otherwise than the bar's key spells them, as "F#4" (format-ops.md, Event strings) */
  spelled?: string[]
  dur: Duration
  /** tied to the next event of its voice, each pitch to the same pitch: all, or the listed pitches */
  tie?: true | number[]
  /** linear amplitude 0-1; 1 when omitted */
  vel?: number
  /** the track's voice 2 to 8 (5 to 8: schema 4); voice 1 when omitted */
  voice?: Exclude<VoiceNo, 1>
  /** starts a tuplet group */
  tuplet?: Tuplet
  /** takes no bar time */
  grace?: GraceKind
  art?: Articulation[]
  dyn?: Dynamic
  hairpin?: Hairpin
  /** the sustain pedal at this event's start */
  pedal?: Pedal
  // schema 3
  slur?: SlurMarks
  hairpinText?: HairpinText
  trem?: Tremolo
  orn?: Ornament
  tech?: Technique
  ottava?: Ottava
  /** expression text written at this event */
  words?: string[]
  rehearsal?: string
  // schema 4
  /** a rolled chord, from the lowest pitch (up) or the highest (down) */
  arp?: Arpeggio
  /** the velocity of each `chord` pitch, in its order */
  chordVel?: number[]
  /** 2.2: the tab string chosen for each pitch, 0 where the rule chooses (tab.ts) */
  strings?: number[]
  /** sustain pedal marks inside the event */
  pedalAt?: PedalAt[]
  /** sung syllables, one per verse, in verse order */
  lyric?: Lyric[]
  /** the chord's pitches sound as one voice of the instrument, as an auto pad's chord does */
  blend?: true
  /** a dynamic level heard and not drawn (Played tempo and loudness) */
  soundLevel?: number
  /** 2.1: MusicXML elements of the note the model does not hold, as written (Kept MusicXML elements) */
  extra?: KeptNoteXml[]
}
/** A kept MusicXML element of a note; `pitch`: on that pitch of the chord, not the first. */
export interface KeptNoteXml {
  xml: string
  pitch?: number
}
/** A kept MusicXML element of a bar: in notes track `track`, `at` ticks from the bar's start. */
export interface KeptBarXml {
  track: string
  at: number
  xml: string
}
/** Where a syllable sits in its word; a whole word has none (docs/spec/music.md, Lyrics). */
export type Syllabic = 'begin' | 'middle' | 'end'
export const LYRIC_VERSES = 8
export interface Lyric {
  text: string
  /** the lyric version it belongs to: one of the song's `lyrics.versions` (lyric-versions.ts) */
  version: string
  /** 1 to 8 within its version; 1 when omitted */
  verse?: number
  syllabic?: Syllabic
  /** the syllable holds over the following notes (a melisma line) */
  extend?: true
}
export interface ChordSlot {
  /** 1-based whole beat of the bar */
  beat: number
  symbol: string
}
export interface PadPattern {
  role: 'pad'
  low: number
}
export interface ArpPattern {
  role: 'arp'
  low: number
  rootLow: number
  order: number[]
  rate: 4 | 8 | 16
  velocities: number[]
}
export interface BassHit {
  /** quarter-note beats from the start of each bar-long stretch of a chord */
  beat: number
  dur: number
  interval: number
}
export interface BassPattern {
  role: 'bass'
  low: number
  hits: BassHit[]
}
export interface DrumPattern {
  role: 'drums'
  /** one velocity per 16th of the bar; 0 is off */
  steps: number[]
  pitch?: number
}
export type AutoPattern = PadPattern | ArpPattern | BassPattern | DrumPattern
export type TrackRole = AutoPattern['role']
/** per auto track: an override; null silences the track there */
export type PatternOverrides = Record<string, AutoPattern | null>

export type TimeSig = [number, number]
export interface TempoRamp {
  bpm: number
  bars: number
  /** the tick of its bar where it starts (Played tempo and loudness); 0 when omitted */
  at?: number
}
export interface Bar {
  chords?: ChordSlot[]
  notes: Record<string, NoteEvent[]>
  patterns?: PatternOverrides
  /** changes at the bar's start, held to the next change in the section */
  key?: string
  timeSig?: TimeSig
  /**
   * ticks this bar lasts instead of its time signature's: a pickup, or the bar completing
   * one; longer (schema 4): an irregular measure as a source writes it
   */
  partial?: number
  tempo?: number
  ramp?: TempoRamp
  /** schema 3: tempo changes inside the bar */
  tempoAt?: TempoAt[]
  /** 2.2: per track, its volume and pan over time (score-model.md, Curves) */
  curves?: Record<string, TrackCurves>
  /** 2.2: per notes track, the clef from here to its next change (clefs.ts) */
  clefs?: Record<string, TrackClef>
  repeatStart?: true
  /** how many times the passage plays */
  repeatEnd?: number
  /** the passes of a repeat that play this bar */
  ending?: number[]
  /** navigation: D.S. jumps back to the segno, D.C. to the section's start (at this bar's end) */
  segno?: true
  jump?: 'dc' | 'ds'
  /** after a jump: stop after this bar */
  fine?: true
  /** after a jump: go on at the coda after this bar */
  toCoda?: true
  coda?: true
  /** 2.1: MusicXML elements of the bar the model does not hold, as written (Kept MusicXML elements) */
  extra?: KeptBarXml[]
}
export interface Section {
  id: string
  name: string
  bars: Bar[]
  patterns?: PatternOverrides
  /** schema 4: per track, its level and mute in this section only (Score model, Section mix) */
  mix?: Record<string, SectionMix>
  /** every track's sound from before, and the reverb's tail, stop at the section's start */
  cutTails?: true
  extensions?: Extensions
}
/** A track's mix in one section: `gainDb` is added to the track's own level. */
export interface SectionMix {
  gainDb?: number
  mute?: true
  /** the track's notes from before stop at the section's start */
  cutTails?: true
}
export interface TrackMix {
  gainDb: number
  pan: number
  reverbSend: number
  mute: boolean
  solo: boolean
}
export interface Track {
  id: string
  name: string
  kind: 'notes' | 'auto'
  role?: TrackRole
  pattern?: AutoPattern
  instrument: {
    preset: InstrumentPreset
    params: Record<string, number>
    /** the voice engine version of a kept `voice`; both or neither (docs/spec/music.md, Instrument sounds as data) */
    engine?: number
    /** the track's sound kept in the file (`VoiceData`, synth/voice-data.ts) */
    voice?: VoiceData
  }
  mix: TrackMix
  /** schema 4, notes tracks: the clef the staff shows; none = chosen (docs/spec/music.md, Tracks › Clef) */
  clef?: TrackClef
  /** 2.2, notes tracks: semitones it sounds from where it is written (format-ops.md, Tracks › Written key) */
  transpose?: number
  /** 2.2, notes tracks: the tablature under its staff (tab.ts) */
  tab?: TrackTab
  /** 2.1: the part this track is a staff of; neighbours sharing it are a grand staff (docs/format/gladmusic.md, Tracks) */
  part?: string
  extensions?: Extensions
}
/** The clefs a notes track can be given (docs/spec/music.md, Tracks › Clef). */
export const TRACK_CLEFS = ['treble', 'bass', 'alto', 'tenor'] as const
export type TrackClef = (typeof TRACK_CLEFS)[number]
export interface Reverb {
  decay: number
  preDelayMs: number
  damping: number
  wet: number
}
export interface Master {
  reverb: Reverb
  driveDb: number
  gainDb: number
  limiter: boolean
  /** schema 4: the gentle bus compressor's amount, 0 (off) to 2; 1 when omitted */
  compression?: number
}
/** The compressor's amount when a score does not store one (docs/spec/music.md, Schema 4). */
export const DEFAULT_COMPRESSION = 1
export interface Global {
  bpm: number
  key: string
  timeSig: [number, number]
  /** 2.2: drum fills at the section ends (drum-fill.ts) */
  fills?: true
}
/** One place where an import had to drop or approximate something (docs/spec/music.md, Interchange). */
export interface Deviation {
  /** `repaired`, `differs` and `corrected`: schema 3 (Classical and public-domain imports) */
  /** `kept`: in the file as written, not shown or played (Kept MusicXML elements) */
  kind: 'dropped' | 'approximated' | 'kept' | 'repaired' | 'differs' | 'corrected'
  /** the source part (import) or track (export), by name or id */
  part?: string
  /** 1-based measure number as the source writes it */
  measure?: number
  /** what, in plain English, e.g. "trill", "ppp as pp" */
  what: string
  /** why this deviation is acceptable, once a person has checked it */
  explained?: string
}
/** A free licence of a transcribed source: CC0 or public domain. */
export type FreeLicense = 'CC0' | 'public-domain'
/**
 * The record of a piece transcribed from a public-domain or CC0 score, beside its `source`
 * and licence in `meta` (docs/format/gladmusic.md, The song's metadata; interchange.md,
 * Classical and public-domain imports).
 */
export interface Transcription {
  /** the edition transcribed */
  edition?: string
  /** the importer's report */
  deviations: Deviation[]
  /** the other sources of a piece restored from several */
  others?: { url: string; edition?: string; license: FreeLicense }[]
  /** the URL of the repair record */
  record?: string
}
/** A song's `meta`: the common metadata, `title` required, and the transcription record. */
export type MusicMeta = Metadata & { title: string; transcription?: Transcription }
export interface MusicDoc {
  format: 'gladmusic'
  /** the file format's version (docs/spec/music/format-ops.md, File format) */
  schema: 2
  synth?: number // the synth version it was made for (absent: 1; docs/format/gladmusic.md)
  /** the common metadata and the transcription record (format-ops.md, Song metadata) */
  meta: MusicMeta
  global: Global
  /** 2.1: the lyric versions and the default one (lyric-versions.ts); absent, no words */
  lyrics?: LyricVersions
  seed: number
  sections: Section[]
  form: string[]
  tracks: Track[]
  master: Master
  /** 2.1: the reference recording's description; its bytes stay on the device */
  reference?: MusicReference
  extensions?: Extensions
}
/**
 * Any JSON object another tool keeps on the score, a track or a section: kept verbatim,
 * never read (docs/spec/music/format-ops.md, File format › Unknown fields and extensions).
 */
export type Extensions = Record<string, unknown>

// ── durations ─────────────────────────────────────────────────────────

export const DURATION_BASES: DurationBase[] = [1, 2, 4, 8, 16, 32, 64]
/** ticks per whole note: a 64th is 3, a 32nd 6, a triplet 32nd 4, a double-dotted 16th 21 */
export const TICKS_PER_WHOLE = 192
export const TICKS_PER_QUARTER = TICKS_PER_WHOLE / 4
/** drum rows have one step per 16th */
export const STEPS_PER_WHOLE = 16

export function durationTicks(dur: Duration): number {
  const plain = TICKS_PER_WHOLE / dur.base
  return dur.dots === 2 ? (plain * 7) / 4 : dur.dots ? (plain * 3) / 2 : plain
}

/** Durations that may be written: one dot on whole to 32nd, two dots on whole to 16th. */
export function validDuration(dur: Duration): boolean {
  return (
    DURATION_BASES.includes(dur.base) &&
    (!dur.dots || dur.base <= 32) &&
    (dur.dots !== 2 || dur.base <= 16)
  )
}

/** Durations rests are filled with (plain and single-dotted), longest first. */
const FILL_DURATIONS: Duration[] = DURATION_BASES.flatMap((base) =>
  base <= 32 ? [{ base, dots: 1 as const }, { base }] : [{ base }],
).sort((a, b) => durationTicks(b) - durationTicks(a))
/** Every writable duration, longest first. */
const ALL_DURATIONS: Duration[] = [
  ...FILL_DURATIONS,
  ...DURATION_BASES.filter((base) => base <= 16).map((base) => ({ base, dots: 2 as const })),
].sort((a, b) => durationTicks(b) - durationTicks(a))

/** The largest plain or dotted durations that fill `ticks`, in order (docs/spec/music.md). */
export function fillTicks(ticks: number): Duration[] {
  const out: Duration[] = []
  let left = ticks
  while (left > 0) {
    const next = FILL_DURATIONS.find((d) => durationTicks(d) <= left)
    if (!next) break
    out.push({ ...next })
    left -= durationTicks(next)
  }
  return out
}

/** One duration for exactly `ticks`, or undefined when none is writable. */
export function durationFor(ticks: number): Duration | undefined {
  const found = ALL_DURATIONS.find((d) => durationTicks(d) === ticks)
  return found && { ...found }
}

export function barTicks(timeSig: TimeSig): number {
  return (timeSig[0] * TICKS_PER_WHOLE) / timeSig[1]
}
/** 16th-note drum steps in one bar of a time signature. */
export function barSteps(timeSig: TimeSig): number {
  return (timeSig[0] * STEPS_PER_WHOLE) / timeSig[1]
}
/** Quarter-note beats in one bar. */
export function barBeats(timeSig: TimeSig): number {
  return (timeSig[0] * 4) / timeSig[1]
}
/** The bar's chord beats: the upper number of the time signature. */
export function chordBeats(timeSig: TimeSig): number {
  return timeSig[0]
}

export const rests = (ticks: number): NoteEvent[] =>
  fillTicks(ticks).map((dur) => ({ pitch: null, dur }))

// ── voices, tuplets and grace notes ───────────────────────────────────

export type VoiceNo = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
export const VOICE_NUMBERS: VoiceNo[] = [1, 2, 3, 4, 5, 6, 7, 8]
export const voiceOf = (event: NoteEvent): VoiceNo => event.voice ?? 1
/** The events of one voice, in order. */
export const voiceEvents = (events: NoteEvent[], voice: VoiceNo): NoteEvent[] =>
  events.filter((e) => voiceOf(e) === voice)
/** The voices a bar's events use: always 1, and any other an event names. */
export const voicesIn = (events: NoteEvent[]): VoiceNo[] =>
  VOICE_NUMBERS.filter((v) => v === 1 || events.some((e) => e.voice === v))
/**
 * Whether event `i` of a voice starts a two-note tremolo without its second note: the voice's
 * next note that takes time, in the same bar, which starts no pair itself.
 */
export function loosePair(own: NoteEvent[], i: number): boolean {
  if (!own[i]!.trem?.pair) return false
  const next = own.slice(i + 1).find((n) => !n.grace)
  return !next || next.pitch === null || !!next.trem?.pair
}
/** An event's pitches: `pitch` and its chord; none for a rest. */
export const eventPitches = (event: NoteEvent): number[] =>
  event.pitch === null ? [] : [event.pitch, ...(event.chord ?? [])]
/** The pitches of an event tied to the voice's next event. */
export function tiedPitches(event: NoteEvent): number[] {
  const { tie } = event
  if (!tie) return []
  return tie === true ? eventPitches(event) : eventPitches(event).filter((p) => tie.includes(p))
}
/** A tuplet group's written length: n × unit. */
export const tupletWritten = (t: Tuplet) => t.n * (TICKS_PER_WHOLE / t.unit)
/** A tuplet group's length in the bar: m × unit. */
export const tupletTicks = (t: Tuplet) => t.m * (TICKS_PER_WHOLE / t.unit)

/** An event of one voice placed in its bar: ticks from the bar's start, possibly fractional in a tuplet. */
export interface TimedEvent {
  event: NoteEvent
  /** index in the voice's events */
  index: number
  start: number
  /** sounding ticks; 0 for a grace note */
  ticks: number
  /** the index of the tuplet group's first event, when inside one */
  group?: number
}

/**
 * The events of one voice with their place in the bar (docs/spec/music.md, Schema 2):
 * a tuplet member lasts `written × m / n`, a grace note nothing. An unclosed group (only
 * in a score that failed to parse) ends at the voice's end.
 */
export function timeVoice(events: NoteEvent[]): TimedEvent[] {
  const out: TimedEvent[] = []
  let at = 0
  let group: { first: number; tuplet: Tuplet; left: number } | null = null
  events.forEach((event, index) => {
    if (event.grace) {
      out.push({ event, index, start: at, ticks: 0, ...(group ? { group: group.first } : {}) })
      return
    }
    if (event.tuplet && !group)
      group = { first: index, tuplet: event.tuplet, left: tupletWritten(event.tuplet) }
    const written = durationTicks(event.dur)
    const ticks = group ? (written * group.tuplet.m) / group.tuplet.n : written
    out.push({ event, index, start: at, ticks, ...(group ? { group: group.first } : {}) })
    at += ticks
    if (group) {
      group.left -= written
      if (group.left <= 0) group = null
    }
  })
  return out
}

/** Ticks a voice fills in its bar: tuplet groups count m × unit, grace notes nothing. */
export function voiceTicks(events: NoteEvent[]): number {
  const timed = timeVoice(events)
  const last = timed.at(-1)
  return last ? Math.round(last.start + last.ticks) : 0
}

/**
 * The tuplet group that holds the voice's event `index`: its first and last index
 * (last inclusive), or undefined.
 */
export function tupletGroupAt(
  events: NoteEvent[],
  index: number,
): { first: number; last: number; tuplet: Tuplet } | undefined {
  const timed = timeVoice(events)
  const first = timed[index]?.group
  if (first === undefined) return undefined
  let last = first
  for (let i = first; i < timed.length && timed[i]!.group === first; i++) last = i
  return { first, last, tuplet: events[first]!.tuplet! }
}

// ── instruments ───────────────────────────────────────────────────────

export interface ParamSpec {
  default: number
  min: number
  max: number
  step: number
  /** shown after the value */
  unit?: 's' | 'Hz' | 'cents' | ''
}

/** The original presets: the classic keys' models, and the core voices' data (core-voices.ts). */
const CORE_PRESETS = {
  epiano: CLASSIC_KEYS.epiano,
  pluck: { range: [28, 100], params: CORE_VOICES.pluck.params },
  pad: { range: [36, 96], params: CORE_VOICES.pad.params },
  bass: { range: [24, 60], params: CORE_VOICES.bass.params },
  kick: { range: [0, 127], params: CORE_VOICES.kick.params },
  snare: { range: [0, 127], params: CORE_VOICES.snare.params },
  hat: { range: [0, 127], params: CORE_VOICES.hat.params },
  organ: CLASSIC_KEYS.organ,
  bell: CLASSIC_KEYS.bell,
  squareLead: { range: [36, 96], params: CORE_VOICES.squareLead.params },
  stringPad: { range: [28, 96], params: CORE_VOICES.stringPad.params },
} satisfies Record<string, { range: [number, number]; params: Record<string, ParamSpec> }>

/** Single-line playing constraint, separate from the synthesizer's ability to sum pitches. */
const MONOPHONIC = {
  epiano: false,
  pluck: false,
  pad: false,
  bass: false,
  kick: false,
  snare: false,
  hat: false,
  organ: false,
  bell: false,
  squareLead: false,
  stringPad: false,
  harpsichord: false,
  celesta: false,
  musicBox: false,
  vibraphone: false,
  marimba: false,
  xylophone: false,
  glockenspiel: false,
  nylonGuitar: false,
  steelGuitar: false,
  cleanGuitar: false,
  distortionGuitar: false,
  fingerBass: false,
  slapBass: false,
  harp: false,
  banjo: false,
  mandolin: false,
  ukulele: false,
  oud: false,
  kora: false,
  charango: false,
  sitar: false,
  koto: false,
  guzheng: false,
  pipa: false,
  violin: true,
  cello: true,
  erhu: true,
  fiddle: true,
  flute: true,
  dizi: true,
  shakuhachi: true,
  quena: true,
  ney: true,
  clarinet: true,
  saxophone: true,
  harmonica: false,
  trumpet: true,
  brassSection: false,
  frenchHorn: true,
  trombone: true,
  tuba: true,
  accordion: false,
  bandoneon: false,
  bagpipe: true,
  sawLead: false,
  supersaw: false,
  sub808: false,
  fmBass: false,
  choir: false,
  clap: false,
  shaker: false,
  tambourine: false,
  toms: false,
  kickDrum: false,
  snareDrum: false,
  crash: false,
  ride: false,
  hiHat: false,
  cowbell: false,
  woodblock: false,
  triangle: false,
  congas: false,
  bongos: false,
  djembe: false,
  cajon: false,
  tabla: false,
  taiko: false,
  timpani: false,
  gong: false,
  steelpan: false,
  piano: false,
  viola: true,
  doubleBass: true,
  stringSection: false,
} satisfies Record<keyof typeof CORE_PRESETS | keyof typeof VOICES, boolean>

const registry = { ...CORE_PRESETS, ...VOICES }
export const PRESETS = Object.fromEntries(
  Object.entries(registry).map(([name, preset]) => [
    name,
    {
      range: preset.range,
      params: preset.params,
      monophonic: MONOPHONIC[name as keyof typeof registry],
    },
  ]),
) as Record<
  keyof typeof registry,
  { range: [number, number]; params: Record<string, ParamSpec>; monophonic: boolean }
>

export type InstrumentPreset = keyof typeof PRESETS
export const PRESET_NAMES = Object.keys(PRESETS) as InstrumentPreset[]

/** The families of the editor's preset menu, in menu order. */
export const PRESET_GROUP_NAMES = [
  'keys',
  'plucked',
  'bowed',
  'winds',
  'synth',
  'percussion',
] as const
export type PresetGroup = (typeof PRESET_GROUP_NAMES)[number]
const CORE_GROUPS: Record<keyof typeof CORE_PRESETS, PresetGroup> = {
  epiano: 'keys',
  organ: 'keys',
  bell: 'keys',
  pluck: 'synth',
  pad: 'synth',
  bass: 'synth',
  squareLead: 'synth',
  stringPad: 'synth',
  kick: 'percussion',
  snare: 'percussion',
  hat: 'percussion',
}
const familyVoice = (preset: InstrumentPreset): Voice | undefined =>
  (CLASSIC_KEYS as Record<string, Voice>)[preset] ?? (VOICES as Record<string, Voice>)[preset]
export const presetGroup = (preset: InstrumentPreset): PresetGroup =>
  preset in CORE_GROUPS
    ? CORE_GROUPS[preset as keyof typeof CORE_PRESETS]
    : familyVoice(preset)!.group
/** The music editor's agent wrote the original presets. */
const CORE_AUTHOR = 'Claude Opus 5.5 medium'
/** Who wrote the preset: a person, or the model and effort that did. */
export const presetAuthor = (preset: InstrumentPreset): string =>
  familyVoice(preset)?.author ?? CORE_AUTHOR
/** The recordings a data-driven preset was fitted to, if any. */
export const presetSource = (preset: InstrumentPreset): string | undefined =>
  familyVoice(preset)?.source
/** Every preset by family, in menu order; families without presets are left out. */
export const PRESET_GROUPS = PRESET_GROUP_NAMES.map((group) => ({
  group,
  presets: PRESET_NAMES.filter((preset) => presetGroup(preset) === group),
})).filter((g) => g.presets.length > 0)
export const DRUM_PRESETS: InstrumentPreset[] = [
  'kick',
  'snare',
  'hat',
  ...(Object.entries(VOICES) as [InstrumentPreset, Voice][])
    .filter(([, voice]) => voice.drum)
    .map(([name]) => name),
]

export function paramSpecs(preset: InstrumentPreset): Record<string, ParamSpec> {
  return (Object.hasOwn(PRESETS, preset) ? PRESETS[preset] : PRESETS.piano).params
}

export function defaultParams(preset: InstrumentPreset): Record<string, number> {
  return Object.fromEntries(Object.entries(paramSpecs(preset)).map(([k, s]) => [k, s.default]))
}

export const REVERB_RANGES = {
  decay: { min: 0.1, max: 10 },
  preDelayMs: { min: 0, max: 250 },
  damping: { min: 0, max: 1 },
  wet: { min: 0, max: 2 },
} as const
export const MIX_RANGES = {
  gainDb: { min: -60, max: 12 },
  pan: { min: -1, max: 1 },
  reverbSend: { min: 0, max: 1 },
} as const
/** A section's level for a track, added to the track's own (Score model, Section mix). */
export const SECTION_GAIN_RANGE = { min: -24, max: 12 } as const
export const MASTER_RANGES = {
  driveDb: { min: -24, max: 24 },
  gainDb: { min: -60, max: 12 },
  compression: { min: 0, max: 2 },
} as const
export const BPM_RANGE = { min: 20, max: 300 } as const

// ── defaults ──────────────────────────────────────────────────────────

export const defaultMix = (overrides: Partial<TrackMix> = {}): TrackMix => ({
  gainDb: 0,
  pan: 0,
  reverbSend: 0,
  mute: false,
  solo: false,
  ...overrides,
})

export const defaultMaster = (): Master => ({
  reverb: { decay: 2.66, preDelayMs: 20, damping: 0, wet: 0.9 },
  driveDb: 1.58,
  gainDb: 0,
  limiter: true,
})

/** A 16-step row (one 4/4 bar) with the given steps on. */
export function drumSteps(steps: number, on: Record<number, number>): number[] {
  return Array.from({ length: steps }, (_, i) => on[i] ?? 0)
}

/** The default auto tracks of a new score: pad, arpeggio, bass and a three-piece kit. */
export function defaultTracks(): Track[] {
  return [
    {
      id: 'melody',
      name: 'Melody',
      kind: 'notes',
      instrument: { preset: 'epiano', params: defaultParams('epiano') },
      mix: defaultMix({ gainDb: -9.9, reverbSend: 0.45 }),
    },
    {
      id: 'pad',
      name: 'Pad',
      kind: 'auto',
      role: 'pad',
      pattern: { role: 'pad', low: 57 },
      instrument: { preset: 'pad', params: defaultParams('pad') },
      mix: defaultMix({ gainDb: -20, pan: -0.35, reverbSend: 0.6 }),
    },
    {
      id: 'arp',
      name: 'Arpeggio',
      kind: 'auto',
      role: 'arp',
      pattern: {
        role: 'arp',
        low: 69,
        rootLow: 62,
        order: [0, 1, 2, 3, 2, 1, 2, 3],
        rate: 8,
        velocities: [1, 0.78],
      },
      instrument: { preset: 'pluck', params: defaultParams('pluck') },
      mix: defaultMix({ gainDb: -20.92, pan: 0.4, reverbSend: 0.4 }),
    },
    {
      id: 'bass',
      name: 'Bass',
      kind: 'auto',
      role: 'bass',
      pattern: {
        role: 'bass',
        low: 38,
        hits: [
          { beat: 0, dur: 1.5, interval: 0 },
          { beat: 1.5, dur: 0.5, interval: 0 },
          { beat: 2, dur: 1, interval: 0 },
          { beat: 3, dur: 1, interval: 7 },
        ],
      },
      instrument: { preset: 'bass', params: defaultParams('bass') },
      mix: defaultMix({ gainDb: -10.46 }),
    },
    {
      id: 'kick',
      name: 'Kick',
      kind: 'auto',
      role: 'drums',
      pattern: { role: 'drums', steps: drumSteps(16, { 0: 1, 8: 1 }) },
      instrument: { preset: 'kick', params: defaultParams('kick') },
      mix: defaultMix({ gainDb: -5.19 }),
    },
    {
      id: 'snare',
      name: 'Snare',
      kind: 'auto',
      role: 'drums',
      pattern: { role: 'drums', steps: drumSteps(16, { 4: 1, 12: 1 }) },
      instrument: { preset: 'snare', params: defaultParams('snare') },
      mix: defaultMix({ gainDb: -13.15, reverbSend: 0.25 }),
    },
    {
      id: 'hat',
      name: 'Hat',
      kind: 'auto',
      role: 'drums',
      pattern: {
        role: 'drums',
        steps: drumSteps(16, {
          0: 0.571,
          2: 1,
          4: 0.571,
          6: 1,
          8: 0.571,
          10: 1,
          12: 0.571,
          14: 1,
        }),
      },
      instrument: { preset: 'hat', params: defaultParams('hat') },
      mix: defaultMix({ gainDb: -9.12, pan: 0.25 }),
    },
  ]
}

/** A new score: C major, 4/4, 100 BPM, one section of four bars over I-vi-IV-V. */
export function newScore(title = 'Untitled'): MusicDoc {
  const chords = ['C', 'Am', 'F', 'G']
  return {
    format: 'gladmusic',
    schema: 2,
    meta: { title },
    global: { bpm: 100, key: 'C major', timeSig: [4, 4] },
    seed: 1,
    sections: [
      {
        id: 'a',
        name: 'A',
        bars: chords.map((symbol) => ({ chords: [{ beat: 1, symbol }], notes: {} })),
      },
    ],
    form: ['a'],
    tracks: defaultTracks(),
    master: defaultMaster(),
  }
}

export const clone = <T>(value: T): T => structuredClone(value)

/**
 * The events of a notes track in a bar: a missing track is a full-bar rest. `ticks` is
 * the bar's length (default: the global time signature's).
 */
export function barEvents(
  doc: MusicDoc,
  bar: Bar,
  trackId: string,
  ticks = barTicks(doc.global.timeSig),
): NoteEvent[] {
  return bar.notes[trackId] ?? rests(ticks)
}

/** What holds in a bar: the key and time signature in force at its start. */
export interface BarContext {
  key: string
  timeSig: TimeSig
  ticks: number
}

/** Every bar's context in a section: each section starts from `global` (docs/spec/music.md). */
export function sectionContexts(doc: MusicDoc, section: Section): BarContext[] {
  let key = doc.global.key
  let timeSig: TimeSig = doc.global.timeSig
  return section.bars.map((bar) => {
    if (bar.key) key = bar.key
    if (bar.timeSig) timeSig = bar.timeSig
    return { key, timeSig, ticks: bar.partial ?? barTicks(timeSig) }
  })
}

export function notesTracks(doc: MusicDoc): Track[] {
  return doc.tracks.filter((t) => t.kind === 'notes')
}
