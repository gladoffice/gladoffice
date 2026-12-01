// SPDX-License-Identifier: Apache-2.0
/**
 * The strict check of kept instrument sounds (docs/format/gladmusic.md, Kept instrument
 * sounds; format-ops.md, File format › Kept instrument sounds). Loaded on use: only a score
 * with a track that keeps its voice needs it (`loadVoiceCheck`, file.ts), so no first open
 * of a file without one pays for it. Importing this module registers it with the reader.
 */
import type { MusicDoc, ParamSpec } from '../model'
import { registerVoiceCheck } from '../file'
import { MusicFileError } from '../file-text'
import { ENGINE_VERSION, MODEL_PREFIX, NODE_TYPES, inputsOf, type VoiceData } from './voice-data'

type Field = (typeof NODE_TYPES)[string]['fields'][string]

const SECONDS_FIELDS: Record<string, Field> = {
  hold: { min: 0, max: 4, fixed: true },
  plus: { min: 0, max: 30 },
  ring: { min: 0, max: 60, fixed: true },
  per: { min: 0.05, max: 1000 },
}
const MAX_NODES = 32
/** node buffers alive at once: a minute-long note is 21 MB a buffer at 44.1 kHz */
const MAX_LIVE = 8
const MAX_PARAMS = 64
const MAX_VOICE_JSON = 64 * 1024
const MAX_DEPTH = 8
const MAX_MAGNITUDE = 1e6
const NODE_ID = /^[a-z][A-Za-z0-9]{0,23}$/
const PARAM_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/
const TYPE_NAME = /^[a-z][A-Za-z0-9:._-]{0,63}$/
const UNITS = new Set(['s', 'Hz', 'cents', ''])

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

/**
 * Checks a kept voice as the file holds it and throws `MusicFileError` naming the path of
 * the first error. A voice of a newer engine is checked for its size only; an unknown node
 * type (or a `sampler`) for its structure only: both are kept and do not play
 * (`voiceProblem`, voice-data.ts).
 */
export function validateVoice(
  raw: unknown,
  engine: number,
  path: string,
): asserts raw is VoiceData {
  const fail = (message: string, at = ''): never => {
    throw new MusicFileError(message, `${path}${at}`)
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
  // memory: every node but the last is read later, and at most MAX_LIVE buffers of a note's
  // samples live at once (the engine drops each after its last reader)
  const nodes = voice.nodes as { id: string; in?: unknown }[]
  const lastUse = new Map<string, number>()
  nodes.forEach((node, i) => {
    for (const id of inputsOf(node)) lastUse.set(id, i)
  })
  let live = 0
  nodes.forEach((node, i) => {
    if (i < nodes.length - 1 && !lastUse.has(node.id))
      fail('no later node reads this node', `.nodes[${i}]`)
    live++
    if (live > MAX_LIVE)
      fail(`at most ${MAX_LIVE} nodes' samples are needed at once`, `.nodes[${i}]`)
    for (const id of new Set(inputsOf(node))) if (lastUse.get(id) === i) live--
  })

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

/** Every track's kept voice: `engine` and `voice` both or neither, each voice valid. */
export function checkKeptVoices(doc: MusicDoc): void {
  doc.tracks.forEach((track, i) => {
    const { engine, voice } = track.instrument
    const at = `tracks[${i}].instrument`
    if ((engine === undefined) !== (voice === undefined))
      throw new MusicFileError('engine and voice come together', at)
    if (voice !== undefined) validateVoice(voice, engine!, `${at}.voice`)
  })
}

registerVoiceCheck(checkKeptVoices)
