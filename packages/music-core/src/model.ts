// SPDX-License-Identifier: Apache-2.0
/**
 * The score model of `.gladmusic` (docs/spec/music.md, Score model): types, durations
 * in ticks (16th notes), instrument presets with their parameters, and defaults.
 */

import { VOICES } from './synth/instruments/index'
import type { Voice } from './synth/instruments/voice'

export const SCHEMA_VERSION = 1
export const MUSIC_MIME = 'application/vnd.gladoffice.music+json'
export const MUSIC_EXTENSION = 'gladmusic'

export type DurationBase = 1 | 2 | 4 | 8 | 16
export interface Duration {
  base: DurationBase
  dots?: 1
}
export interface NoteEvent {
  /** MIDI 0-127; null is a rest */
  pitch: number | null
  dur: Duration
  /** tied to the track's next event */
  tie?: true
  /** linear amplitude 0-1; 1 when omitted */
  vel?: number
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

export interface Bar {
  chords?: ChordSlot[]
  notes: Record<string, NoteEvent[]>
  patterns?: PatternOverrides
}
export interface Section {
  id: string
  name: string
  bars: Bar[]
  patterns?: PatternOverrides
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
  instrument: { preset: InstrumentPreset; params: Record<string, number> }
  mix: TrackMix
}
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
}
export interface Global {
  bpm: number
  key: string
  timeSig: [number, number]
}
export interface MusicDoc {
  format: 'gladmusic'
  schema: 1
  meta: { title: string; composer?: string }
  global: Global
  seed: number
  sections: Section[]
  form: string[]
  tracks: Track[]
  master: Master
}

// ── durations ─────────────────────────────────────────────────────────

export const DURATION_BASES: DurationBase[] = [1, 2, 4, 8, 16]
/** a 16th note: every duration of phase 1 is a whole number of ticks */
export const TICKS_PER_WHOLE = 16

export function durationTicks(dur: Duration): number {
  const plain = TICKS_PER_WHOLE / dur.base
  return dur.dots ? (plain * 3) / 2 : plain
}

/** Durations that may be written: every base, a dot on whole to eighth. */
export function validDuration(dur: Duration): boolean {
  return DURATION_BASES.includes(dur.base) && (!dur.dots || dur.base <= 8)
}

/** Every writable duration, longest first. */
const ALL_DURATIONS: Duration[] = DURATION_BASES.flatMap((base) =>
  base <= 8 ? [{ base, dots: 1 as const }, { base }] : [{ base }],
).sort((a, b) => durationTicks(b) - durationTicks(a))

