// SPDX-License-Identifier: Apache-2.0
/**
 * The audio ops' schemas and notes (docs/spec/audio.md, AI): the catalogue `ops.ts` builds
 * on, split from it to keep each module small.
 */
import type { JsonSchema } from '@gladoffice/platform/op-catalog'
import { EQ_BANDS } from './effects'
import { LABEL_OPS } from './ops-labels'
import { LAZY_EFFECTS, type LazyEffectSpec } from './ops-effects'

const num = (description: string, minimum?: number, maximum?: number): JsonSchema => ({
  type: 'number',
  description,
  ...(minimum !== undefined ? { minimum } : {}),
  ...(maximum !== undefined ? { maximum } : {}),
})
const track: JsonSchema = {
  type: 'string',
  description: 'track id from audio_read (default: the selected track, else the first)',
}
const from = num('start, seconds (default: the range select set, else the whole track)', 0)
const to = num('end, seconds (default: the range select set, else the whole track)', 0)
const RANGE = { track, from, to }
const file: JsonSchema = {
  type: 'string',
  description: 'the sound file: a path for the CLI, "attachment:<index>" in the app',
}
const DUCKING: JsonSchema = {
  type: ['object', 'null'],
  description:
    'this track (a voice) triggers: while it sounds above about -40 dBFS, every other track without ducking of its own goes down; {amount: dB 0 to 48, attack: s 0 to 2, release: s 0 to 5}; null turns it off',
  properties: {
    amount: num('dB the other tracks go down, 0 to 48', 0, 48),
    attack: num('seconds to go down, 0 to 2', 0, 2),
    release: num('seconds to come back, 0 to 5', 0, 5),
  },
  required: ['amount', 'attack', 'release'],
}

export interface OpSpec {
  group: string
  /** alias field → the field it stands for (docs/spec/agent-editors.md, Op aliases) */
  fieldAliases?: Record<string, string>
  note: string
  fields: Record<string, JsonSchema>
  required?: string[]
  /** required in the catalogue, but parsed without them: the editor may hold them (its noise profile) */
  editorHolds?: string[]
  example?: string
}

