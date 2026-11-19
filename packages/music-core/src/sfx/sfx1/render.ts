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

/** the finished sound: mono samples at `sr` */
export function renderSfx1(sound: Sfx1Module, sr = 44_100): Float32Array {
  const raw = renderRaw(sound, sr)
  return sound.info.loop ? finishLoop(raw, sr) : finish(raw, sr)
}
