// SPDX-License-Identifier: Apache-2.0
/**
 * The recipes of `insertSynth` and their parameters (docs/spec/sound-effects.md, Placed and
 * synthesized sounds › Recipes): one table the synthesizer takes its defaults and ranges
 * from and the guide prints, so the two cannot disagree.
 */

export const SYNTH_RECIPES = ['tone', 'noise', 'pluck', 'bell', 'impact', 'tick'] as const
export type SynthRecipe = (typeof SYNTH_RECIPES)[number]

export const SYNTH_CURVES = ['linear', 'exp', 'smooth'] as const
export const SYNTH_FILTERS = ['band', 'low', 'high'] as const

/**
 * How a parameter is read: `hz` a frequency (a number, a note name or a MIDI number as a
 * string), `s` seconds, `num` a plain number, `amps` a list of amplitudes, `ratios` a list
 * of frequency ratios, `partials` a list of [ratio, amplitude, τ].
 */
type Kind = 'hz' | 's' | 'num' | 'curve' | 'filter' | 'amps' | 'ratios' | 'partials'

export interface SynthParam {
  kind: Kind
  min?: number
  max?: number
  /** the default value, or what it is derived from (a text, for the guide) */
  value: number | string | readonly number[] | readonly (readonly number[])[]
  /** the default is derived from other parameters (`value` says how) */
  derived?: true
}

const hz = (value: number | string, derived?: true): SynthParam => ({
  kind: 'hz',
  min: 20,
  max: 20_000,
  value,
  ...(derived ? { derived } : {}),
})
const s = (value: number | string, min: number, max: number, derived?: true): SynthParam => ({
  kind: 's',
  min,
  max,
  value,
  ...(derived ? { derived } : {}),
})
const num = (value: number, min: number, max: number): SynthParam => ({
  kind: 'num',
  min,
  max,
  value,
})
const attack = (value: number) => s(value, 0, 10)
const decay = (value: number) => s(value, 0, 30)
const release = (value: number) => s(value, 0, 2)
const length = (how: string) => s(how, 0.005, 20, true)
const glide = s('length', 0, 10, true)
const curve: SynthParam = { kind: 'curve', value: 'exp' }
const am = { amHz: num(0, 0, 200), amDepth: num(0, 0, 1) }

export interface SynthRecipeSpec {
  /** what it is for */
  what: string
  params: Record<string, SynthParam>
}

export const SYNTH_SPECS: Record<SynthRecipe, SynthRecipeSpec> = {
  tone: {
    what: 'a sine (or harmonic stack) with a glide: whines, sweeps, pings, risers',
    params: {
      freq: hz(880),
      toFreq: hz('freq', true),
      glide,
      curve,
      harmonics: { kind: 'amps', value: [1] },
      attack: attack(0.005),
      decay: decay(0.25),
      length: length('attack + 5·decay; 1 when decay is 0'),
      release: release(0.01),
      vibratoHz: num(0, 0, 40),
      vibratoCents: num(0, 0, 1200),
      ...am,
    },
  },
  noise: {
    what: 'filtered white noise with a moving filter: whooshes, breaths, scrapes, whir',
    params: {
      filter: { kind: 'filter', value: 'band' },
      freq: hz(1000),
      toFreq: hz('freq', true),
      glide,
      curve,
      q: num(1.5, 0.3, 30),
      attack: attack(0.005),
      decay: decay(0.15),
      length: length('attack + 5·decay; 1 when decay is 0'),
      release: release(0.01),
      ...am,
    },
  },
  pluck: {
    what: 'a mallet: decaying sine partials [ratio, amplitude, τ s] (a marimba by default)',
    params: {
      freq: hz(523.25),
      partials: {
        kind: 'partials',
        value: [
          [1, 1, 0.28],
          [3.93, 0.35, 0.05],
          [9.2, 0.12, 0.02],
        ],
      },
      attack: attack(0.002),
      length: length('attack + 5·longest τ'),
      release: release(0.01),
    },
  },
  bell: {
    what: 'inharmonic partials, partial k (from 0) with τ = decay / (1 + 0.35·k)',
    params: {
      freq: hz(880),
      ratios: { kind: 'ratios', value: [1, 2.76, 5.4, 8.93] },
      amps: { kind: 'amps', value: [1, 0.6, 0.35, 0.2] },
      decay: decay(0.9),
      attack: attack(0.002),
      length: length('attack + 5·decay'),
      release: release(0.02),
    },
  },
  impact: {
    what: 'a sub-bass drop (freq → toFreq as e^(−t/pitchDecay)) and a noise crack: hits, thumps, landings',
    params: {
      freq: hz(90),
      toFreq: hz(38),
      pitchDecay: s(0.09, 0.001, 30),
      decay: decay(0.26),
      noiseLow: hz(1200),
      noiseHigh: hz(12_000),
      noiseDecay: decay(0.07),
      noiseLevel: num(0.5, 0, 2),
      attack: attack(0.001),
      length: length('attack + 5·max(decay, noiseDecay)'),
      release: release(0.02),
    },
  },
  tick: {
    what: 'a short sine and band-noise transient: clicks, keys, ratchets',
    params: {
      freq: hz(3000),
      decay: decay(0.004),
      noiseLow: hz(2500),
      noiseHigh: hz(10_000),
      noiseDecay: s('decay', 0, 30, true),
      noiseLevel: num(0.5, 0, 2),
      attack: attack(0.0005),
      length: length('attack + 8·max(decay, noiseDecay), at least 0.02'),
      release: release(0.003),
    },
  },
}

/** every parameter name some recipe takes, in first-use order */
export const SYNTH_PARAM_NAMES: readonly string[] = [
  ...new Set(SYNTH_RECIPES.flatMap((r) => Object.keys(SYNTH_SPECS[r].params))),
]

const valueText = (p: SynthParam) =>
  p.derived ? `(${String(p.value)})` : JSON.stringify(p.value).replace(/,/g, ', ')

/** the recipes for the guide: one line each, its parameters with their defaults */
export function synthGuideLines(): string[] {
  return SYNTH_RECIPES.map((r) => {
    const { what, params } = SYNTH_SPECS[r]
    const list = Object.entries(params).map(([name, p]) => `${name} ${valueText(p)}`)
    return `${r}: ${what}. ${list.join(', ')}`
  })
}
