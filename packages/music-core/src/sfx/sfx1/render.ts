// SPDX-License-Identifier: Apache-2.0
/**
 * Renders an SFX1 recipe exactly as the product will (index.ts' renderSfx): the randomness
 * from `mulberry32(hash32('sfx:' + id))`, the recipe, then `finish` for a one-shot or
 * `finishLoop` for a loop.
 */
import { hash32, mulberry32 } from '../../synth/prng'
import { finish, type Signal } from '../dsp'
import { finishLoop } from '../loop'
import type { Sfx1Module } from './types'

/** the recipe's raw signal, before finishing */
export function renderRaw(sound: Sfx1Module, sr: number): Signal {
  const rng = mulberry32(hash32(`sfx:${sound.info.id}`))
  return sound.recipe(sr, rng, sound.info.seconds)
}

/** a raw signal finished as its sound is: mono samples at `sr` (`raw` is changed) */
export const finished = (sound: Sfx1Module, raw: Signal, sr: number): Float32Array =>
  sound.info.loop ? finishLoop(raw, sr) : finish(raw, sr)

/** the finished sound: mono samples at `sr` */
export const renderSfx1 = (sound: Sfx1Module, sr = 44_100): Float32Array =>
  finished(sound, renderRaw(sound, sr), sr)
