// SPDX-License-Identifier: Apache-2.0
/**
 * Phone vibrate (SFX1): a motor winds up twice against a hard tabletop. Each revolution
 * excites a soft pitched buzz and a sharper contact rattle; the tabletop rings after release.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'phone-vibrate',
  category: 'machines',
  label: 'Phone vibrate',
  file: 'phonevibrate.wav',
  seconds: 1.4,
  loop: false,
  tags: ['phone', 'buzz', 'vibration', 'call'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  for (let j = 0; j < 2; j++) {
    const at = seconds * (j ? 0.52 : 0.006)
    const on = seconds * (j ? 0.335 : 0.3)
    const n = Math.round((seconds - at) * sr)
    const dust = svf(noise(n, rng), sr, 'band', 1910, 1.14)
    const contacts = new Float64Array(n)
    const motor = new Float64Array(n)
    let phase = rng.next() * 2 * Math.PI
    const run = j ? 151 : 147
    for (let i = 0; i < n; i++) {
      const t = i / sr
      const wind = (1 - Math.exp(-t / 0.03)) * Math.exp(-Math.max(0, t - on) / 0.048)
      const hz = 76 + (run - 76) * wind
      phase += (2 * Math.PI * hz) / sr
      if (phase >= 2 * Math.PI) phase -= 2 * Math.PI
      const wobble = Math.sin(phase)
      const bump = ((1 + Math.cos(phase)) * 0.5) ** 8
      motor[i] =
        wind *
        (0.51 * wobble + 0.21 * Math.sin(2 * phase + 0.3) + 0.12 * Math.sin(3 * phase - 0.18))
      contacts[i] = wind * wind * bump * (0.72 + 0.63 * dust[i]!)
    }
    mix(out, motor, sr, at)
    mix(out, svf(contacts, sr, 'band', 920, 2.3), sr, at, 1.22)
  }
  return out
}
