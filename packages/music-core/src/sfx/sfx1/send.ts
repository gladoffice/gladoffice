// SPDX-License-Identifier: Apache-2.0
/** An accelerating outgoing breath lifts in pitch and resolves into a separate light, high confirmation tick. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, swell, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'send',
  category: 'interface',
  label: 'Send',
  file: 'send.wav',
  seconds: 0.45,
  loop: false,
  tags: ['sent', 'mail', 'outgoing', 'deliver'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const flight = 0.70 * seconds
  const n = Math.round(flight * sr)
  const u = (t: number) => t / flight
  const air = svf(noise(n, rng), sr, 'band', (t) => 660 + 2580 * u(t) ** 1.45, 1.25)
  const arc = swell(flight, 1.1)
  mix(out, shape(air, sr, arc), sr, 0, 0.96)
  mix(out, tone(n, sr, (t) => 440 + 730 * u(t) ** 1.8, arc), sr, 0, 0.075)
  const at = 0.735 * seconds
  const tail = Math.round((seconds - at) * sr)
  mix(out, tone(tail, sr, () => 2130, hit(0.0018, 0.019), [1, 0.19]), sr, at, 0.31)
  return out
}
