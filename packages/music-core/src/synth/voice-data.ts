// SPDX-License-Identifier: Apache-2.0
/**
 * Instrument sounds as data (docs/spec/music.md, Instrument sounds as data): the voice
 * description a track may keep in its file, engine 1's node vocabulary with each field's
 * bounds, the strict validator, every preset's voice and whether this version can play a
 * kept one. Pure data and checks: the interpreter is voice-render.ts.
 */
import type { InstrumentPreset, ParamSpec } from '../model'
import { CLASSIC_KEYS } from './instruments'
import { VOICES } from './instruments/index'
import type { Voice } from './instruments/voice'
import { CORE_VOICES } from './core-voices'

/** The voice engine this version plays and writes (docs/format/gladmusic.md, Kept instrument sounds). */
export const ENGINE_VERSION = 1

/** A node's number: a constant or one of the voice's parameters. */
export type VoiceValue = number | { param: string }
interface VoiceNode {
  id: string
  type: string
  in?: string | string[]
  [field: string]: unknown
}
interface VoiceSeconds {
  hold?: number
  plus?: VoiceValue
  ring?: number
  per?: VoiceValue
}
export interface VoiceData {
  params: Record<string, ParamSpec>
  pitches?: 'each' | 'chord' | 'once'
  seconds?: VoiceSeconds
  nodes: VoiceNode[]
}

/** [min, max, default?]; `fixed`: a plain number, never a parameter. */
interface Field {
  min: number
  max: number
  default?: number
  fixed?: true
}
const f = (min: number, max: number, def?: number, fixed?: true): Field => ({
  min,
  max,
  ...(def !== undefined ? { default: def } : {}),
  ...(fixed ? { fixed } : {}),
})

/** Engine 1's node types: sources have no `in`; `mix` takes a list (docs/format/gladmusic.md). */
export const NODE_TYPES: Record<string, { source: boolean; fields: Record<string, Field> }> = {
  partials: { source: true, fields: { count: f(1, 64), slope: f(0, 100), rolloff: f(0, 8, 1) } },
  table: {
    source: true,
    fields: { count: f(1, 64), rolloff: f(0, 8), unison: f(1, 16), detune: f(0, 100) },
  },
  saw: { source: true, fields: { unison: f(1, 16), detune: f(0, 100) } },
  pulse: {
    source: true,
    fields: { width: f(0.01, 0.99), vibratoDepth: f(0, 1200), vibratoRate: f(0, 50) },
  },
  sine: { source: true, fields: { ratio: f(0.125, 32), gain: f(0, 16, 1), fall: f(0, 1000, 0) } },
  sweep: {
    source: true,
    fields: { freq: f(0, 20000), sweep: f(0, 20000), sweepDecay: f(0, 1000) },
  },
  partial: { source: true, fields: { freq: f(0, 20000), gain: f(0, 16), decay: f(0, 1000) } },
  noise: { source: true, fields: { diff: f(0, 2, undefined, true), gain: f(0, 16, 1) } },
  envelope: {
    source: false,
    fields: {
      attack: f(0, 30),
      hold: f(0, 4, 1, true),
      release: f(0, 30),
      decay: f(0, 1000, 0),
    },
  },
  decay: { source: false, fields: { rate: f(0, 1000), gain: f(0, 16, 1) } },
  lowpass: { source: false, fields: { cutoff: f(1, 24000) } },
  gain: { source: false, fields: { gain: f(0, 16) } },
  mix: { source: false, fields: {} },
}

const SECONDS_FIELDS: Record<keyof VoiceSeconds, Field> = {
  hold: f(0, 4, undefined, true),
  plus: f(0, 30),
  ring: f(0, 60, undefined, true),
  per: f(0.05, 1000),
}

export const MODEL_PREFIX = 'model:'
const MAX_NODES = 32
const MAX_PARAMS = 64
const MAX_VOICE_JSON = 64 * 1024
const MAX_DEPTH = 8
const MAX_MAGNITUDE = 1e6
const NODE_ID = /^[a-z][A-Za-z0-9]{0,23}$/
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/
const TYPE_NAME = /^[a-z][A-Za-z0-9:._-]{0,63}$/
const UNITS = new Set(['s', 'Hz', 'cents', ''])

/** The built-in model a `model:NAME` node names (the presets other than the core graphs). */
export function modelOf(name: string): Voice | undefined {
  const own = <T>(table: Record<string, T>) =>
    Object.hasOwn(table, name) ? table[name] : undefined
  return own(CLASSIC_KEYS as Record<string, Voice>) ?? own(VOICES as Record<string, Voice>)
}

/** The model node of a voice, if any (at most one). */
export const modelNode = (voice: VoiceData): Voice | undefined => {
  const node = voice.nodes.find((n) => n.type.startsWith(MODEL_PREFIX))
  return node && modelOf(node.type.slice(MODEL_PREFIX.length))
}

const presetVoices = new Map<string, VoiceData>()

