// SPDX-License-Identifier: Apache-2.0
/**
 * The audio operation catalogue (docs/spec/audio.md, AI): one source of truth for the
 * editor's commands, its in-app agent and the CLI and MCP tools. Ranges are in seconds on
 * one track; each op checks its input against its JSON schema and the document and names
 * what was wrong. A batch runs on a copy of the track list and commits as one undo step,
 * or not at all. Noise reduction, tempo and pitch load their code when a batch needs it, as
 * does the synthesizer for a built-in sound effect (`insertSound`). Speech (`tts`) is made
 * before the batch runs by the host's `speak` (docs/spec/tts.md, 9).
 */
import {
  didYouMean,
  type JsonSchema,
  normalizeOps,
  opAliasIndex,
  type OpCatalogBody,
  OpError,
  type OpFailure,
  rejectedOp,
  signatureOf,
  unknownFieldMessage,
} from '@gladoffice/platform/op-catalog'
import {
  crossfade,
  eq,
  EQ_BANDS,
  fadeIn,
  fadeOut,
  gain,
  loudness,
  matchLoudness,
  normalize,
  removeSilence,
  reverse,
} from './effects'
// types only: the list of sounds loads with the synthesizer (docs/spec/audio.md, AI)
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import { mix } from './mix'
import { AudioDoc, type Channels, type Clipboard, type Ducking } from './model'
import { remap, resample } from './resample'

// ── schemas ───────────────────────────────────────────────────────────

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

interface OpSpec {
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

const OPS = {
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
      speed: num('1 is normal', 0.5, 2),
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

export type AudioOpName = keyof typeof OPS
export const AUDIO_OP_NAMES = Object.keys(OPS) as AudioOpName[]

const GROUPS: { name: string; summary: string }[] = [
  {
    name: 'edit',
    summary:
      'selection, clipboard, delete, trim, split, crossfade, join, built-in sound effects, speech, silence',
  },
  { name: 'level', summary: 'gain, normalize, fades, loudness' },
  { name: 'repair', summary: 'noise reduction, removing silence, EQ' },
  { name: 'time', summary: 'tempo, pitch, reverse' },
  { name: 'tracks', summary: 'adding, removing and changing tracks: volume, mute, solo, ducking' },
]

/** the op's schema; `parsing` leaves out what the editor may hold instead (`editorHolds`) */
function schemaOf(name: AudioOpName, parsing = false): JsonSchema {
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

let cached: { ids: readonly string[]; voices: readonly string[]; body: OpCatalogBody } | undefined

/**
 * The catalogue: one entry per op with its JSON schema (the agent's tools, the guide).
 * `sfxIds`, the built-in sounds' ids, become insertSound's enum and `voiceIds` tts's: the
 * agent surface and the CLI pass them; this module imports no list, so the editor's first
 * open carries none.
 */
export function audioOpCatalogBody(
  sfxIds: readonly string[] = [],
  voiceIds: readonly string[] = [],
): OpCatalogBody {
  if (cached?.ids === sfxIds && cached.voices === voiceIds) return cached.body
  const withEnum = (schema: JsonSchema, field: string, ids: readonly string[]): JsonSchema => {
    const prop = schema.properties?.[field]
    return prop && ids.length
      ? { ...schema, properties: { ...schema.properties, [field]: { ...prop, enum: [...ids] } } }
      : schema
  }
  const withIds = (schema: JsonSchema) =>
    withEnum(withEnum(schema, 'sound', sfxIds), 'voice', voiceIds)
  const body: OpCatalogBody = {
    domain: 'audio',
    groups: GROUPS.map((g) => ({
      ...g,
      ops: AUDIO_OP_NAMES.filter((op) => OPS[op].group === g.name),
    })),
    ops: GROUPS.flatMap((g) =>
      AUDIO_OP_NAMES.filter((op) => OPS[op].group === g.name).map((op) => {
        const spec: OpSpec = OPS[op]
        const schema = withIds(schemaOf(op))
        return {
          op,
          group: g.name,
          signature: signatureOf(schema),
          note: spec.note,
          schema,
          ...(spec.example ? { examples: [spec.example] } : {}),
          ...(spec.fieldAliases ? { fieldAliases: spec.fieldAliases } : {}),
        }
      }),
    ),
  }
  cached = { ids: sfxIds, voices: voiceIds, body }
  return body
}

let aliasEntries: { op: string; fieldAliases?: Record<string, string> }[] | undefined

/** A batch with each op in its canonical form (docs/spec/agent-editors.md, Op aliases). */
function canonicalAudioOps(ops: readonly unknown[]): readonly unknown[] {
  aliasEntries ??= AUDIO_OP_NAMES.map((op) => ({
    op,
    fieldAliases: (OPS[op] as OpSpec).fieldAliases,
  }))
  return normalizeOps(opAliasIndex(aliasEntries), ops)
}

const usageOf = (name: AudioOpName) => `Usage: ${name} ${signatureOf(schemaOf(name))}`

// ── validation ────────────────────────────────────────────────────────

const typeName = (value: unknown) =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

function checkValue(path: string, schema: JsonSchema, value: unknown): string | undefined {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type]
  if (value === null) return types.includes('null') ? undefined : `${path}: must not be null`
  const type = types.find((t) => t !== 'null')
  const got = `got ${JSON.stringify(value)}`
  if (type === 'number' || type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value))
      return `${path}: must be a number (${got})`
    if (type === 'integer' && !Number.isInteger(value))
      return `${path}: must be a whole number (${got})`
    const min = schema.minimum as number | undefined
    const max = schema.maximum as number | undefined
    if ((min !== undefined && value < min) || (max !== undefined && value > max))
      return `${path}: must be ${max === undefined ? `${min} or more` : `from ${min} to ${max}`} (${got})`
    return undefined
  }
  if (type === 'string') {
    if (typeof value !== 'string' || !value.trim())
      return `${path}: must be a non-empty string (${got})`
    const allowed = schema.enum as string[] | undefined
    if (allowed && !allowed.includes(value)) {
      const guess = didYouMean(value, allowed)
      return `${path}: no "${value}"${guess ? ` (did you mean "${guess}"?)` : ''}; one of ${allowed.join(', ')}`
    }
    return undefined
  }
  if (type === 'boolean')
    return typeof value === 'boolean' ? undefined : `${path}: must be true or false (${got})`
  if (type === 'object') {
    if (typeName(value) !== 'object') return `${path}: must be an object (${got})`
    return checkObject(path, schema, value as Record<string, unknown>)
  }
  return undefined
}

