// SPDX-License-Identifier: Apache-2.0
/**
 * The `.gladsound` format (docs/format/gladsound.md; docs/spec/sound-effects.md, .gladsound
 * documents): a sound as layers of the `insertSynth` recipes, read, checked and written here
 * and rendered by `./sound-render`. The document is the parsed JSON itself, so a field this
 * version does not know is still in it when it is written back.
 */
import { readMetadata } from '@gladoffice/gladformat/metadata'
import { readVersion } from '@gladoffice/gladformat/version'
import { resolveSynth, SynthParamError } from './synth-check'
import { synthSeconds } from './synth-seconds'
import {
  GLADSOUND_MINOR,
  GLADSOUND_SCHEMA,
  LAYER_FIELDS,
  REPEAT_FIELDS,
  SOUND_FIELDS,
  SOUND_LIMITS as LIMITS,
} from './sound-fields'
import { SYNTH_RECIPES, SYNTH_SPECS, type SynthRecipe } from './synth-spec'

export { GLADSOUND_MIME, SOUND_LIMITS } from './sound-fields'

export interface SoundRepeat {
  count: number
  /** seconds from one hit to the next */
  every: number
  /** 0 to 1: how much of half of `every` a hit may move either way */
  jitter?: number
  /** dB added with every hit */
  stepDb?: number
  /** a hit's level and pitch lie up to this far either way */
  varyDb?: number
  varyCents?: number
}

export interface SoundLayer {
  /** a recipe of `SYNTH_RECIPES`; another name is kept and silent */
  recipe: string
  at?: number
  gainDb?: number
  params?: Record<string, unknown>
  repeat?: SoundRepeat
}

export interface SoundFile {
  format: 'gladsound'
  schema: number
  minor?: number
  meta?: Record<string, unknown>
  seconds?: number
  loop?: boolean
  seed?: number
  layers: SoundLayer[]
  extensions?: Record<string, unknown>
}

/** a value the format refuses, with its path in the file */
export class SoundFileError extends Error {
  readonly path: string
  constructor(message: string, path: string) {
    super(path ? `${path}: ${message}` : message)
    this.name = 'SoundFileError'
    this.path = path
  }
}

