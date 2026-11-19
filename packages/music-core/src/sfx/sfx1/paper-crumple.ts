// SPDX-License-Identifier: Apache-2.0
/**
 * Four squeezes crease a dry sheet. Each one starts a flurry of short-lived folds:
 * bright torn-noise grains with a rapidly dying stiffness resonance, never a reverb.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'paper-crumple',
  category: 'objects',
  label: 'Paper crumple',
  file: 'papercrumple.wav',
  seconds: 1,
  loop: false,
  tags: ['paper', 'crush', 'crinkle', 'trash'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  for (let squeeze = 0; squeeze < 4; squeeze++) {
    const start = seconds * [0.009, 0.25, 0.49, 0.724][squeeze]!
    const span = seconds * [0.153, 0.143, 0.157, 0.165][squeeze]!
    const count = [19, 15, 20, 18][squeeze]!
    for (let k = 0; k < count; k++) {
      const pos = (k + 0.68 * rng.next()) / count
      const decay = 0.0028 + 0.0058 * rng.next()
      const grain = svf(noise(Math.round((0.003 + 5 * decay) * sr), rng), sr, 'band', 1750 + 3050 * rng.next(), 0.93)
      const flex = 670 + 910 * rng.next()
      const strength = (0.47 + 0.52 * rng.next()) * (0.53 + 0.47 * Math.sin(Math.PI * pos))
      for (let i = 0; i < grain.length; i++) {
        const t = i / sr
        const edge = (1 - Math.exp(-t / 0.00072)) * Math.exp(-t / decay)
        const kink = Math.sin(2 * Math.PI * flex * t) * Math.exp(-t / 0.0037)
        grain[i] = strength * edge * (grain[i]! + 0.16 * kink)
      }
      mix(out, grain, sr, start + span * pos)
    }
  }
  return out
}