function checkObject(
  path: string,
  schema: JsonSchema,
  value: Record<string, unknown>,
): string | undefined {
  const properties = schema.properties ?? {}
  const names = Object.keys(properties)
  for (const key of Object.keys(value))
    if (!(key in properties))
      return unknownFieldMessage(
        key,
        names.filter((n) => n !== 'op'),
        path,
      )
  for (const key of schema.required ?? [])
    if (value[key] === undefined) return `${path ? `${path}.` : ''}${key}: required`
  for (const [key, field] of Object.entries(properties)) {
    if (key === 'op' || value[key] === undefined) continue
    const fault = checkValue(path ? `${path}.${key}` : key, field, value[key])
    if (fault) return fault
  }
  return undefined
}

export type AudioOp = { op: AudioOpName } & Record<string, unknown>

/** The op checked against its schema; an `OpError` naming the field otherwise. */
export function parseAudioOp(raw: unknown): AudioOp {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OPS)) {
    const guess = typeof name === 'string' ? didYouMean(name, AUDIO_OP_NAMES) : undefined
    throw new OpError(
      `unknown op "${String(name)}". Supported ops: [${AUDIO_OP_NAMES.join(', ')}]`,
      'unknown_op',
      { supported: [...AUDIO_OP_NAMES], ...(guess ? { did_you_mean: guess } : {}) },
    )
  }
  if (typeName(raw) !== 'object')
    throw new OpError('an op must be an object', 'op_rejected', {
      usage: usageOf(name as AudioOpName),
    })
  const fault = checkObject('', schemaOf(name as AudioOpName, true), raw as Record<string, unknown>)
  if (fault) throw rejectedOp(fault, { usage: usageOf(name as AudioOpName) })
  return raw as AudioOp
}

