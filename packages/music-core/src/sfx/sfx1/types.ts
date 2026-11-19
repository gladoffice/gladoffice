// SPDX-License-Identifier: Apache-2.0
/**
 * What every SFX1 recipe module exports (TASK.md, section 4): `info`, its row of the sound
 * effects list (ids.ts' fields plus `loop`), and `recipe`, the same signature as the recipes
 * of recipes.ts: the sample rate, the sound's own seeded randomness and its length in
 * seconds in, exactly that many seconds of raw signal out.
 */
import type { Random } from '../../synth/prng'
import type { Signal } from '../dsp'

/** the library's categories: the seven of ids.ts plus `ambience` (new with SFX1) */
export const SFX1_CATEGORIES = [
  'interface',
  'transitions',
  'nature',
  'objects',
  'people',
  'music',
  'cartoon',
  'ambience',
] as const

export type Sfx1Category = (typeof SFX1_CATEGORIES)[number]

/** who writes the SFX1 recipes */
export const SFX1_AUTHOR = 'GPT 6.2 Astra xhigh'

export interface Sfx1Info {
  id: string
  category: Sfx1Category
  /** the English name */
  label: string
  /** letters only, then .wav: the name written into PowerPoint files */
  file: string
  /** the length in seconds */
  seconds: number
  /** a seamless loop (rendered with `seamless` and finished with `finishLoop`) */
  loop: boolean
  /** English search words, lower case */
  tags: readonly string[]
  author: string
}

export type Sfx1Recipe = (sr: number, rng: Random, seconds: number) => Signal

export interface Sfx1Module {
  info: Sfx1Info
  recipe: Sfx1Recipe
}
