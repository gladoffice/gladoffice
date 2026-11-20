// SPDX-License-Identifier: Apache-2.0
/** A soft jelly wobble: a low rounded voice oscillates more and more slowly as its wide pitch swing and body both settle. */
import type { Random } from '../../synth/prng'
import { tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'wobble',
  category: 'cartoon',
  label: 'Wobble',
  file: 'wobble.wav',
  seconds: 1.0,
  loop: false,
  tags: ['jelly', 'wobbly', 'comedy', 'shake'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(seconds * sr)
  const native = 178 + 4 * rng.next()
  const rateFloor = 2.2
  const span = 10.7
  const settle = 2.65
  // Integrating a falling vibrato rate gives successively wider spaces between bends.
  const bend = (t: number) => 2 * Math.PI * (rateFloor * t + span * seconds *
    (1 - Math.exp(-settle * t / seconds)) / settle)
  const voice = (t: number) => native * (1 + 0.23 * Math.exp(-2.32 * t / seconds) * Math.sin(bend(t)))
  return tone(n, sr, voice, (t) => {
    const u = t / seconds
    const squeeze = 1 - Math.exp(-t / 0.012)
    return squeeze * Math.exp(-3.45 * u) * (0.85 + 0.15 * Math.cos(bend(t) - 0.45))
  }, [1, 0.245, 0.075])
}
