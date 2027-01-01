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
  OpError,
  type OpFailure,
  rejectedOp,
  signatureOf,
  unknownFieldMessage,
} from '@gladoffice/platform/op-catalog'
import { dbOf } from './db'
import {
  crossfade,
  eq,
  fadeIn,
  fadeOut,
  gain,
  loudness,
  matchLoudness,
  normalize,
  peakOf,
  quietStretches,
  removeSilence,
  reverse,
} from './effects'
import { goneLabels } from './label-moves'
import { mix } from './mix'
import {
  AudioDoc,
  type Channels,
  type Clipboard,
  isSilent,
  type Label,
  READ_ONLY,
  type TrackPatch,
} from './model'
import { applyLabelOp, isLabelOp } from './ops-labels'
import { isSoundOp, OR_DOCUMENT } from './ops-sound'
import { isLazyEffect, LAZY_EFFECTS, type LazyEffectName, type RangeEffect } from './ops-effects'
import { remap, resample } from './resample'
import { movedCurves, type TrackCurves } from './track-curves'
import { AUDIO_OP_NAMES, type AudioOpName, META_OP, OPS, type OpSpec, schemaOf } from './op-specs'

// The agents' catalogue (audioOpCatalogBody) is `./ops-catalog`: re-exported here it would
// carry every op's note and example into the editor's first open.
export { AUDIO_OP_NAMES, type AudioOpName }
export { LAZY_EFFECT_NAMES } from './ops-effects'

let aliasEntries: { op: string; fieldAliases?: Record<string, string> }[] | undefined

/** A batch with each op in its canonical form (docs/spec/agent-editors.md, Op aliases). */
function canonicalAudioOps(ops: readonly unknown[]): readonly unknown[] {
  aliasEntries ??= AUDIO_OP_NAMES.map((op) => ({
    op,
    fieldAliases: (OPS[op] as OpSpec).fieldAliases,
  }))
  return normalizeOps(opAliasIndex(aliasEntries), ops)
}