// ── applying ──────────────────────────────────────────────────────────

/** frames; start === end is the cursor */
export interface AudioSelection {
  track: string
  start: number
  end: number
}

export interface AudioOpEnv {
  /** the editor's selection: ops without a track or range act on it */
  selection?: AudioSelection
  clipboard?: Clipboard
  /** noise captured in the editor, for noiseReduction without profileFrom and profileTo */
  noiseProfile?: Channels
  /** a sound file `join` or `addTrack` names, decoded at the document's rate and channel count */
  load?(file: string): Promise<Channels>
  /** hears the share done, 0–1, of the effects that count their frames (noise reduction, tempo, pitch) */
  progress?(share: number): void
  /** makes the speech a `tts` op asks for (docs/spec/tts.md, 9); its error refuses the op */
  speak?(request: SpeechRequest): Promise<Spoken>
}

/** what a `tts` op asks the host to say */
export interface SpeechRequest {
  text: string
  voice?: string
  speed?: number
  lang?: 'zh' | 'en'
}

/** speech made for a `tts` op: mono samples at their own rate, word times in seconds */
export interface Spoken {
  audio: Float32Array
  sampleRate: number
  words: readonly { t0: number; t1: number; text: string }[]
}

/** the request of a `tts` op */
export const speechRequest = (op: Record<string, unknown>): SpeechRequest => ({
  text: op.text as string,
  ...(op.voice !== undefined ? { voice: op.voice as string } : {}),
  ...(op.speed !== undefined ? { speed: op.speed as number } : {}),
  ...(op.lang !== undefined ? { lang: op.lang as 'zh' | 'en' } : {}),
})

/** The code and files a batch needs, loaded before it runs. */
export interface AudioOpModules {
  reduceNoise?: typeof import('./noise').reduceNoise
  tempo?: typeof import('./stretch').tempo
  pitch?: typeof import('./stretch').pitch
  /** the synthesizer and its list of sounds, for insertSound */
  sfx?: Pick<typeof import('@gladoffice/music-core/sfx'), 'renderSfx' | 'SFX_IDS' | 'sfxInfo'>
  files?: Map<string, Channels>
  /** the speech made for a `tts` op */
  speech?: (op: AudioOp) => Spoken | undefined
}

export interface AudioOpsApplied {
  /** one line per op */
  summary: string[]
  selection: AudioSelection
  clipboard: Clipboard | undefined
  /** whether the batch made an undo step */
  changed: boolean
}
export type AudioOpsResult = AudioOpsApplied | { failure: OpFailure }

interface State {
  doc: AudioDoc
  /** the selection the batch leaves behind (the editor shows it) */
  selection: AudioSelection
  /**
   * the implicit target of ops without track, from and to (or at): the batch's starting
   * selection, changed only by select (and addTrack and removeTrack for the track)
   */
  range: AudioSelection
  clipboard: Clipboard | undefined
  noiseProfile: Channels | undefined
  modules: AudioOpModules
  progress: ((share: number) => void) | undefined
}

const seconds = (frames: number, rate: number) => Math.round((frames / rate) * 1000) / 1000
const span = (a: number, b: number, rate: number) => `${seconds(a, rate)}–${seconds(b, rate)} s`

function trackOf(state: State, op: AudioOp): string {
  const { doc } = state
  const id =
    (op.track as string | undefined) ??
    (doc.tracks.some((t) => t.id === state.range.track) ? state.range.track : undefined) ??
    doc.tracks[0]?.id
  if (!id) throw new OpError('the document has no tracks: addTrack first', 'target_not_found')
  if (!doc.tracks.some((t) => t.id === id))
    throw new OpError(`track: no track "${id}"`, 'target_not_found', {
      available: doc.tracks.map((t) => t.id),
      usage: usageOf(op.op),
    })
  return id
}

