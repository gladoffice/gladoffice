// SPDX-License-Identifier: Apache-2.0
/** Steady duct ventilation and its faint motor harmonics under occasional short, separately articulated groups of distant typing. */
import type { Random } from '../../synth/prng'
import { hit, lowpass, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'office-loop',
  category: 'ambience',
  label: 'Office',
  file: 'officeloop.wav',
  seconds: 8.0,
  loop: true,
  tags: ['work', 'keyboard', 'hum', 'loop', 'ambient'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const long = seconds + LOOP_FADE
  const n = Math.round(sr * long)
  // Schedule every tap in seconds, before consuming random values for the noise buffers.
  const keys: { at: number; hz: number; textureHz: number; gain: number }[] = []
  const groupStarts = [0.105, 0.355, 0.616, 0.819]
  const counts = [4, 3, 4, 2]
  for (let k = 0; k < groupStarts.length; k++) {
    let at = groupStarts[k]! * seconds
    for (let j = 0; j < counts[k]!; j++) {
      if (at > seconds - LOOP_FADE - 0.15) break
      keys.push({
        at,
        hz: 770 + 370 * rng.next(),
        textureHz: 1980 + 540 * rng.next(),
        gain: 0.17 + 0.061 * rng.next(),
      })
      at += 0.115 + 0.21 * rng.next()
    }
  }
  const hiss = noise(n, rng)
  const duct = lowpass(lowpass(svf(hiss, sr, 'band', 315, 0.69), sr, 990), sr, 1030)
  mix(duct, lowpass(lowpass(noise(n, rng), sr, 705), sr, 850), sr, 0, 0.38)
  const blade = Math.round(147 * seconds) / seconds
  const fan = tone(
    n,
    sr,
    () => blade,
    (t) => 0.037 * (1 + 0.11 * Math.cos((4 * Math.PI * t) / seconds)),
    [1, 0.24, 0.1],
  )
  mix(duct, fan, sr)
  for (const key of keys) {
    const count = Math.round(0.095 * sr)
    const sound = tone(count, sr, () => key.hz, hit(0.002, 0.014), [1, 0.31, 0.11])
    const texture = svf(noise(count, rng), sr, 'band', key.textureHz, 1.1)
    mix(sound, shape(texture, sr, hit(0.0014, 0.008)), sr, 0, 0.65)
    mix(duct, lowpass(sound, sr, 2600), sr, key.at, key.gain)
  }
  return seamless(duct, sr, seconds)
}