const BASE_OPS = {
  select: {
    group: 'edit',
    note: 'Select a range of a track (from = to places the cursor); without from and to, the whole track. Later ops without track, from and to act on it; only select sets it (an op with its own from and to does not), and their records end "(the selection)" or "(the whole track)".',
    fields: RANGE,
    example: '{"op":"select","track":"t1","from":2,"to":5.5}',
  },
  cut: {
    group: 'edit',
    note: 'Remove the range to the clipboard; what follows moves up.',
    fields: RANGE,
  },
  copy: { group: 'edit', note: 'Copy the range to the clipboard.', fields: RANGE },
  paste: {
    group: 'edit',
    note: 'Insert the clipboard at `at` (seconds); without it, in place of the selection or at the cursor.',
    fields: { track, at: num('where, seconds', 0) },
  },
  delete: {
    group: 'edit',
    note: "Remove the range; what follows moves up. Find the part (a tone, the clicks between two others) in audio_read's sections.",
    fields: RANGE,
    example: '{"op":"delete","from":0,"to":1.25}',
  },
  trim: {
    group: 'edit',
    note: 'Keep only the range, moved to the start.',
    fields: RANGE,
  },
  split: {
    group: 'edit',
    note: 'Split the track into two clips at `at` (default: the cursor).',
    fields: { track, at: num('where, seconds', 0) },
  },
  crossfade: {
    group: 'edit',
    note: 'Blend the sound before `at` (default: the cursor; where two parts meet, after a join, a paste or a split) into the sound after it over `length` seconds (default 0.5): the end before it fades out while the start after it fades in on top of it, so the track gets `length` shorter.',
    fields: {
      track,
      at: num('where the two parts meet, seconds', 0),
      length: num('seconds', 0.01, 10),
    },
    example: '{"op":"crossfade","at":12.5,"length":0.5}',
  },
  join: {
    group: 'edit',
    note: 'Add a sound file after the end of the track.',
    fields: { track, file },
    required: ['file'],
  },
  insertSound: {
    group: 'edit',
    note: "Insert a built-in sound effect (`sound`, its id) as a clip at `at` seconds (default: the cursor) on the track (default: the selected one); what follows moves later, and the clip is selected. In a document without tracks it goes on a new track named `name` (default: the sound's name).",
    fields: {
      sound: { type: 'string', description: "the sound effect's id" },
      track,
      at: num('where, seconds', 0),
      name: { type: 'string', description: "the new track's name, when there is no track" },
    },
    required: ['sound'],
    example: '{"op":"insertSound","sound":"whoosh","at":3.5}',
  },
  tts: {
    group: 'edit',
    note: 'Speak `text` offline (Chinese and English) and insert it as a clip at `at` seconds (default: the cursor) on the track (default: the selected one); what follows moves later, and the clip is selected. `voice` is a voice id (default: the first of the text\'s language), `speed` 0.5 to 2 (default 1), `lang` zh or en (default: from the text). In a document without tracks it goes on a new track named `name` (default "Speech"). The summary gives the word times on the document\'s clock.',
    fields: {
      text: { type: 'string', description: 'what to say' },
      voice: { type: 'string', description: 'a voice id' },
      speed: num('times normal speed, 1 is normal', 0.5, 2),
      lang: { type: 'string', enum: ['zh', 'en'], description: "the text's language" },
      track,
      at: num('where, seconds', 0),
      name: { type: 'string', description: "the new track's name, when there is no track" },
    },
    required: ['text'],
    example: '{"op":"tts","text":"Welcome back.","at":2}',
  },
  silence: {
    group: 'edit',
    note: "Make the range silent; the length stays. audio_read's sections show where each part is; clicks: true marks a burst of clicks.",
    fields: RANGE,
  },
  gain: {
    group: 'level',
    note: "Raise or lower the range by `db`. To even out parts, take each part's from, to and rmsDb from audio_read's sections and gain each by the difference.",
    fields: { ...RANGE, db: num('dB', -24, 24) },
    required: ['db'],
    fieldAliases: { gainDb: 'db' },
  },
  normalize: {
    group: 'level',
    note: 'One gain so the loudest peak of the range reaches `peakDb` dBFS (default -1).',
    fields: { ...RANGE, peakDb: num('dBFS', -12, 0) },
    example: '{"op":"normalize","peakDb":-1}',
  },
  fadeIn: {
    group: 'level',
    note: 'Fade the range in from silence.',
    fields: RANGE,
    example: '{"op":"fadeIn","from":0,"to":2}',
  },
  fadeOut: { group: 'level', note: 'Fade the range out to silence.', fields: RANGE },
  loudnessMatch: {
    group: 'level',
    note: "One gain so the integrated loudness of the range reaches `lufs` (default -16, the usual podcast level; music -14). Without track, from and to, and with no range selected, it acts on the mix (what is saved): one gain on every track. For one part only, take its range from audio_read's sections.",
    fields: { ...RANGE, lufs: num('LUFS', -36, -6) },
  },
  noiseReduction: {
    group: 'repair',
    note: 'Lower the noise of the range by `reductionDb` (default 24), learned from a stretch of only noise on the same track (profileFrom to profileTo, seconds; required). It does not remove clicks: a section with clicks: true in audio_read is cut with delete (or made silent).',
    fields: {
      ...RANGE,
      reductionDb: num('dB', 6, 48),
      profileFrom: num(
        'start of the noise sample, seconds; required with profileTo (only the editor can use noise it captured instead)',
        0,
      ),
      profileTo: num('end of the noise sample, seconds, at least 0.1 s after profileFrom', 0),
    },
    required: ['profileFrom', 'profileTo'],
    editorHolds: ['profileFrom', 'profileTo'],
    example: '{"op":"noiseReduction","profileFrom":0,"profileTo":0.8}',
  },
  removeSilence: {
    group: 'repair',
    note: 'Cut every stretch of the range quieter than `thresholdDb` (default -50 dBFS) lasting at least `minLength` seconds (default 0.5); audio_read lists them as quiet.',
    fields: {
      ...RANGE,
      thresholdDb: num('dBFS', -80, -20),
      minLength: num('seconds', 0.1, 5),
    },
  },
  eq: {
    group: 'repair',
    note: `Five-band EQ in dB, each -12 to 12 (default 0): low ${EQ_BANDS[0]} Hz, lowMid ${EQ_BANDS[1]} Hz, mid ${EQ_BANDS[2]} Hz, highMid ${EQ_BANDS[3]} Hz, high ${EQ_BANDS[4]} Hz.`,
    fields: {
      ...RANGE,
      low: num('dB', -12, 12),
      lowMid: num('dB', -12, 12),
      mid: num('dB', -12, 12),
      highMid: num('dB', -12, 12),
      high: num('dB', -12, 12),
    },
  },
  tempo: {
    group: 'time',
    note: 'Change the speed of the range to `speed` percent (50 to 200) and keep the pitch.',
    fields: { ...RANGE, speed: num('percent', 50, 200) },
    required: ['speed'],
    example: '{"op":"tempo","from":0,"to":2,"speed":90}',
  },
  pitch: {
    group: 'time',
    note: 'Move the pitch of the range by whole `semitones` (-12 to 12) and keep the length.',
    fields: {
      ...RANGE,
      semitones: {
        type: 'integer',
        description: 'semitones, -12 to 12',
        minimum: -12,
        maximum: 12,
      },
    },
    required: ['semitones'],
  },
  reverse: { group: 'time', note: 'Play the range backwards.', fields: RANGE },
  addTrack: {
    group: 'tracks',
    note: 'Add a track, empty or holding a sound file placed at `at` seconds (default 0); it becomes the selected track, with no range selected (later ops without from and to act on all of it).',
    fields: {
      name: { type: 'string', description: 'default "Track <n>"' },
      file,
      at: num('seconds', 0),
    },
    example: '{"op":"addTrack","name":"Music","file":"music.wav"}',
  },
  removeTrack: { group: 'tracks', note: 'Remove a track.', fields: { track } },
  setTrack: {
    group: 'tracks',
    note: 'Change a track: name, volume (linear, 0 to 2, 1 as recorded), mute, solo, ducking.',
    fields: {
      track,
      name: { type: 'string' },
      volume: num('linear gain as a multiple, 0 to 2, 1 as recorded', 0, 2),
      mute: { type: 'boolean' },
      solo: { type: 'boolean' },
      ducking: DUCKING,
    },
    example: '{"op":"setTrack","track":"t1","ducking":{"amount":12,"attack":0.05,"release":0.3}}',
  },
} satisfies Record<string, OpSpec>