/** The largest writable durations that fill `ticks`, in order (docs/spec/music.md). */
export function fillTicks(ticks: number): Duration[] {
  const out: Duration[] = []
  let left = ticks
  while (left > 0) {
    const next = ALL_DURATIONS.find((d) => durationTicks(d) <= left)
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

/** Ticks in one bar of a time signature. */
export function barTicks(timeSig: [number, number]): number {
  return (timeSig[0] * TICKS_PER_WHOLE) / timeSig[1]
}
/** Quarter-note beats in one bar. */
export function barBeats(timeSig: [number, number]): number {
  return (timeSig[0] * 4) / timeSig[1]
}
/** The bar's chord beats: the upper number of the time signature. */
export function chordBeats(timeSig: [number, number]): number {
  return timeSig[0]
}

export const rests = (ticks: number): NoteEvent[] =>
  fillTicks(ticks).map((dur) => ({ pitch: null, dur }))

// ── instruments ───────────────────────────────────────────────────────

export interface ParamSpec {
  default: number
  min: number
  max: number
  step: number
  /** shown after the value */
  unit?: 's' | 'Hz' | 'cents' | ''
}

const CORE_PRESETS = {
  epiano: {
    range: [21, 108],
    params: {
      index: { default: 1.6, min: 0, max: 8, step: 0.05 },
      indexDecay: { default: 4, min: 0, max: 40, step: 0.1 },
      decay: { default: 1.4, min: 0, max: 20, step: 0.05 },
      release: { default: 0.35, min: 0.01, max: 5, step: 0.01, unit: 's' },
      tine: { default: 0.06, min: 0, max: 1, step: 0.01 },
    },
  },
  pluck: {
    range: [28, 100],
    params: {
      harmonics: { default: 8, min: 1, max: 32, step: 1 },
      baseDecay: { default: 3, min: 0, max: 40, step: 0.1 },
      decaySlope: { default: 2.5, min: 0, max: 20, step: 0.1 },
      release: { default: 0.25, min: 0.01, max: 5, step: 0.01, unit: 's' },
    },
  },
  pad: {
    range: [36, 96],
    params: {
      detune: { default: 7, min: 0, max: 50, step: 0.5, unit: 'cents' },
      harmonics: { default: 5, min: 1, max: 16, step: 1 },
      rolloff: { default: 1.6, min: 0.5, max: 4, step: 0.05 },
      attack: { default: 0.5, min: 0.001, max: 5, step: 0.01, unit: 's' },
      release: { default: 1, min: 0.01, max: 8, step: 0.01, unit: 's' },
    },
  },
  bass: {
    range: [24, 60],
    params: {
      second: { default: 0.25, min: 0, max: 1, step: 0.01 },
      decay: { default: 1.2, min: 0, max: 20, step: 0.05 },
      release: { default: 0.08, min: 0.01, max: 2, step: 0.01, unit: 's' },
    },
  },
  kick: {
    range: [0, 127],
    params: {
      pitch: { default: 48, min: 20, max: 200, step: 1, unit: 'Hz' },
      sweep: { default: 110, min: 0, max: 600, step: 1, unit: 'Hz' },
      sweepDecay: { default: 32, min: 1, max: 200, step: 1 },
      decay: { default: 8, min: 1, max: 60, step: 0.5 },
    },
  },
  snare: {
    range: [0, 127],
    params: {
      tone: { default: 185, min: 60, max: 800, step: 1, unit: 'Hz' },
      noise: { default: 0.6, min: 0, max: 1, step: 0.01 },
      body: { default: 0.5, min: 0, max: 1, step: 0.01 },
      noiseDecay: { default: 20, min: 2, max: 120, step: 0.5 },
      toneDecay: { default: 25, min: 2, max: 120, step: 0.5 },
    },
  },
  hat: {
    range: [0, 127],
    params: {
      decay: { default: 70, min: 5, max: 300, step: 1 },
      level: { default: 0.25, min: 0, max: 1, step: 0.01 },
    },
  },
  organ: {
    range: [24, 96],
    params: {
      d16: { default: 8, min: 0, max: 8, step: 1 },
      d513: { default: 8, min: 0, max: 8, step: 1 },
      d8: { default: 8, min: 0, max: 8, step: 1 },
      d4: { default: 0, min: 0, max: 8, step: 1 },
      d223: { default: 0, min: 0, max: 8, step: 1 },
      d2: { default: 0, min: 0, max: 8, step: 1 },
      d135: { default: 0, min: 0, max: 8, step: 1 },
      d113: { default: 0, min: 0, max: 8, step: 1 },
      d1: { default: 0, min: 0, max: 8, step: 1 },
      attack: { default: 0.01, min: 0.001, max: 2, step: 0.001, unit: 's' },
      release: { default: 0.08, min: 0.01, max: 3, step: 0.01, unit: 's' },
    },
  },
  bell: {
    range: [48, 108],
    params: {
      ratio: { default: 3.5, min: 0.5, max: 12, step: 0.01 },
      index: { default: 4, min: 0, max: 16, step: 0.1 },
      indexDecay: { default: 2, min: 0, max: 40, step: 0.1 },
      decay: { default: 1.5, min: 0, max: 20, step: 0.05 },
      release: { default: 1, min: 0.01, max: 8, step: 0.01, unit: 's' },
    },
  },
  squareLead: {
    range: [36, 96],
    params: {
      width: { default: 0.5, min: 0.05, max: 0.95, step: 0.01 },
      cutoff: { default: 4000, min: 100, max: 18000, step: 10, unit: 'Hz' },
      attack: { default: 0.01, min: 0.001, max: 2, step: 0.001, unit: 's' },
      release: { default: 0.1, min: 0.01, max: 3, step: 0.01, unit: 's' },
      vibratoDepth: { default: 8, min: 0, max: 100, step: 1, unit: 'cents' },
      vibratoRate: { default: 5, min: 0.1, max: 12, step: 0.1, unit: 'Hz' },
    },
  },
  stringPad: {
    range: [28, 96],
    params: {
      voices: { default: 3, min: 1, max: 7, step: 1 },
      detune: { default: 12, min: 0, max: 50, step: 0.5, unit: 'cents' },
      cutoff: { default: 3000, min: 100, max: 18000, step: 10, unit: 'Hz' },
      attack: { default: 0.6, min: 0.001, max: 5, step: 0.01, unit: 's' },
      release: { default: 1.2, min: 0.01, max: 8, step: 0.01, unit: 's' },
    },
  },
} satisfies Record<string, { range: [number, number]; params: Record<string, ParamSpec> }>

export const PRESETS: Record<
  keyof typeof CORE_PRESETS | keyof typeof VOICES,
  { range: [number, number]; params: Record<string, ParamSpec> }
> = { ...CORE_PRESETS, ...VOICES }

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
  (VOICES as Record<string, Voice>)[preset]
export const presetGroup = (preset: InstrumentPreset): PresetGroup =>
  preset in CORE_GROUPS
    ? CORE_GROUPS[preset as keyof typeof CORE_PRESETS]
    : familyVoice(preset)!.group
/** The music editor's agent wrote the original presets. */
const CORE_AUTHOR = 'Claude Opus 5.5'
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
  return PRESETS[preset].params as Record<string, ParamSpec>
}

export function defaultParams(preset: InstrumentPreset): Record<string, number> {
  return Object.fromEntries(Object.entries(paramSpecs(preset)).map(([k, s]) => [k, s.default]))
}

/** The preset's parameters with defaults for any the track leaves out. */
export function effectiveParams(track: Pick<Track, 'instrument'>): Record<string, number> {
  return { ...defaultParams(track.instrument.preset), ...track.instrument.params }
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
export const MASTER_RANGES = {
  driveDb: { min: -24, max: 24 },
  gainDb: { min: -60, max: 12 },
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
export function drumSteps(ticks: number, on: Record<number, number>): number[] {
  return Array.from({ length: ticks }, (_, i) => on[i] ?? 0)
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
    schema: 1,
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

/** The events of a notes track in a bar: a missing track is a full-bar rest. */
export function barEvents(doc: MusicDoc, bar: Bar, trackId: string): NoteEvent[] {
  return bar.notes[trackId] ?? rests(barTicks(doc.global.timeSig))
}

export function notesTracks(doc: MusicDoc): Track[] {
  return doc.tracks.filter((t) => t.kind === 'notes')
}
