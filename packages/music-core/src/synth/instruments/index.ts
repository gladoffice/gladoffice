// SPDX-License-Identifier: Apache-2.0
/**
 * The instrument families (docs/spec/music.md, Synthesizer): each file exports its
 * voices; model.ts takes their ranges and parameters into PRESETS.
 */
import { BOWED } from './bowed'
import { BRASS } from './brass'
import { FOLK } from './folk'
import { GUITARS } from './guitars'
import { KEYS } from './keys'
import { KIT } from './kit'
import { PERCUSSION } from './percussion'
import { REEDS } from './reeds'
import { SYNTHS } from './synths'
import type { Voice } from './voice'
import { WINDS } from './winds'
import { WORLD } from './world'

export const FAMILY_VOICES = {
  keys: KEYS,
  guitars: GUITARS,
  folk: FOLK,
  world: WORLD,
  bowed: BOWED,
  winds: WINDS,
  brass: BRASS,
  reeds: REEDS,
  synths: SYNTHS,
  kit: KIT,
  percussion: PERCUSSION,
}

export const VOICES = {
  ...KEYS,
  ...GUITARS,
  ...FOLK,
  ...WORLD,
  ...BOWED,
  ...WINDS,
  ...BRASS,
  ...REEDS,
  ...SYNTHS,
  ...KIT,
  ...PERCUSSION,
}

export const voiceOf = (preset: string): Voice | undefined =>
  (VOICES as Record<string, Voice>)[preset]
