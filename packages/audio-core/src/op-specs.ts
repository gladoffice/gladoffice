// SPDX-License-Identifier: Apache-2.0
/**
 * The audio ops' schemas (docs/spec/audio.md, AI): what `ops.ts` validates with and the
 * catalogue (`ops-catalog.ts`) builds on; their notes, examples and groups are `op-notes.ts`,
 * which only the catalogue loads.
 */
import type { JsonSchema } from '@gladoffice/platform/op-catalog'
import { CURVE_OPS } from './ops-curves'
import { LABEL_OPS } from './ops-labels'
import { LAZY_EFFECTS, type LazyEffectSpec } from './ops-effects'
import { COLOURS, LIMITS } from './project-fields'
import { DOCUMENT, SOUND_OPS } from './ops-sound'

export const META_OP = 'setDocumentInfo'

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
const NAME = { type: 'string', maxLength: LIMITS.trackName }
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
  fields: Record<string, JsonSchema>
  required?: string[]
  /** required in the catalogue, but parsed without them: the editor may hold them (its noise profile) */
  editorHolds?: string[]
}

const BASE_OPS = {
  select: { group: 'edit', fields: RANGE },
  cut: { group: 'edit', fields: RANGE },
  copy: { group: 'edit', fields: RANGE },
  paste: {
    group: 'edit',
    fields: { track, at: num('where, seconds', 0) },
  },
  delete: { group: 'edit', fields: RANGE },
  trim: { group: 'edit', fields: RANGE },
  split: {
    group: 'edit',
    fields: { track, at: num('where, seconds', 0) },
  },
  crossfade: {
    group: 'edit',
    fields: {
      track,
      at: num('where the two parts meet, seconds', 0),
      length: num('seconds', 0.01, 10),
    },
  },
  join: {
    group: 'edit',
    fields: { track, file },
    required: ['file'],
  },
  replaceSound: {
    group: 'edit',
    fields: {
      track,
      at: num('a time inside a clip that plays the sound, seconds', 0),
      file,
      document: DOCUMENT,
    },
  },
  tts: {
    group: 'edit',
    fields: {
      text: { type: 'string', description: 'what to say' },
      voice: { type: 'string', description: 'a voice id' },
      speed: num('times normal speed, 1 is normal', 0.5, 2),
      lang: { type: 'string', enum: ['zh', 'en'], description: "the text's language" },
      track,
      at: num('where, seconds', 0),
      name: { ...NAME, description: "the new track's name, when there is no track" },
    },
    required: ['text'],
  },
  silence: { group: 'edit', fields: RANGE },
  setLength: {
    group: 'edit',
    fields: { seconds: num('the length, seconds', 0.01) },
    required: ['seconds'],
  },
  gain: {
    group: 'level',
    fields: { ...RANGE, db: num('dB', -24, 24) },
    required: ['db'],
    fieldAliases: { gainDb: 'db' },
  },
  normalize: {
    group: 'level',
    fields: { ...RANGE, peakDb: num('dBFS', -12, 0) },
  },
  fadeIn: { group: 'level', fields: RANGE },
  fadeOut: { group: 'level', fields: RANGE },
  loudnessMatch: {
    group: 'level',
    fields: {
      ...RANGE,
      lufs: num('LUFS', -36, -6),
      truePeakCeilingDb: num(
        'dBTP, -9 to 0: a limiter keeps the true peak (4x oversampled) at or under it and the gain is corrected for what it took, so the result meets both (within 0.3 LU)',
        -9,
        0,
      ),
    },
  },
  gate: {
    group: 'level',
    fields: {
      track: {
        type: 'string',
        description: 'track id from audio_read (default: every track)',
      },
      from: num('start of the silence, seconds', 0),
      to: num('end of the silence, seconds', 0),
      fadeMs: num('ms the level falls before from, 0 to 1000 (default 30)', 0, 1000),
      riseMs: num('ms the level comes back after to, 0 to 1000 (default 0)', 0, 1000),
    },
    required: ['from', 'to'],
  },
  noiseReduction: {
    group: 'repair',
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
  },
  removeSilence: {
    group: 'repair',
    fields: {
      ...RANGE,
      thresholdDb: num('dBFS', -80, -20),
      minLength: num('seconds', 0.1, 5),
    },
  },
  eq: {
    group: 'repair',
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
    fields: { ...RANGE, speed: num('percent', 50, 200) },
    required: ['speed'],
  },
  pitch: {
    group: 'time',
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
  reverse: { group: 'time', fields: RANGE },
  addTrack: {
    group: 'tracks',
    fields: {
      name: { ...NAME, description: 'default "Track <n>"' },
      file,
      at: num('seconds', 0),
    },
  },
  removeTrack: { group: 'tracks', fields: { track } },
  setTrack: {
    group: 'tracks',
    fields: {
      track,
      name: NAME,
      volume: num('linear gain as a multiple, 0 to 2, 1 as recorded', 0, 2),
      pan: num('ratio, -1 (left) to 1 (right), 0 centred', -1, 1),
      mute: { type: 'boolean' },
      solo: { type: 'boolean' },
      ducking: DUCKING,
      colour: {
        type: 'string',
        enum: [...COLOURS],
        description: "the track's colour in the editor",
      },
    },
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
  ...(CURVE_OPS satisfies Record<string, OpSpec>),
  ...withRange(LAZY_EFFECTS),
  ...(LABEL_OPS satisfies Record<string, OpSpec>),
  ...(SOUND_OPS satisfies Record<string, OpSpec>),
  // its fields are `INFO_FIELDS` (./ops-meta), loaded with the batch or the catalogue
  [META_OP]: { group: 'info', fields: {} },
}

export type AudioOpName = keyof typeof OPS
export const AUDIO_OP_NAMES = Object.keys(OPS) as AudioOpName[]

/**
 * the op's schema, without its note (`op-notes.ts`); `parsing` leaves out what the editor may
 * hold instead (`editorHolds`); `fields` are those of an op whose fields load on use
 */
export function schemaOf(
  name: AudioOpName,
  parsing = false,
  fields: OpSpec['fields'] = OPS[name].fields,
): JsonSchema {
  const spec: OpSpec = OPS[name]
  const held = parsing ? (spec.editorHolds ?? []) : []
  return {
    type: 'object',
    properties: { op: { const: name }, ...fields },
    required: ['op', ...(spec.required ?? []).filter((key) => !held.includes(key))],
    additionalProperties: false,
  }
}