const nameOf = (doc: AudioDoc, id: string) => `${doc.track(id).name} (${id})`

/** a time on the track, at most its end */
function frameAt(state: State, op: AudioOp, field: string, id: string, value: number): number {
  const { doc } = state
  const frame = Math.round(value * doc.sampleRate)
  const end = doc.trackEnd(id)
  if (frame > end)
    throw new OpError(
      `${field}: ${value} s is past the end of track ${id} (${seconds(end, doc.sampleRate)} s)`,
      'out_of_range',
      { valid_range: [0, seconds(end, doc.sampleRate)], usage: usageOf(op.op) },
    )
  return frame
}

/** where an op's range came from when it gave no from and to: said in its record */
type Implied = '' | ' (the selection)' | ' (the whole track)'

/**
 * the op's [from, to) in frames: its own, else the range `select` set (or the batch began
 * with) on that track, else the whole track
 */
function rangeOf(
  state: State,
  op: AudioOp,
  empty = false,
): { id: string; a: number; b: number; implied: Implied } {
  const id = trackOf(state, op)
  const { range, doc } = state
  const end = doc.trackEnd(id)
  let a: number
  let b: number
  let implied: Implied = ''
  if (op.from !== undefined || op.to !== undefined) {
    a = frameAt(state, op, 'from', id, (op.from as number | undefined) ?? 0)
    b = op.to === undefined ? end : frameAt(state, op, 'to', id, op.to as number)
  } else if (range.track === id && range.start < range.end) {
    a = Math.min(range.start, end)
    b = Math.min(range.end, end)
    implied = ' (the selection)'
  } else if (empty && range.track === id) {
    a = b = Math.min(range.start, end)
  } else {
    a = 0
    b = end
    implied = ' (the whole track)'
  }
  if (!empty && b <= a)
    throw new OpError(
      end === 0 ? `track ${id} is empty` : `to: must be after from (${span(a, b, doc.sampleRate)})`,
      'out_of_range',
      { valid_range: [0, seconds(end, doc.sampleRate)], usage: usageOf(op.op) },
    )
  return { id, a, b, implied }
}

/** a point on the track: `at`, else the cursor on that track, else `fallback` */
function pointOf(state: State, op: AudioOp, id: string, fallback: number): number {
  if (op.at !== undefined) return frameAt(state, op, 'at', id, op.at as number)
  return state.range.track === id ? Math.min(state.range.start, state.doc.trackEnd(id)) : fallback
}

function fileOf(state: State, op: AudioOp): Channels {
  const channels = state.modules.files?.get(op.file as string)
  if (!channels) throw new OpError(`file: "${String(op.file)}" was not loaded`, 'op_rejected')
  return channels
}

/** an effect on the range, one result of any length in its place; the range is selected */
function effect(
  state: State,
  op: AudioOp,
  label: string,
  fn: (channels: Channels, rate: number) => Channels,
): string {
  const { doc } = state
  const { id, a, b, implied } = rangeOf(state, op)
  const out = fn(doc.renderTrack(id, a, b), doc.sampleRate)
  doc.replace(id, a, b, out)
  const length = out[0]?.length ?? 0
  state.selection = { track: id, start: a, end: a + length }
  return `${label} ${span(a, b, doc.sampleRate)} of ${nameOf(doc, id)}${implied}`
}

/**
 * loudnessMatch with no track, range or selection: one gain on every track, so the mix
 * (what is saved) reaches `target`
 */
function loudnessOfMix(state: State, target: number): string {
  const { doc } = state
  const now = loudness(mix(doc), doc.sampleRate)
  if (!Number.isFinite(now))
    throw new OpError(
      'the mix is silent or shorter than 0.4 s: loudness cannot be measured',
      'op_rejected',
    )
  const db = Math.round((target - now) * 100) / 100
  // clip by clip, the same length in place, so the clips keep their positions
  for (const t of doc.tracks)
    for (const { at, length } of t.clips)
      doc.replace(t.id, at, at + length, gain(doc.renderTrack(t.id, at, at + length), db))
  return `loudness to ${target} LUFS on the mix (gain ${db} dB on every track)`
}

