// SPDX-License-Identifier: Apache-2.0
/**
 * Synthesized sounds from small recipes (docs/spec/sound-effects.md, Placed and synthesized
 * sounds › Recipes), for the audio op `insertSynth`: the parameters checked against the
 * recipe's table (`./synth-spec`), then rendered by `./synth-recipes` from `./dsp`'s blocks.
 * Loaded only with a batch that uses a recipe; it holds none of the 101 built-in sounds.
 */
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import { mulberry32 } from '../synth/prng'
import { RENDER, type Resolved } from './synth-recipes'
import {
  SYNTH_CURVES,
  SYNTH_FILTERS,
  SYNTH_RECIPES,
  SYNTH_SPECS,
  type SynthParam,
  type SynthRecipe,
} from './synth-spec'

export { SYNTH_PARAM_NAMES, SYNTH_RECIPES, synthGuideLines, type SynthRecipe } from './synth-spec'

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
  new OpError(`params.${field}: ${what} (got ${JSON.stringify(value)})`, 'op_rejected')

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

/** the recipe's parameters with every default filled in (derived ones left out when not given) */
function resolve(recipe: SynthRecipe, params: Record<string, unknown>, ratio: number): Resolved {
  const spec = SYNTH_SPECS[recipe].params
  const names = Object.keys(spec)
  for (const key of Object.keys(params))
    if (!(key in spec)) {
      const guess = didYouMean(key, names)
      throw new OpError(
        `params.${key}: ${recipe} takes ${names.join(', ')}${guess ? ` (did you mean "${guess}"?)` : ''}`,
        'op_rejected',
        guess ? { did_you_mean: guess } : {},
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

/**
 * A recipe's sound as mono samples at `rate`, its peak exactly 1 (silent only when every
 * part lies above the rate's Nyquist): the same for the same recipe, params, seed and rate.
 * `ratio` scales every frequency (the variation's pitch). Throws an `OpError` naming a
 * parameter the recipe does not take or a value out of its range.
 */
export function renderSynth(
  recipe: string,
  params: Record<string, unknown> = {},
  rate = 48_000,
  seed = 0,
  ratio = 1,
): Float32Array {
  if (!(SYNTH_RECIPES as readonly string[]).includes(recipe)) {
    const guess = didYouMean(recipe, SYNTH_RECIPES)
    throw new OpError(
      `recipe: no "${recipe}"${guess ? ` (did you mean "${guess}"?)` : ''}; one of ${SYNTH_RECIPES.join(', ')}`,
      'op_rejected',
    )
  }
  const r = recipe as SynthRecipe
  const raw = RENDER[r](resolve(r, params, ratio), rate, mulberry32(seed))
  let peak = 0
  for (const v of raw) peak = Math.max(peak, Math.abs(v))
  const out = new Float32Array(raw.length)
  if (peak > 0) for (let i = 0; i < raw.length; i++) out[i] = raw[i]! / peak
  return out
}
