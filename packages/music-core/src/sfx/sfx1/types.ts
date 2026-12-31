// SPDX-License-Identifier: Apache-2.0
/**
 * What every SFX1 recipe module exports (TASK.md, section 4): `info`, its row of the sound
 * effects list (ids.ts' fields plus `loop`), and `recipe`, the same signature as the recipes
 * of recipes.ts: the sample rate, the sound's own seeded randomness and its length in
 * seconds in, exactly that many seconds of raw signal out.
 */
import type { Random } from '../../synth/prng'
import type { Signal } from '../dsp'
import type { SfxCategory } from '../list'

export type Sfx1Category = SfxCategory

/** who writes the SFX1 recipes */
export const SFX1_AUTHOR = 'GPT 6.2 Astra xhigh'

export interface Sfx1Info {
  id: string
  category: Sfx1Category
  /** the English name */
  label: string
  /** the name written into PowerPoint files; a later sound has none here: its is `<id>.wav` */
  file?: string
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