function need<T>(value: T | undefined, op: AudioOp): T {
  if (!value) throw new OpError(`${op.op} is not loaded`, 'op_rejected')
  return value
}

function applyOne(state: State, op: AudioOp): string {
  const { doc } = state
  const rate = doc.sampleRate
  switch (op.op) {
    case 'select': {
      const { id, a, b } = rangeOf(state, op, true)
      state.selection = state.range = { track: id, start: a, end: b }
      return `selected ${span(a, b, rate)} of ${nameOf(doc, id)}`
    }
    case 'copy': {
      const { id, a, b, implied } = rangeOf(state, op)
      state.clipboard = doc.copy(id, a, b)
      return `copied ${span(a, b, rate)} of ${nameOf(doc, id)}${implied}`
    }
    case 'cut': {
      const { id, a, b, implied } = rangeOf(state, op)
      state.clipboard = doc.cut(id, a, b)
      state.selection = { track: id, start: a, end: a }
      return `cut ${span(a, b, rate)} of ${nameOf(doc, id)}${implied}`
    }
    case 'delete': {
      const { id, a, b, implied } = rangeOf(state, op)
      doc.remove(id, a, b)
      state.selection = { track: id, start: a, end: a }
      return `deleted ${span(a, b, rate)} of ${nameOf(doc, id)}${implied}`
    }
    case 'trim': {
      const { id, a, b, implied } = rangeOf(state, op)
      doc.trim(id, a, b)
      state.selection = { track: id, start: 0, end: b - a }
      return `kept ${span(a, b, rate)} of ${nameOf(doc, id)}${implied}`
    }
    case 'silence': {
      const { id, a, b, implied } = rangeOf(state, op)
      doc.silence(id, a, b)
      return `silenced ${span(a, b, rate)} of ${nameOf(doc, id)}${implied}`
    }
    case 'paste': {
      const clip = state.clipboard
      if (!clip) throw new OpError('nothing to paste: copy or cut first', 'op_rejected')
      const id = trackOf(state, op)
      let at: number
      if (op.at === undefined && state.range.track === id && state.range.start < state.range.end) {
        const { a, b } = rangeOf(state, op)
        doc.remove(id, a, b)
        at = a
      } else at = pointOf(state, op, id, 0)
      doc.paste(id, at, clip)
      state.selection = { track: id, start: at, end: at + clip.length }
      return `pasted ${seconds(clip.length, rate)} s at ${seconds(at, rate)} s of ${nameOf(doc, id)}`
    }
    case 'split': {
      const id = trackOf(state, op)
      const at = pointOf(state, op, id, -1)
      if (at <= 0 || at >= doc.trackEnd(id))
        throw new OpError(
          `at: must be inside track ${id} (0–${seconds(doc.trackEnd(id), rate)} s)`,
          'out_of_range',
          { usage: usageOf(op.op) },
        )
      doc.split(id, at)
      return `split ${nameOf(doc, id)} at ${seconds(at, rate)} s`
    }
    case 'crossfade': {
      const id = trackOf(state, op)
      const at = pointOf(state, op, id, -1)
      const end = doc.trackEnd(id)
      if (at <= 0 || at >= end)
        throw new OpError(
          `at: must be inside track ${id} (0–${seconds(end, rate)} s)`,
          'out_of_range',
          { usage: usageOf(op.op) },
        )
      const length = Math.round(((op.length as number | undefined) ?? 0.5) * rate)
      if (length > at || at + length > end)
        throw new OpError(
          `length: ${seconds(length, rate)} s does not fit on both sides of ${seconds(at, rate)} s (at most ${seconds(Math.min(at, end - at), rate)} s)`,
          'out_of_range',
          { usage: usageOf(op.op) },
        )
      const blended = crossfade(
        doc.renderTrack(id, at - length, at),
        doc.renderTrack(id, at, at + length),
      )
      doc.replace(id, at - length, at + length, blended)
      state.selection = { track: id, start: at - length, end: at }
      return `crossfaded ${nameOf(doc, id)} at ${seconds(at, rate)} s over ${seconds(length, rate)} s`
    }
    case 'join': {
      const id = trackOf(state, op)
      const channels = fileOf(state, op)
      doc.insert(id, doc.trackEnd(id), channels)
      return `joined ${String(op.file)} (${seconds(channels[0]?.length ?? 0, rate)} s) to ${nameOf(doc, id)}`
    }
    case 'insertSound': {
      const sfx = need(state.modules.sfx, op)
      const id = op.sound as SfxId
      if (!sfx.SFX_IDS.includes(id)) {
        const guess = didYouMean(id, [...sfx.SFX_IDS])
        throw new OpError(
          `sound: no "${id}"${guess ? ` (did you mean "${guess}"?)` : ''}; one of ${sfx.SFX_IDS.join(', ')}`,
          'op_rejected',
          { ...(guess ? { did_you_mean: guess } : {}), usage: usageOf(op.op) },
        )
      }
      // a copy: the synthesizer keeps its render, and the document owns its samples
      const target = insertMono(state, op, sfx.renderSfx(id, rate).slice(), sfx.sfxInfo(id).label)
      return `inserted ${id} (${seconds(state.selection.end - state.selection.start, rate)} s) at ${seconds(state.selection.start, rate)} s of ${nameOf(doc, target)}`
    }
    case 'tts': {
      const spoken = state.modules.speech?.(op)
      if (!spoken) throw new OpError('tts: speech is not available here')
      const mono = resample([spoken.audio], spoken.sampleRate, rate)[0] ?? new Float32Array(0)
      const target = insertMono(state, op, mono.slice(), 'Speech')
      const start = state.selection.start / rate
      const ms = (t: number) => Math.round((start + t) * 1000) / 1000
      const words = spoken.words.map((w) => ({ t0: ms(w.t0), t1: ms(w.t1), text: w.text }))
      return `spoke ${seconds(state.selection.end - state.selection.start, rate)} s at ${seconds(state.selection.start, rate)} s of ${nameOf(doc, target)}; words ${JSON.stringify(words)}`
    }
    case 'gain':
      return effect(state, op, `gain ${op.db as number} dB on`, (c) => gain(c, op.db as number))
    case 'normalize': {
      const db = (op.peakDb as number | undefined) ?? -1
      return effect(state, op, `normalized to ${db} dBFS`, (c) => normalize(c, db))
    }
    case 'fadeIn':
      return effect(state, op, 'faded in', fadeIn)
    case 'fadeOut':
      return effect(state, op, 'faded out', fadeOut)
    case 'loudnessMatch': {
      const target = (op.lufs as number | undefined) ?? -16
      const whole = op.track === undefined && op.from === undefined && op.to === undefined
      if (whole && state.range.start >= state.range.end) return loudnessOfMix(state, target)
      return effect(state, op, `loudness to ${target} LUFS on`, (c, r) => {
        if (!Number.isFinite(loudness(c, r)))
          throw new OpError(
            'the range is silent or shorter than 0.4 s: loudness cannot be measured',
            'op_rejected',
          )
        return matchLoudness(c, r, target)
      })
    }
    case 'noiseReduction': {
      const reduce = need(state.modules.reduceNoise, op)
      let profile = state.noiseProfile
      if (op.profileFrom !== undefined || op.profileTo !== undefined) {
        if (op.profileFrom === undefined || op.profileTo === undefined)
          throw new OpError('profileFrom and profileTo: give both', 'op_rejected', {
            usage: usageOf(op.op),
          })
        const id = trackOf(state, op)
        const a = frameAt(state, op, 'profileFrom', id, op.profileFrom as number)
        const b = frameAt(state, op, 'profileTo', id, op.profileTo as number)
        if (b - a < Math.round(0.1 * rate))
          throw new OpError(
            'profileTo: the noise sample must be at least 0.1 s after profileFrom',
            'out_of_range',
            { usage: usageOf(op.op) },
          )
        profile = doc.renderTrack(id, a, b)
      }
      if (!profile)
        throw new OpError(
          'profileFrom and profileTo: required, a stretch of the track that holds only noise',
          'op_rejected',
          { usage: usageOf(op.op) },
        )
      const db = (op.reductionDb as number | undefined) ?? 24
      return effect(state, op, `noise reduced by ${db} dB on`, (c, r) =>
        reduce(c, r, profile, db, state.progress),
      )
    }
    case 'removeSilence': {
      const db = (op.thresholdDb as number | undefined) ?? -50
      const min = (op.minLength as number | undefined) ?? 0.5
      return effect(state, op, 'removed silence from', (c, r) => removeSilence(c, r, db, min))
    }
    case 'eq': {
      const gains = [op.low, op.lowMid, op.mid, op.highMid, op.high].map(
        (v) => (v as number | undefined) ?? 0,
      )
      return effect(state, op, 'EQ on', (c, r) => eq(c, r, gains))
    }
    case 'tempo': {
      const run = need(state.modules.tempo, op)
      return effect(state, op, `tempo ${op.speed as number} % on`, (c, r) =>
        run(c, r, (op.speed as number) / 100, state.progress),
      )
    }
    case 'pitch': {
      const run = need(state.modules.pitch, op)
      return effect(state, op, `pitch ${op.semitones as number} semitones on`, (c, r) =>
        run(c, r, op.semitones as number, state.progress),
      )
    }
    case 'reverse':
      return effect(state, op, 'reversed', reverse)
    case 'addTrack': {
      const name = (op.name as string | undefined) ?? `Track ${doc.tracks.length + 1}`
      const at = Math.round(((op.at as number | undefined) ?? 0) * rate)
      const channels = op.file === undefined ? undefined : fileOf(state, op)
      const length = channels?.[0]?.length ?? 0
      const added = doc.addTrack(
        name,
        channels && length ? [{ source: channels, offset: 0, length, at }] : [],
      )
      state.selection = { track: added.id, start: at, end: at + length }
      // the new track is the selected one, with no range: later ops act on all of it
      state.range = { track: added.id, start: at, end: at }
      return `added track ${name} (${added.id})${channels ? ` with ${seconds(length, rate)} s` : ''}`
    }
    case 'removeTrack': {
      const id = trackOf(state, op)
      const label = nameOf(doc, id)
      doc.removeTrack(id)
      const first = { track: doc.tracks[0]?.id ?? '', start: 0, end: 0 }
      if (state.selection.track === id) state.selection = first
      if (state.range.track === id) state.range = { ...first }
      return `removed track ${label}`
    }
    case 'setTrack': {
      const id = trackOf(state, op)
      const keys = ['name', 'volume', 'mute', 'solo', 'ducking'] as const
      const patch = Object.fromEntries(
        keys.filter((k) => op[k] !== undefined).map((k) => [k, op[k] ?? undefined]),
      ) as { name?: string; volume?: number; mute?: boolean; solo?: boolean; ducking?: Ducking }
      if (!Object.keys(patch).length)
        throw new OpError(`setTrack: give at least one of ${keys.join(', ')}`, 'op_rejected', {
          usage: usageOf(op.op),
        })
      doc.setTrack(id, patch)
      return `set ${Object.keys(patch).join(', ')} of ${nameOf(doc, id)}`
    }
  }
}

