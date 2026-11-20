// SPDX-License-Identifier: Apache-2.0
/** A felt mallet excites slow low plate modes while brighter, slightly split inharmonic modes bloom and beat through the decay. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'gong',
  category: 'music',
  label: 'Gong',
  file: 'gong.wav',
  seconds: 3.5,
  loop: false,
  tags: ['asian', 'announce', 'metal', 'big'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  // Hertz, strength, rise time, damping. The paired flexural modes are not a harmonic stack.
  const modes = [
    [109.4, 0.8, 0.020, 1.22], [171.7, 0.53, 0.033, 1.32],
    [257.3, 0.37, 0.083, 1.05], [349.1, 0.34, 0.107, 1.1],
    [352.0, 0.19, 0.099, 0.94], [491.6, 0.33, 0.086, 0.88],
    [495.5, 0.19, 0.105, 0.85], [708.6, 0.18, 0.077, 0.72],
    [912.6, 0.13, 0.047, 0.55], [1337.4, 0.055, 0.029, 0.31],
  ]
  for (const [hz, strength, attack, life] of modes) {
    const amp = (t: number) => (1 - Math.exp(-t / attack!)) * Math.exp(-t / life!)
    const pitch = (t: number) => hz! * (1 + 0.006 * Math.exp(-t / 0.11))
    mix(out, tone(out.length, sr, pitch, amp), sr, 0, strength!)
  }
  const mallet = svf(noise(Math.round(0.12 * sr), rng), sr, 'low', 525)
  mix(out, shape(mallet, sr, hit(0.008, 0.02)), sr, 0, 0.71)
  return out
}