export interface ReadSound {
  sound: SoundFile
  /** the paths of what this version does not know: kept, and not used */
  unknown: string[]
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

const NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/

export const isKnownRecipe = (name: string): name is SynthRecipe =>
  (SYNTH_RECIPES as readonly string[]).includes(name)

/** a layer's parameters its recipe takes: the ones it does not are kept in the file alone */
export function knownParams(layer: SoundLayer, recipe: SynthRecipe): Record<string, unknown> {
  const known = SYNTH_SPECS[recipe].params
  return Object.fromEntries(Object.entries(layer.params ?? {}).filter(([name]) => name in known))
}

/** a sound held as an object, `format` and `schema` optional as an op may leave them out */
export function soundFrom(value: unknown): ReadSound {
  if (!isObject(value)) throw new SoundFileError('a gladsound is an object with layers', '')
  return check({ format: 'gladsound', schema: GLADSOUND_SCHEMA, ...value })
}

/** a file's bytes; throws a `SoundFileError`, or a `NewerFormatError` for a newer major */
export function readSoundFile(bytes: Uint8Array): ReadSound {
  let value: unknown
  try {
    // the decoder drops a byte order mark
    value = JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    throw new SoundFileError(`not JSON (${(error as Error).message})`, '')
  }
  if (!isObject(value)) throw new SoundFileError('a gladsound is an object with layers', '')
  return check(value)
}

function check(value: Record<string, unknown>): ReadSound {
  const unknown: string[] = []
  const fail = (path: string, message: string): never => {
    throw new SoundFileError(message, path)
  }
  const strangers = (o: Record<string, unknown>, fields: readonly string[], path: string) => {
    for (const key of Object.keys(o)) if (!fields.includes(key)) unknown.push(path + key)
  }
  const number = (
    o: Record<string, unknown>,
    key: string,
    [min, max]: readonly [number, number],
    path: string,
    { whole = false, required = false } = {},
  ) => {
    const v = o[key]
    if (v === undefined && !required) return
    if (typeof v !== 'number' || !(v >= min && v <= max) || (whole && !Number.isInteger(v)))
      fail(path + key, `must be a ${whole ? 'whole ' : ''}number from ${min} to ${max}`)
  }

  if (value.format !== 'gladsound') fail('format', 'must be "gladsound"')
  readVersion(
    value,
    { format: 'gladsound', schema: GLADSOUND_SCHEMA, minor: GLADSOUND_MINOR },
    (_, message) => fail('', message),
  )
  strangers(value, SOUND_FIELDS, '')
  readMetadata(value.meta, (path, stranger) => {
    if (stranger) unknown.push(`meta.${path}`)
    else fail(path ? `meta.${path}` : 'meta', 'malformed')
  })
  number(value, 'seconds', LIMITS.seconds, '')
  number(value, 'seed', LIMITS.seed, '', { whole: true })
  if (value.loop !== undefined && typeof value.loop !== 'boolean')
    fail('loop', 'must be true or false')
  if (value.extensions !== undefined && !isObject(value.extensions))
    fail('extensions', 'must be an object')
  const { layers } = value
  if (!Array.isArray(layers) || !layers.length || layers.length > LIMITS.layers)
    return fail('layers', `must be a list of 1 to ${LIMITS.layers} layers`)

  let rendered = 0
  layers.forEach((layer: unknown, i) => {
    const path = `layers[${i}].`
    if (!isObject(layer)) return fail(`layers[${i}]`, 'must be an object')
    strangers(layer, LAYER_FIELDS, path)
    number(layer, 'at', LIMITS.at, path)
    number(layer, 'gainDb', LIMITS.gainDb, path)
    const { recipe, params, repeat } = layer
    if (typeof recipe !== 'string' || !NAME.test(recipe))
      return fail(`${path}recipe`, `must be one of ${SYNTH_RECIPES.join(', ')}`)
    if (params !== undefined && !isObject(params)) fail(`${path}params`, 'must be an object')
    if (repeat !== undefined) {
      if (!isObject(repeat)) return fail(`${path}repeat`, 'must be an object')
      const at = `${path}repeat.`
      strangers(repeat, REPEAT_FIELDS, at)
      number(repeat, 'count', LIMITS.count, at, { whole: true, required: true })
      number(repeat, 'every', LIMITS.every, at, { required: true })
      number(repeat, 'jitter', LIMITS.jitter, at)
      number(repeat, 'stepDb', LIMITS.stepDb, at)
      number(repeat, 'varyDb', LIMITS.varyDb, at)
      number(repeat, 'varyCents', LIMITS.varyCents, at)
    }
    if (!isKnownRecipe(recipe)) {
      unknown.push(`${path}recipe`)
      return
    }
    for (const key of Object.keys(params ?? {}))
      if (!(key in SYNTH_SPECS[recipe].params)) unknown.push(`${path}params.${key}`)
    try {
      const seconds = synthSeconds(
        recipe,
        resolveSynth(recipe, knownParams(layer as unknown as SoundLayer, recipe)),
      )
      rendered += seconds * ((repeat as SoundRepeat | undefined)?.count ?? 1)
    } catch (error) {
      if (!(error instanceof SynthParamError)) throw error
      // its message starts with the parameter: params.freq: …
      const [, field, message] = /^(\S+): (.*)$/s.exec(error.message)!
      fail(path + field, message!)
    }
  })
  if (rendered > LIMITS.rendered)
    fail('layers', `more than ${LIMITS.rendered} s of sound to make in all`)
  return { sound: value as unknown as SoundFile, unknown }
}

/** the known fields in the format's order, then what the file holds beside them */
const ordered = (o: object, fields: readonly string[]): Record<string, unknown> => {
  const from = o as Record<string, unknown>
  const first = fields.filter((key) => from[key] !== undefined).map((key) => [key, from[key]])
  return { ...Object.fromEntries(first), ...from }
}

const WIDTH = 96

/** a value on one line, as people write JSON */
function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`
  if (isObject(value))
    return `{${Object.entries(value)
      .map(([key, v]) => `${JSON.stringify(key)}: ${inline(v)}`)
      .join(', ')}}`
  return JSON.stringify(value)
}

/** one line when it fits, else a field or an item a line, so a change is a small diff */
function pretty(value: unknown, indent: string, used: number): string {
  const flat = inline(value)
  if (typeof value !== 'object' || !value || indent.length + used + flat.length <= WIDTH)
    return flat
  const inner = `${indent}  `
  const list = Array.isArray(value)
  const rows = list
    ? value.map((v) => inner + pretty(v, inner, 0))
    : Object.entries(value).map(([key, v]) => {
        const name = `${JSON.stringify(key)}: `
        return inner + name + pretty(v, inner, name.length)
      })
  return `${list ? '[' : '{'}\n${rows.join(',\n')}\n${indent}${list ? ']' : '}'}`
}

/** the file's bytes, the same for the same document */
export function writeSoundFile(sound: SoundFile): Uint8Array {
  const file = ordered(
    {
      ...sound,
      layers: sound.layers.map((layer) =>
        ordered(
          layer.repeat ? { ...layer, repeat: ordered(layer.repeat, REPEAT_FIELDS) } : layer,
          LAYER_FIELDS,
        ),
      ),
    },
    SOUND_FIELDS,
  )
  // through JSON once, so a field set to undefined is a field left out
  const plain = JSON.parse(JSON.stringify(file)) as Record<string, unknown>
  const rows = Object.entries(plain).map(([key, value]) => {
    const name = `${JSON.stringify(key)}: `
    // a layer a line, however short the list
    if (key !== 'layers') return `  ${name}${pretty(value, '  ', name.length)}`
    return `  ${name}[\n${(value as unknown[]).map((v) => `    ${pretty(v, '    ', 0)}`).join(',\n')}\n  ]`
  })
  return new TextEncoder().encode(`{\n${rows.join(',\n')}\n}\n`)
}