const usageOf = (name: AudioOpName, fields?: OpSpec['fields']) =>
  `Usage: ${name} ${signatureOf(schemaOf(name, false, fields))}`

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
    const most = schema.maxLength as number | undefined
    // in characters, as the project's reader counts them
    if (most !== undefined && value.length > most && [...value].length > most)
      return `${path}: longer than ${most} characters`
    return undefined
  }
  if (type === 'boolean')
    return typeof value === 'boolean' ? undefined : `${path}: must be true or false (${got})`
  if (type === 'object') {
    if (typeName(value) !== 'object') return `${path}: must be an object (${got})`
    // an object without listed fields (insertSynth's params) is checked by its op
    if (!schema.properties) return undefined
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

function documentFault(op: Record<string, unknown>): string | undefined {
  const other = OR_DOCUMENT[op.op as string]
  if (!other || (op[other] === undefined) !== (op.document === undefined)) return undefined
  return `${other}: ${op.document ? 'give it or document, not both' : 'required, or document'}`
}

export type AudioOp = { op: AudioOpName } & Record<string, unknown>

/**
 * The op checked against its schema; an `OpError` naming the field otherwise. `info` checks a
 * setDocumentInfo (`AudioOpModules`).
 */
export function parseAudioOp(raw: unknown, info?: AudioOpModules['info']): AudioOp {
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
  const op = raw as AudioOp
  if (name === META_OP) {
    const { metaOpFault, INFO_FIELDS } = need(info, op)
    const fault = metaOpFault(op)
    if (fault) throw rejectedOp(fault, { usage: usageOf(name, INFO_FIELDS) })
    return op
  }
  const fault = checkObject('', schemaOf(op.op, true), op) ?? documentFault(op)
  if (fault) throw rejectedOp(fault, { usage: usageOf(op.op) })
  return op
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
  sfx?: Pick<
    typeof import('@gladoffice/music-core/sfx'),
    'loadSfx' | 'renderSfx' | 'SFX_IDS' | 'sfxInfo'
  >
  /** places insertSound's and insertSynth's sounds (./sound-place) */
  place?: typeof import('./sound-place').applySoundOp
  /** a sound op's `document` read and rendered */
  gladsound?: typeof import('./gladsound')
  /** the recipes, for insertSynth */
  synth?: Pick<typeof import('@gladoffice/music-core/sfx-synth'), 'renderSynth'>
  /** the reverb, for a sound op's reverbSend */
  reverb?: typeof import('./space').reverb
  files?: Map<string, Channels>
  /** the speech made for a `tts` op */
  speech?: (op: AudioOp) => Spoken | undefined
  /** loudnessMatch's true-peak ceiling (./loudness-ceiling) */
  ceiling?: typeof import('./loudness-ceiling').loudnessWithCeiling
  /** gate and setLength (./gate) */
  length?: typeof import('./gate').applyLengthOp
  /** setTrackCurve (./curve-op) */
  curve?: typeof import('./curve-op').applyCurveOp
  /** setDocumentInfo's fields, check and run (./ops-meta) */
  info?: Pick<typeof import('./ops-meta'), 'INFO_FIELDS' | 'metaOpFault' | 'applyMetaOp'>
  /** the samples of the batch's one effect, made in a Worker: it only puts them in place */
  made?: Channels
  /** the lazily loaded effects the batch uses (./ops-effects) */
  effects?: Partial<Record<LazyEffectName, RangeEffect>>
}

export interface AudioOpsApplied {
  /** one line per op */
  summary: string[]
  selection: AudioSelection
  clipboard: Clipboard | undefined
  /** whether the batch made an undo step */
  changed: boolean
  normalization?: { requested: number; measured: number | null }[]
  /** the batch left the document longer than it began (seconds), and what to do about it */
  lengthened?: { from: number; to: number; note: string }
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
  normalization: NonNullable<AudioOpsApplied['normalization']>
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

/** a time on the track, at most its end; up to 1 ms past it (the end shown rounded) is the end */
function frameAt(state: State, op: AudioOp, field: string, id: string, value: number): number {
  const { doc } = state
  const frame = Math.round(value * doc.sampleRate)
  const end = doc.trackEnd(id)
  if (frame > end && frame <= end + Math.round(doc.sampleRate / 1000)) return end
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

/** how an effect plays the range's own sound at other times, so the labels in it go with it */
const timing = (op: string): 'stretched' | 'reversed' | undefined =>
  op === 'reverse' ? 'reversed' : op === 'tempo' || op === 'speed' ? 'stretched' : undefined

/** an effect on the range, one result of any length in its place; the range is selected */
function effect(
  state: State,
  op: AudioOp,
  label: string,
  fn: (channels: Channels, rate: number) => Channels,
): string {
  const { doc } = state
  const { id, a, b, implied } = rangeOf(state, op)
  const out = state.modules.made ?? fn(doc.renderTrack(id, a, b), doc.sampleRate)
  doc.replace(id, a, b, out, timing(op.op))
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
  scaleSound(doc, (part) => gain(part, db))
  return `loudness to ${target} LUFS on the mix (gain ${db} dB on every track)`
}

/**
 * `fn` on every stretch of sound of every track, in place and the same length, so the
 * clips keep their positions: clips that overlap are one stretch (each sample changed once),
 * silent clips are left as they are
 */
function scaleSound(doc: AudioDoc, fn: (part: Channels, at: number) => Channels): void {
  for (const t of doc.tracks) {
    const sorted = t.clips.filter((c) => !isSilent(c.source)).sort((x, y) => x.at - y.at)
    const stretches: [number, number][] = []
    for (const { at, length } of sorted) {
      const last = stretches.at(-1)
      if (last && at < last[1]) last[1] = Math.max(last[1], at + length)
      else stretches.push([at, at + length])
    }
    for (const [a, b] of stretches) doc.replace(t.id, a, b, fn(doc.renderTrack(t.id, a, b), a))
  }
}

/** what the lazily loaded ops (./gate, ./loudness-ceiling) use of the batch */
export interface FilmHelpers {
  trackOf(op: AudioOp): string
  nameOf(id: string): string
  usageOf(op: AudioOp): string
  /** an effect on the op's range, one result in its place; its record */
  effect(op: AudioOp, label: string, fn: (channels: Channels, rate: number) => Channels): string
  /** `fn` on every stretch of sound of every track, in place */
  scaleSound(fn: (part: Channels, at: number) => Channels): void
}

const filmHelpers = (state: State): FilmHelpers => ({
  trackOf: (o) => trackOf(state, o),
  nameOf: (id) => nameOf(state.doc, id),
  usageOf: (o) => usageOf(o.op),
  effect: (o, label, fn) => effect(state, o, label, fn),
  scaleSound: (fn) => scaleSound(state.doc, fn),
})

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
      const { range } = state
      const here = op.at === undefined && range.track === id
      if (here && range.start < Math.min(range.end, doc.trackEnd(id))) {
        const { a, b } = rangeOf(state, op)
        doc.remove(id, a, b)
        at = a
      }
      // the cursor's place wins, past the end of the sound too: silence comes before it
      else at = here ? range.start : pointOf(state, op, id, 0)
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
      doc.replace(id, at - length, at + length, blended, 'stretched')
      state.selection = { track: id, start: at - length, end: at }
      return `crossfaded ${nameOf(doc, id)} at ${seconds(at, rate)} s over ${seconds(length, rate)} s`
    }
    case 'join': {
      const id = trackOf(state, op)
      const channels = fileOf(state, op)
      doc.insert(id, doc.trackEnd(id), channels)
      return `joined ${String(op.file)} (${seconds(channels[0]?.length ?? 0, rate)} s) to ${nameOf(doc, id)}`
    }
    case 'replaceSound': {
      const id = trackOf(state, op)
      const at = frameAt(
        state,
        op,
        'at',
        id,
        (op.at as number | undefined) ?? state.range.start / rate,
      )
      // the last one written is on top where clips overlap
      const clip = [...doc.track(id).clips]
        .reverse()
        .find((c) => c.at <= at && at < c.at + c.length && !isSilent(c.source))
      if (!clip)
        throw new OpError(
          `at: no sound at ${seconds(at, rate)} s of ${nameOf(doc, id)}`,
          'target_not_found',
          {
            usage: usageOf(op.op),
          },
        )
      const made = op.document
        ? need(state.modules.gladsound, op).documentOf(op.document)
        : undefined
      const channels = made ? made.channels(rate) : fileOf(state, op)
      doc.replaceSource(clip.source, channels)
      const what = made ? `${made.name} (.gladsound)` : String(op.file)
      return `replaced the sound at ${seconds(clip.at, rate)} s of ${nameOf(doc, id)} with ${what} (${seconds(channels[0]?.length ?? 0, rate)} s)${made?.note ?? ''}`
    }
    case 'insertSynth':
    case 'insertSound': {
      const place = need(state.modules.place, op)
      return place(state, op, {
        trackOf: (o) => trackOf(state, o),
        nameOf: (id) => nameOf(doc, id),
        usageOf: (o) => usageOf(o.op),
      })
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
      return effect(state, op, `normalized to ${db} dBFS`, (channels) => {
        const normalized = normalize(channels, db)
        state.normalization.push({ requested: db, measured: dbOf(peakOf(normalized)) })
        return normalized
      })
    }
    case 'fadeIn':
      return effect(state, op, 'faded in', fadeIn)
    case 'fadeOut':
      return effect(state, op, 'faded out', fadeOut)
    case 'loudnessMatch': {
      const target = (op.lufs as number | undefined) ?? -16
      const whole = op.track === undefined && op.from === undefined && op.to === undefined
      const onMix = whole && state.range.start >= state.range.end
      if (op.truePeakCeilingDb !== undefined)
        return need(state.modules.ceiling, op)(state, op, target, onMix, filmHelpers(state))
      if (onMix) return loudnessOfMix(state, target)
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
      const { id, a, b } = rangeOf(state, op)
      const { curves } = doc.track(id)
      const end = doc.trackEnd(id)
      // a silence the track ends with takes the curve's end along, as Delete does
      const after = (to: number) => (to >= end ? Infinity : to)
      // the curves move by the stretches taken out, not by the range as one
      const quiet = curves ? quietStretches(doc.renderTrack(id, a, b), rate, db, min) : []
      const said = effect(state, op, 'removed silence from', (c, r) => removeSilence(c, r, db, min))
      if (curves)
        doc.setTrack(id, {
          curves: quiet.reduceRight<TrackCurves | undefined>(
            (moved, [from, to]) =>
              movedCurves(moved, { from: a + from, to: after(a + to), length: 0 }),
            curves,
          ),
        })
      return said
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
    case 'setLength':
    case 'gate':
      return need(state.modules.length, op)(state, op, filmHelpers(state))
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
      const keys = ['name', 'volume', 'pan', 'mute', 'solo', 'ducking', 'colour'] as const
      const patch = Object.fromEntries(
        keys.filter((k) => op[k] !== undefined).map((k) => [k, op[k] ?? undefined]),
      ) as TrackPatch
      if (!Object.keys(patch).length)
        throw new OpError(`setTrack: give at least one of ${keys.join(', ')}`, 'op_rejected', {
          usage: usageOf(op.op),
        })
      doc.setTrack(id, patch)
      return `set ${Object.keys(patch).join(', ')} of ${nameOf(doc, id)}`
    }
    case 'setTrackCurve':
      return need(state.modules.curve, op)(doc, op, trackOf(state, op), usageOf(op.op))
    default: {
      if (isLabelOp(op.op))
        return applyLabelOp(doc, { ...op, op: op.op }, state.selection, usageOf(op.op))
      if (op.op === META_OP) return need(state.modules.info, op).applyMetaOp(doc, op)
      const name = op.op as LazyEffectName
      const run = need(state.modules.effects?.[name], op)
      return effect(state, op, LAZY_EFFECTS[name].label(op), (c, r) => run(c, r, op))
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

/** what an op's record says of the labels that went with their sound */
const goneNote = (gone: readonly Label[]): string =>
  gone.length
    ? `; ${gone.length} label(s) went with their sound: ${gone
        .slice(0, 5)
        .map((l) => `"${l.text}"`)
        .join(', ')}${gone.length > 5 ? '…' : ''}`
    : ''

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
  if (doc.readOnly) return readOnly(rawOps)
  const scratch = new AudioDoc(doc.sampleRate, doc.channelCount, doc.tracks, doc.labels, doc.meta)
  scratch.infoLocked = doc.infoLocked
  scratch.infoCheck = doc.infoCheck
  const selection = env.selection ?? { track: doc.tracks[0]?.id ?? '', start: 0, end: 0 }
  const state: State = {
    doc: scratch,
    selection,
    range: { ...selection },
    clipboard: env.clipboard,
    noiseProfile: env.noiseProfile,
    modules,
    progress: env.progress,
    normalization: [],
  }
  const summary: string[] = []
  const gone: Label[] = []
  const before = doc.length
  for (let index = 0; index < rawOps.length; index++) {
    try {
      const labels = scratch.labels
      const record = applyOne(state, parseAudioOp(rawOps[index], modules.info))
      // an op can edit more than once (a paste over a range), so by the labels, not the last edit
      const lost = isLabelOp(String((rawOps[index] as { op?: unknown }).op))
        ? []
        : goneLabels(labels, scratch.labels)
      gone.push(...lost)
      summary.push(record + goneNote(lost))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return failure(index, rawOps[index], err)
    }
  }
  const changed =
    scratch.tracks !== doc.tracks || scratch.labels !== doc.labels || scratch.meta !== doc.meta
  if (changed) {
    doc.commit(scratch.tracks, scratch.labels, scratch.meta, scratch.moved)
    doc.labelsGone = gone
  }
  // any op of a sound-changing kind ran, a no-op too: a save encodes (faithfully)
  if (rawOps.some((op) => soundOp(op, doc.labelsHeld))) doc.soundEdited = true
  const after = doc.length
  const sized = rawOps.some((op) => (op as { op?: unknown } | null)?.op === 'setLength')
  const lengthened =
    before > 0 && after > before && !sized
      ? lengthNote(seconds(before, doc.sampleRate), seconds(after, doc.sampleRate))
      : undefined
  return {
    summary,
    selection: state.selection,
    clipboard: state.clipboard,
    changed,
    ...(state.normalization.length ? { normalization: state.normalization } : {}),
    ...(lengthened ? { lengthened } : {}),
  }
}

/**
 * The closed table of op kinds that never change the sound (docs/format/gladaudio.md, One save
 * rule): the Info and what only moves the selection or the clipboard. Every other kind
 * counts as a sound edit, even when it changes nothing, so a save after it encodes.
 */
export const NON_SOUND_OPS: ReadonlySet<string> = new Set([META_OP, 'select', 'copy'])

/** the fields of a `setTrack` that change nothing a sound file holds */
const TRACK_LOOKS: ReadonlySet<string> = new Set(['op', 'track', 'name', 'colour'])

/**
 * whether an op is of a kind that changes what the sound file holds: none of NON_SOUND_OPS, no
 * label op where the file keeps no labels, no `setTrack` of a name or colour alone
 */
function soundOp(op: unknown, labelsHeld: boolean): boolean {
  const fields = (op ?? {}) as Record<string, unknown>
  const name = String(fields.op)
  if (NON_SOUND_OPS.has(name) || (!labelsHeld && isLabelOp(name))) return false
  return name !== 'setTrack' || !Object.keys(fields).every((key) => TRACK_LOOKS.has(key))
}

/** a batch on a read-only document (a newer minor's project): refused at its first op */
const readOnly = (ops: readonly unknown[]): AudioOpsResult => ({
  failure: {
    index: 0,
    op: String((ops[0] as { op?: unknown } | undefined)?.op ?? '?'),
    error: READ_ONLY,
    reason: 'op_rejected',
  },
})

const lengthNote = (from: number, to: number) => ({
  from,
  to,
  note: `the batch made the sound longer, ${from} s to ${to} s (a sound ran past the end); to keep ${from} s, end the batch with {"op":"setLength","seconds":${from}} (or trim)`,
})

/** Checks every op, loads what the batch needs (code, files), then runs it as one undo step. */
export async function applyAudioOps(
  doc: AudioDoc,
  given: readonly unknown[],
  env: AudioOpEnv = {},
): Promise<AudioOpsResult> {
  // a read-only document refuses before anything loads (the step checks it again)
  if (doc.readOnly) return readOnly(canonicalAudioOps(given))
  const prepared = await prepareAudioOps(given, env)
  if ('failure' in prepared) return prepared
  return applyAudioOpsSync(doc, prepared.ops, env, prepared.modules)
}

/**
 * Checks every op and loads what the batch needs (code, files, speech), changing nothing:
 * the parsed ops and the modules `applyAudioOpsSync` runs them with, or the first failure.
 */
export async function prepareAudioOps(
  given: readonly unknown[],
  env: AudioOpEnv = {},
): Promise<{ failure: OpFailure } | { ops: AudioOp[]; modules: AudioOpModules }> {
  const rawOps = canonicalAudioOps(given)
  if (!rawOps.length)
    return {
      failure: { index: 0, op: '?', error: 'ops: give at least one op', reason: 'op_rejected' },
    }
  const modules: AudioOpModules = { files: new Map() }
  // before the check, which it does for its op
  if (rawOps.some((op) => (op as { op?: unknown } | null)?.op === META_OP))
    modules.info = await import('./ops-meta')
  const ops: AudioOp[] = []
  for (let index = 0; index < rawOps.length; index++) {
    try {
      ops.push(parseAudioOp(rawOps[index], modules.info))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return failure(index, rawOps[index], err)
    }
  }
  const names = new Set(ops.map((op) => op.op))
  if (names.has('noiseReduction')) modules.reduceNoise = (await import('./noise')).reduceNoise
  if (names.has('insertSound')) {
    modules.sfx = await import('@gladoffice/music-core/sfx')
    await modules.sfx.loadSfx(ops.map((op) => op.sound))
  }
  if (ops.some((op) => op.document)) modules.gladsound = await import('./gladsound')
  if ([...names].some(isSoundOp)) modules.place = (await import('./sound-place')).applySoundOp
  if (names.has('insertSynth')) modules.synth = await import('@gladoffice/music-core/sfx-synth')
  if (ops.some((op) => isSoundOp(op.op) && op.reverbSend))
    modules.reverb = (await import('./space')).reverb
  for (const name of names)
    if (isLazyEffect(name)) (modules.effects ??= {})[name] = await LAZY_EFFECTS[name].load()
  if (ops.some((op) => op.op === 'loudnessMatch' && op.truePeakCeilingDb !== undefined))
    modules.ceiling = (await import('./loudness-ceiling')).loudnessWithCeiling
  if (names.has('gate') || names.has('setLength'))
    modules.length = (await import('./gate')).applyLengthOp
  if (names.has('setTrackCurve')) modules.curve = (await import('./curve-op')).applyCurveOp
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
  return { ops, modules }
}