/**
 * A mono sound as a clip at `at` (default: the cursor) on the op's track, what follows
 * moving later, the clip selected; with no track, on a new one named `name` or `fallback`.
 */
function insertMono(state: State, op: AudioOp, mono: Float32Array, fallback: string): string {
  const { doc } = state
  const rate = doc.sampleRate
  const sound = remap([mono], doc.channelCount)
  const length = sound[0]?.length ?? 0
  const at = (track: string) =>
    op.at === undefined
      ? state.range.track === track
        ? state.range.start
        : 0
      : Math.round((op.at as number) * rate)
  let target: string
  if (!doc.tracks.length) {
    const start = at('')
    const name = (op.name as string | undefined) ?? fallback
    target = doc.addTrack(name, length ? [{ source: sound, offset: 0, length, at: start }] : []).id
    state.selection = { track: target, start, end: start + length }
  } else {
    target = trackOf(state, op)
    const start = at(target)
    doc.insert(target, start, sound)
    state.selection = { track: target, start, end: start + length }
  }
  return target
}

function failure(index: number, raw: unknown, err: OpError): { failure: OpFailure } {
  const name = String((raw as { op?: unknown } | null)?.op ?? '?')
  return { failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra } }
}

/**
 * Runs a batch whose code and files are loaded (`applyAudioOps` loads them). Atomic: the
 * first rejected op comes back with its index and nothing changes; otherwise the document
 * gets one undo step (none when only the selection or the clipboard moved).
 */
