// SPDX-License-Identifier: Apache-2.0
/**
 * How long a recipe's sound is (docs/spec/sound-effects.md, Recipes: `length`, or what it is
 * derived from), known without making it, so a file reader can check a `.gladsound`.
 */
import type { Resolved } from './synth-recipes'
import type { SynthRecipe } from './synth-spec'

const n = (p: Resolved, key: string) => p[key] as number

const held = (p: Resolved) => (n(p, 'decay') > 0 ? n(p, 'attack') + 5 * n(p, 'decay') : 1)

const DERIVED: Record<SynthRecipe, (p: Resolved) => number> = {
  tone: held,
  noise: held,
  pluck: (p) => n(p, 'attack') + 5 * Math.max(...(p.partials as number[][]).map((x) => x[2]!)),
  bell: (p) => n(p, 'attack') + 5 * n(p, 'decay'),
  impact: (p) => n(p, 'attack') + 5 * Math.max(n(p, 'decay'), n(p, 'noiseDecay')),
  tick: (p) =>
    Math.max(
      0.02,
      n(p, 'attack') +
        8 * Math.max(n(p, 'decay'), (p.noiseDecay as number | undefined) ?? n(p, 'decay')),
    ),
}

/** seconds of a recipe's sound, its parameters resolved (`resolveSynth`) */
export const synthSeconds = (recipe: SynthRecipe, p: Resolved): number =>
  (p.length as number | undefined) ?? DERIVED[recipe](p)
