// SPDX-License-Identifier: Apache-2.0
/**
 * The checks of a recipe's parameters (docs/spec/sound-effects.md, Placed and synthesized
 * sounds › Recipes), against the recipe's table (`./synth-spec`): what `renderSynth` takes,
 * and what a file's synthesized clip must hold (docs/spec/video.md, 1). No samples are made
 * here, so a file reader can check a clip without loading the synthesizer.
 */
import type { Resolved } from './synth-recipes'
import {
  SYNTH_CURVES,
  SYNTH_FILTERS,
  SYNTH_RECIPES,
  SYNTH_SPECS,
  type SynthParam,
  type SynthRecipe,
} from './synth-spec'

export type { SynthRecipe } from './synth-spec'

/** a parameter the recipe does not take, or a value out of its range */
export class SynthParamError extends Error {
  /** the parameter meant, for a name the recipe does not take */
  readonly guess?: string
  constructor(message: string, guess?: string) {
    super(message)
    if (guess) this.guess = guess
  }
}

const LETTERS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }

/** "A4", "C#5", "Bb3" or a MIDI number as a string ("69") in Hz; undefined otherwise */
export function pitchHz(text: string): number | undefined {
  const trimmed = text.trim()
  let midi: number | undefined
  if (/^\d{1,3}(\.\d+)?$/.test(trimmed)) midi = Number(trimmed)
  else {
    const m = /^([A-Ga-g])(#{1,2}|b{1,2})?(-?\d)$/.exec(trimmed)
    if (m) {
      const alt = m[2] ? (m[2][0] === '#' ? 1 : -1) * m[2].length : 0
      midi = (Number(m[3]) + 1) * 12 + LETTERS[m[1]!.toLowerCase()]! + alt
    }
  }
  return midi === undefined || midi < 0 || midi > 127 ? undefined : 440 * 2 ** ((midi - 69) / 12)
}

const bad = (field: string, what: string, value: unknown) =>
  new SynthParamError(`params.${field}: ${what} (got ${JSON.stringify(value)})`)

const range = (p: SynthParam) => `from ${p.min} to ${p.max}`

function numberOf(field: string, p: SynthParam, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw bad(field, `must be a number ${range(p)}`, value)
  if (value < p.min! || value > p.max!) throw bad(field, `must be ${range(p)}`, value)
  return value
}

function listOf(field: string, value: unknown, check: (x: unknown) => boolean, what: string) {
  if (!Array.isArray(value) || !value.length || value.length > 16 || !value.every(check))
    throw bad(field, `must be a list of 1 to 16 ${what}`, value)
  return value as number[]
}

const within = (x: unknown, min: number, max: number) =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max

/** one parameter's value, checked; frequencies in Hz times `ratio` */
function read(field: string, p: SynthParam, value: unknown, ratio: number): unknown {
  switch (p.kind) {
    case 'hz': {
      const hz = typeof value === 'string' ? pitchHz(value) : value
      if (hz === undefined)
        throw bad(
          field,
          'must be Hz, a note name ("A4") or a MIDI number as a string ("69")',
          value,
        )
      return numberOf(field, p, hz) * ratio
    }
    case 's':
    case 'num':
      return numberOf(field, p, value)
    case 'curve':
    case 'filter': {
      const allowed: readonly string[] = p.kind === 'curve' ? SYNTH_CURVES : SYNTH_FILTERS
      if (typeof value === 'string' && allowed.includes(value)) return value
      throw bad(field, `one of ${allowed.join(', ')}`, value)
    }
    case 'amps':
      return listOf(field, value, (x) => within(x, 0, 1), 'amplitudes from 0 to 1')
    case 'ratios':
      return listOf(field, value, (x) => within(x, 0.1, 40), 'ratios from 0.1 to 40')
    case 'partials':
      return listOf(
        field,
        value,
        (x) =>
          Array.isArray(x) &&
          x.length === 3 &&
          within(x[0], 0.1, 40) &&
          within(x[1], 0, 1) &&
          within(x[2], 0.001, 30),
        '[ratio 0.1–40, amplitude 0–1, τ 0.001–30 s]',
      )
  }
}

/**
 * the recipe's parameters with every default filled in (derived ones left out when not
 * given), frequencies times `ratio`; throws a `SynthParamError` naming a parameter the
 * recipe does not take (with `suggest`'s guess) or a value out of its range
 */
export function resolveSynth(
  recipe: SynthRecipe,
  params: Record<string, unknown>,
  ratio = 1,
  suggest?: (word: string, names: readonly string[]) => string | undefined,
): Resolved {
  const spec = SYNTH_SPECS[recipe].params
  const names = Object.keys(spec)
  for (const key of Object.keys(params))
    if (!(key in spec)) {
      const guess = suggest?.(key, names)
      throw new SynthParamError(
        `params.${key}: ${recipe} takes ${names.join(', ')}${guess ? ` (did you mean "${guess}"?)` : ''}`,
        guess,
      )
    }
  const out: Resolved = {}
  for (const [name, p] of Object.entries(spec)) {
    const given = params[name]
    if (given !== undefined) out[name] = read(name, p, given, ratio)
    else if (!p.derived) out[name] = p.kind === 'hz' ? (p.value as number) * ratio : p.value
  }
  return out
}

/** whether `recipe` is a recipe and `params` (absent: none) what it takes, each in its range */
export function validSynthParams(recipe: unknown, params: unknown): boolean {
  if (!(SYNTH_RECIPES as readonly unknown[]).includes(recipe)) return false
  if (params === undefined) return true
  if (typeof params !== 'object' || params === null || Array.isArray(params)) return false
  try {
    resolveSynth(recipe as SynthRecipe, params as Record<string, unknown>)
    return true
  } catch (err) {
    if (err instanceof SynthParamError) return false
    throw err
  }
}

/** a synthesized sound effect as a file holds it: `AudioClip.synth` (docs/spec/video.md, 1) */
export interface AudioSynth {
  recipe: SynthRecipe
  /** the recipe's parameters (docs/spec/sound-effects.md, Recipes), each in its range */
  params?: Record<string, number | string | number[] | number[][]>
  /** whole number >= 0: the recipe's noise */
  seed: number
  /** the dry sound's peak, dBFS (SYNTH_RANGES.gainDb) */
  gainDb: number
  /** -1 left to 1 right, absent 0 */
  pan?: number
}

/** the ranges of a placed synthesized sound's gain (dBFS) and pan: insertSynth's and a clip's */
export const SYNTH_RANGES = {
  gainDb: { minimum: -60, maximum: 12 },
  pan: { minimum: -1, maximum: 1 },
} as const

/** whether `v` is in the range of `field` (SYNTH_RANGES) */
export function inSynthRange(field: keyof typeof SYNTH_RANGES, v: unknown): v is number {
  const { minimum, maximum } = SYNTH_RANGES[field]
  return typeof v === 'number' && Number.isFinite(v) && v >= minimum && v <= maximum
}

const SYNTH_KEYS = new Set(['recipe', 'params', 'seed', 'gainDb', 'pan'])

/**
 * A well-formed synthesized sound from a file: what `insertSynth` would take. Light (no
 * synthesizer, no op schemas), so every document reader checks a clip in its first open.
 */
export function validAudioSynth(v: unknown): v is AudioSynth {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const s = v as Record<string, unknown>
  return (
    Object.keys(s).every((k) => SYNTH_KEYS.has(k)) &&
    Number.isInteger(s.seed) &&
    (s.seed as number) >= 0 &&
    inSynthRange('gainDb', s.gainDb) &&
    (s.pan === undefined || inSynthRange('pan', s.pan)) &&
    validSynthParams(s.recipe, s.params)
  )
}