export function applyAudioOpsSync(
  doc: AudioDoc,
  ops: readonly unknown[],
  env: AudioOpEnv = {},
  modules: AudioOpModules = {},
): AudioOpsResult {
  const rawOps = canonicalAudioOps(ops)
  const scratch = new AudioDoc(doc.sampleRate, doc.channelCount, doc.tracks)
  const selection = env.selection ?? { track: doc.tracks[0]?.id ?? '', start: 0, end: 0 }
  const state: State = {
    doc: scratch,
    selection,
    range: { ...selection },
    clipboard: env.clipboard,
    noiseProfile: env.noiseProfile,
    modules,
    progress: env.progress,
  }
  const summary: string[] = []
  for (let index = 0; index < rawOps.length; index++) {
    try {
      summary.push(applyOne(state, parseAudioOp(rawOps[index])))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return failure(index, rawOps[index], err)
    }
  }
  const changed = scratch.tracks !== doc.tracks
  if (changed) doc.commit(scratch.tracks)
  return { summary, selection: state.selection, clipboard: state.clipboard, changed }
}

/** Checks every op, loads what the batch needs (code, files), then runs it as one undo step. */
export async function applyAudioOps(
  doc: AudioDoc,
  given: readonly unknown[],
  env: AudioOpEnv = {},
): Promise<AudioOpsResult> {
  const rawOps = canonicalAudioOps(given)
  if (!rawOps.length)
    return {
      failure: { index: 0, op: '?', error: 'ops: give at least one op', reason: 'op_rejected' },
    }
  const ops: AudioOp[] = []
  for (let index = 0; index < rawOps.length; index++) {
    try {
      ops.push(parseAudioOp(rawOps[index]))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return failure(index, rawOps[index], err)
    }
  }
  const modules: AudioOpModules = { files: new Map() }
  const names = new Set(ops.map((op) => op.op))
  if (names.has('noiseReduction')) modules.reduceNoise = (await import('./noise')).reduceNoise
  if (names.has('insertSound')) modules.sfx = await import('@gladoffice/music-core/sfx')
  if (names.has('tempo') || names.has('pitch')) {
    const stretch = await import('./stretch')
    modules.tempo = stretch.tempo
    modules.pitch = stretch.pitch
  }
  const spoken = new Map<AudioOp, Spoken>()
  for (const [index, op] of ops.entries()) {
    if (op.op !== 'tts') continue
    if (!env.speak) return failure(index, op, new OpError('tts: speech is not available here'))
    try {
      spoken.set(op, await env.speak(speechRequest(op)))
    } catch (err) {
      return failure(
        index,
        op,
        new OpError(`tts: ${err instanceof Error ? err.message : String(err)}`),
      )
    }
  }
  if (spoken.size) modules.speech = (op) => spoken.get(op)
  for (const [index, op] of ops.entries()) {
    if (typeof op.file !== 'string' || modules.files!.has(op.file)) continue
    if (!env.load)
      return failure(index, op, new OpError('file: reading sound files is not available here'))
    try {
      modules.files!.set(op.file, await env.load(op.file))
    } catch (err) {
      return failure(
        index,
        op,
        new OpError(`file: ${err instanceof Error ? err.message : String(err)}`),
      )
    }
  }
  return applyAudioOpsSync(doc, ops, env, modules)
}