/**
 * The preset's voice as data: a core graph, or a `model:` node with the model's parameter
 * specs (the same objects the preset table holds: one definition).
 */
export function presetVoice(preset: InstrumentPreset): VoiceData {
  let voice = presetVoices.get(preset)
  if (!voice) {
    const core = (CORE_VOICES as Record<string, VoiceData>)[preset]
    const model = modelOf(preset)
    if (core) voice = core
    else if (model)
      voice = { params: model.params, nodes: [{ id: 'out', type: `${MODEL_PREFIX}${preset}` }] }
    else throw new Error(`no voice for preset "${preset}"`)
    presetVoices.set(preset, voice)
  }
  return voice
}

/** A kept voice's own copy, as a file holds it. */
export const resolvedVoice = (preset: InstrumentPreset): VoiceData =>
  structuredClone(presetVoice(preset))

export type VoiceProblem = 'sampler' | 'node' | 'engine'
/** Whether this version plays a (valid) kept voice: undefined when it can, else why not. */
export function voiceProblem(
  engine: number,
  voice: VoiceData,
): { reason: VoiceProblem; detail: string } | undefined {
  if (engine > ENGINE_VERSION) return { reason: 'engine', detail: String(engine) }
  for (const node of voice.nodes) {
    if (node.type === 'sampler') return { reason: 'sampler', detail: node.type }
    if (!known(node.type)) return { reason: 'node', detail: node.type }
  }
  return undefined
}

const known = (type: string) =>
  Object.hasOwn(NODE_TYPES, type) ||
  (type.startsWith(MODEL_PREFIX) && !!modelOf(type.slice(MODEL_PREFIX.length)))

// ── the strict validator ──────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

function depth(value: unknown, at: number): number {
  if (!value || typeof value !== 'object') return at
  let most = at + 1
  for (const v of Object.values(value)) most = Math.max(most, depth(v, at + 1))
  return most
}

const finite = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_MAGNITUDE

/** Malformed voice data; the reader turns it into `MusicFileError` (this module stays below file-text in the import graph). */
export class VoiceDataError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(message)
  }
}

/**
 * Checks a kept voice as the file holds it (docs/format/gladmusic.md, Kept instrument
 * sounds) and throws `VoiceDataError` naming the path of the first error. A voice of a
 * newer engine is checked for its size only; an unknown node type (or a `sampler`) for its
 * structure only: both are kept and do not play (`voiceProblem`).
 */