/** the lazily loaded effects (./ops-effects), each on a range like the others */
const withRange = <T extends Record<string, LazyEffectSpec>>(specs: T) =>
  Object.fromEntries(
    Object.entries(specs).map(([name, spec]) => [
      name,
      { ...spec, fields: { ...RANGE, ...spec.fields } },
    ]),
  ) as Record<string, OpSpec> as { [K in keyof T]: OpSpec }

export const OPS = {
  ...BASE_OPS,
  ...withRange(LAZY_EFFECTS),
  ...(LABEL_OPS satisfies Record<string, OpSpec>),
}

export type AudioOpName = keyof typeof OPS
export const AUDIO_OP_NAMES = Object.keys(OPS) as AudioOpName[]

export const GROUPS: { name: string; summary: string }[] = [
  {
    name: 'edit',
    summary:
      'selection, clipboard, delete, trim, split, crossfade, join, built-in sound effects, speech, silence',
  },
  {
    name: 'level',
    summary: 'gain, normalize, fades, loudness, compressor, limiter, volume envelope',
  },
  {
    name: 'repair',
    summary: 'noise reduction, removing silence, EQ, high-pass, low-pass, de-click',
  },
  { name: 'time', summary: 'tempo, pitch, reverse, speed' },
  { name: 'space', summary: 'reverb, echo' },
  { name: 'channels', summary: 'stereo to mono, swapping left and right, balance' },
  { name: 'labels', summary: 'labels naming points and ranges of the sound' },
  { name: 'tracks', summary: 'adding, removing and changing tracks: volume, mute, solo, ducking' },
]

/** the op's schema; `parsing` leaves out what the editor may hold instead (`editorHolds`) */
export function schemaOf(name: AudioOpName, parsing = false): JsonSchema {
  const spec: OpSpec = OPS[name]
  const held = parsing ? (spec.editorHolds ?? []) : []
  return {
    type: 'object',
    description: spec.note,
    properties: { op: { const: name }, ...spec.fields },
    required: ['op', ...(spec.required ?? []).filter((key) => !held.includes(key))],
    additionalProperties: false,
  }
}
