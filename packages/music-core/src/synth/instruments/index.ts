// SPDX-License-Identifier: Apache-2.0
/**
 * The instrument families (docs/spec/music.md, Instrument families): each file exports
 * its voices; model.ts takes their ranges and parameters into PRESETS.
 */
import { ASIA } from './asia'
import { BOWED } from './bowed'
import { BRASS } from './brass'
import { FLUTES } from './flutes'
import { FOLK } from './folk'
import { GUITARS } from './guitars'
import { HAND_DRUMS } from './hand-drums'
import { KEYS } from './keys'
import { KIT } from './kit'
import { LOW_BRASS } from './low-brass'
import { PERCUSSION } from './percussion'
import { REEDS } from './reeds'
import { SINGERS } from './singer'
import { SPECTRAL } from './spectral'
import { SYNTHS } from './synths'
import type { Voice } from './voice'
import { WINDS } from './winds'
import { WORLD } from './world'

/** The voices by family file, in menu order. */
export const FAMILIES = {
  keys: KEYS,
  guitars: GUITARS,
  folk: FOLK,
  world: WORLD,
  asia: ASIA,
  bowed: BOWED,
  flutes: FLUTES,
  winds: WINDS,
  brass: BRASS,
  lowBrass: LOW_BRASS,
  reeds: REEDS,
  synths: SYNTHS,
  singers: SINGERS,
  kit: KIT,
  handDrums: HAND_DRUMS,
  percussion: PERCUSSION,
  spectral: SPECTRAL,
}

export const VOICES = {
  ...KEYS,
  ...GUITARS,
  ...FOLK,
  ...WORLD,
  ...ASIA,
  ...BOWED,
  ...FLUTES,
  ...WINDS,
  ...BRASS,
  ...LOW_BRASS,
  ...REEDS,
  ...SYNTHS,
  ...SINGERS,
  ...KIT,
  ...HAND_DRUMS,
  ...PERCUSSION,
  ...SPECTRAL,
}

export const voiceOf = (preset: string): Voice | undefined =>
  (VOICES as Record<string, Voice>)[preset]
