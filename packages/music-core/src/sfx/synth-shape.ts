// SPDX-License-Identifier: Apache-2.0
/**
 * A synthesized sound effect's shape as a file holds it (`AudioClip.synth`, docs/spec/video.md,
 * 1): the recipe names, the gain and pan ranges and the shape check every document reader
 * makes in its first open. Tiny on purpose: the recipes' parameter tables (`./synth-spec`)
 * and their checks (`./synth-check`) load with the sound, never with the reader.
 */

export const SYNTH_RECIPES = ['tone', 'noise', 'pluck', 'bell', 'impact', 'tick'] as const
export type SynthRecipe = (typeof SYNTH_RECIPES)[number]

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
 * A synthesized sound's shape: a known recipe, `params` an object when given, a whole `seed`
 * of 0 or more, `gainDb` and `pan` in their ranges, no other field. Each parameter's own
 * range is `validSynthParams`' (`./synth-check`); a sound whose parameters its recipe
 * refuses renders as silence.
 */
export function validSynthShape(v: unknown): v is AudioSynth {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const s = v as Record<string, unknown>
  return (
    Object.keys(s).every((k) => SYNTH_KEYS.has(k)) &&
    (SYNTH_RECIPES as readonly unknown[]).includes(s.recipe) &&
    (s.params === undefined ||
      (typeof s.params === 'object' && s.params !== null && !Array.isArray(s.params))) &&
    Number.isInteger(s.seed) &&
    (s.seed as number) >= 0 &&
    inSynthRange('gainDb', s.gainDb) &&
    (s.pan === undefined || inSynthRange('pan', s.pan))
  )
}
