// SPDX-License-Identifier: Apache-2.0
/** Calm lub-dub pairs at seventy beats per minute: a rounded chest resonance, softer upper body sound and short valve texture. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'heartbeat',
  category: 'people',
  label: 'Heartbeat',
  file: 'heartbeat.wav',
  seconds: 2.4,
  loop: false,
  tags: ['heart', 'pulse', 'tension', 'body'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const cycle = 60 / 70
  const pairs = Math.round(seconds / cycle)
  const offset = 0.257
  const colour = 0.985 + 0.03 * rng.next()
  for (let beat = 0; beat < pairs; beat++) {
    for (let chamber = 0; chamber < 2; chamber++) {
      const dub = chamber === 1
      const at = 0.008 + beat * cycle + chamber * offset
      const n = Math.round(Math.min(0.39, seconds - at) * sr)
      if (n <= 0) continue
      const pitch = (t: number) => colour * ((dub ? 90 : 65) + (dub ? 21 : 34) * Math.exp(-t / 0.029))
      const low = tone(n, sr, pitch, hit(dub ? 0.012 : 0.019, dub ? 0.040 : 0.060), [1, 0.19, 0.085])
      const chest = tone(n, sr, t => (dub ? 273 : 218) + 24 * Math.exp(-t / 0.024),
        hit(dub ? 0.009 : 0.016, dub ? 0.033 : 0.049), [1, 0.14])
      const valve = shape(svf(noise(n, rng), sr, 'band', dub ? 450 : 305, 0.8), sr, hit(0.007, 0.023))
      mix(low, chest, sr, 0.002, dub ? 0.68 : 0.64)
      mix(low, valve, sr, 0.0015, 0.45)
      mix(out, low, sr, at, (dub ? 0.67 : 1) * (1 - beat * 0.025))
    }
  }
  return out
}