export function validateVoice(
  raw: unknown,
  engine: number,
  path: string,
): asserts raw is VoiceData {
  const fail = (message: string, at = ''): never => {
    throw new VoiceDataError(message, `${path}${at}`)
  }
  if (!isRecord(raw)) fail('expected a voice object')
  const voice = raw as Record<string, unknown>
  let size = 0
  try {
    size = JSON.stringify(voice).length
  } catch {
    fail('expected JSON data')
  }
  if (size > MAX_VOICE_JSON) fail(`a voice is at most ${MAX_VOICE_JSON} bytes of JSON`)
  if (depth(voice, 0) > MAX_DEPTH) fail(`a voice nests at most ${MAX_DEPTH} levels`)
  if (engine > ENGINE_VERSION) return
  for (const key of Object.keys(voice))
    if (!['params', 'pitches', 'seconds', 'nodes'].includes(key)) fail('unknown field', `.${key}`)

  // parameters
  if (!isRecord(voice.params)) fail('expected an object of parameters', '.params')
  const params = voice.params as Record<string, unknown>
  const names = Object.keys(params)
  if (names.length > MAX_PARAMS) fail(`a voice has at most ${MAX_PARAMS} parameters`, '.params')
  for (const name of names) {
    const at = `.params.${name}`
    if (!PARAM_NAME.test(name)) fail('a parameter name is a letter, then letters, digits or _', at)
    const spec = params[name]
    if (!isRecord(spec)) fail('expected {default, min, max}', at)
    const s = spec as Record<string, unknown>
    for (const key of Object.keys(s))
      if (!['default', 'min', 'max', 'step', 'unit'].includes(key))
        fail('unknown field', `${at}.${key}`)
    for (const key of ['default', 'min', 'max'])
      if (!finite(s[key]))
        fail(`expected a number of at most ${MAX_MAGNITUDE} in size`, `${at}.${key}`)
    if (!((s.min as number) <= (s.default as number) && (s.default as number) <= (s.max as number)))
      fail('expected min ≤ default ≤ max', at)
    if (s.step !== undefined && !(finite(s.step) && s.step > 0))
      fail('expected a step above 0', `${at}.step`)
    if (s.unit !== undefined && !UNITS.has(s.unit as string))
      fail('expected s, Hz, cents or ""', `${at}.unit`)
  }
  const range = (value: unknown, field: Field, at: string): [number, number] => {
    if (isRecord(value)) {
      if (field.fixed) fail('expected a number, not a parameter', at)
      const keys = Object.keys(value)
      if (keys.length !== 1 || keys[0] !== 'param' || typeof value.param !== 'string')
        fail('expected a number or {"param": name}', at)
      const spec = Object.hasOwn(params, value.param as string)
        ? (params[value.param as string] as ParamSpec)
        : fail(`"${String(value.param)}" is not a parameter of the voice`, at)
      if (spec.min < field.min || spec.max > field.max)
        fail(
          `parameter "${String(value.param)}" ranges ${spec.min}-${spec.max}, outside ${field.min}-${field.max}`,
          at,
        )
      return [spec.min, spec.max]
    }
    if (!finite(value)) fail('expected a number or {"param": name}', at)
    const n = value as number
    if (n < field.min || n > field.max) fail(`${n} is outside ${field.min}-${field.max}`, at)
    return [n, n]
  }

  // nodes
  if (!Array.isArray(voice.nodes) || voice.nodes.length < 1 || voice.nodes.length > MAX_NODES)
    fail(`expected 1 to ${MAX_NODES} nodes`, '.nodes')
  const ids = new Set<string>()
  let models = 0
  ;(voice.nodes as unknown[]).forEach((raw, i) => {
    const at = `.nodes[${i}]`
    if (!isRecord(raw)) fail('expected a node object', at)
    const node = raw as Record<string, unknown>
    if (typeof node.id !== 'string' || !NODE_ID.test(node.id))
      fail('a node id is a lower-case letter, then up to 23 letters or digits', `${at}.id`)
    if (ids.has(node.id as string)) fail(`duplicate node id "${String(node.id)}"`, `${at}.id`)
    if (typeof node.type !== 'string' || !TYPE_NAME.test(node.type))
      fail('expected a node type name', `${at}.type`)
    const type = node.type as string
    const spec = Object.hasOwn(NODE_TYPES, type) ? NODE_TYPES[type] : undefined
    const isModel = type.startsWith(MODEL_PREFIX)
    if (isModel) models++
    // inputs: earlier nodes only, so the graph has no cycle
    const inputs = node.in === undefined ? [] : Array.isArray(node.in) ? node.in : [node.in]
    for (const [k, input] of inputs.entries())
      if (typeof input !== 'string' || !ids.has(input))
        fail('an input names an earlier node', `${at}.in${Array.isArray(node.in) ? `[${k}]` : ''}`)
    if (spec || isModel) {
      const source = isModel || spec!.source
      if (source && node.in !== undefined) fail('a source has no input', `${at}.in`)
      if (!source) {
        if (type === 'mix') {
          if (!Array.isArray(node.in) || node.in.length < 2 || node.in.length > 16)
            fail('a mix takes a list of 2 to 16 inputs', `${at}.in`)
        } else if (typeof node.in !== 'string') fail('a processor takes one input', `${at}.in`)
      }
      const fields = spec?.fields ?? {}
      for (const key of Object.keys(node))
        if (key !== 'id' && key !== 'type' && key !== 'in' && !Object.hasOwn(fields, key))
          fail('unknown field', `${at}.${key}`)
      for (const [key, field] of Object.entries(fields)) {
        if (node[key] === undefined) {
          if (field.default === undefined) fail('missing field', `${at}.${key}`)
          continue
        }
        range(node[key], field, `${at}.${key}`)
        if (key === 'diff' && !Number.isInteger(node[key]))
          fail('expected 0, 1 or 2', `${at}.${key}`)
      }
    }
    ids.add(node.id as string)
  })
  if (models > 1) fail('a voice has at most one model node', '.nodes')

  // how it plays: a model decides for itself
  if (models) {
    if (voice.pitches !== undefined) fail('a voice with a model node has no pitches', '.pitches')
    if (voice.seconds !== undefined) fail('a voice with a model node has no seconds', '.seconds')
    return
  }
  if (!['each', 'chord', 'once'].includes(voice.pitches as string))
    fail('expected "each", "chord" or "once"', '.pitches')
  if (!isRecord(voice.seconds)) fail('expected {hold, plus} or {ring, per}', '.seconds')
  const seconds = voice.seconds as Record<string, unknown>
  for (const key of Object.keys(seconds))
    if (!Object.hasOwn(SECONDS_FIELDS, key)) fail('unknown field', `.seconds.${key}`)
  if ((seconds.ring === undefined) !== (seconds.per === undefined))
    fail('ring and per come together', '.seconds')
  if (seconds.hold === undefined && seconds.plus === undefined && seconds.ring === undefined)
    fail('expected hold, plus or ring', '.seconds')
  const r = {} as Record<string, [number, number]>
  for (const [key, field] of Object.entries(SECONDS_FIELDS))
    if (seconds[key] !== undefined) r[key] = range(seconds[key], field, `.seconds.${key}`)
  if (r.ring && r.ring[1] / r.per![0] > 30) fail('ring / per is at most 30 seconds', '.seconds')
}
