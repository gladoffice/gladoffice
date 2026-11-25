// SPDX-License-Identifier: Apache-2.0
/**
 * A video's synthesized sound effect as a file holds it (`AudioClip.synth`, docs/spec/video.md,
 * 1): its type and its check, with the ranges and parameter checks `insertSynth` has
 * (`./ops-sound`, `@gladoffice/music-core/sfx-synth-check`). Light: no synthesizer, so every
 * file reader can check a clip; `./sound-clip` renders it.
 */
import type { JsonSchema } from '@gladoffice/platform/op-catalog'
import { validSynthParams, type SynthRecipe } from '@gladoffice/music-core/sfx-synth-check'
import { SOUND_OPS } from './ops-sound'

export type { SynthRecipe } from '@gladoffice/music-core/sfx-synth-check'

/** a synthesized sound effect: `AudioClip.synth` (docs/spec/video.md, 1) */
export interface AudioSynth {
  recipe: SynthRecipe
  /** the recipe's parameters (docs/spec/sound-effects.md, Recipes), each in its range */
  params?: Record<string, number | string | number[] | number[][]>
  /** whole number >= 0: the recipe's noise */
  seed: number
  /** the dry sound's peak, dBFS (-60 to 12) */
  gainDb: number
  /** -1 left to 1 right, absent 0 */
  pan?: number
}

const FIELDS: Record<string, JsonSchema> = SOUND_OPS.insertSynth.fields

/** whether `v` is in the range of insertSynth's field `field` (its schema's) */
export function inSynthRange(field: 'gainDb' | 'pan', v: unknown): v is number {
  const { minimum, maximum } = FIELDS[field] ?? {}
  return (
    typeof v === 'number' &&
    Number.isFinite(v) &&
    !(typeof minimum === 'number' && v < minimum) &&
    !(typeof maximum === 'number' && v > maximum)
  )
}

const KEYS = new Set(['recipe', 'params', 'seed', 'gainDb', 'pan'])

/** a well-formed synthesized sound from a file: what `insertSynth` would take */
export function validAudioSynth(v: unknown): v is AudioSynth {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const s = v as Record<string, unknown>
  return (
    Object.keys(s).every((k) => KEYS.has(k)) &&
    Number.isInteger(s.seed) &&
    (s.seed as number) >= 0 &&
    inSynthRange('gainDb', s.gainDb) &&
    (s.pan === undefined || inSynthRange('pan', s.pan)) &&
    validSynthParams(s.recipe, s.params)
  )
}
