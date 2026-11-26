// SPDX-License-Identifier: Apache-2.0
/**
 * Synthesized sounds from small recipes (docs/spec/sound-effects.md, Placed and synthesized
 * sounds › Recipes), for the audio op `insertSynth`: the parameters checked against the
 * recipe's table (`./synth-check`), then rendered by `./synth-recipes` from `./dsp`'s blocks.
 * Loaded only with a batch that uses a recipe; it holds none of the 101 built-in sounds.
 */
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import { mulberry32 } from '../synth/prng'
import { resolveSynth, SynthParamError } from './synth-check'
import { RENDER } from './synth-recipes'
import { SYNTH_RECIPES, type SynthRecipe } from './synth-spec'

export { pitchHz } from './synth-check'
export { SYNTH_PARAM_NAMES, SYNTH_RECIPES, synthGuideLines, type SynthRecipe } from './synth-spec'

/** the recipe's parameters resolved, a bad one as an `OpError` (with a did-you-mean) */
function resolve(recipe: SynthRecipe, params: Record<string, unknown>, ratio: number) {
  try {
    return resolveSynth(recipe, params, ratio, didYouMean)
  } catch (err) {
    if (!(err instanceof SynthParamError)) throw err
    throw new OpError(err.message, 'op_rejected', err.guess ? { did_you_mean: err.guess } : {})
  }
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
