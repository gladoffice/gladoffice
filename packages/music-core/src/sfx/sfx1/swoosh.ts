// SPDX-License-Identifier: Apache-2.0
/** A swinging stick: a short arc of turbulent air crosses with a pitched, bending edge whistle. */
import type { Random } from '../../synth/prng'
import { mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'swoosh',
  category: 'transitions',
  label: 'Swoosh',
  file: 'swoosh.wav',
  seconds: 0.5,
  loop: false,
  tags: ['swing', 'swipe', 'transition', 'motion'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * seconds)
  const detune = 0.98 + 0.04 * rng.next()
  const approach = (t: number) => 1 / (1 + Math.exp(19 * (t / seconds - 0.51)))
  const whistle = tone(n, sr, (t) => detune * (770 + 550 * approach(t)), (t) => {
    const u = t / seconds
    return 0.20 * Math.sin(Math.PI * u) ** 2.3
  }, [1, 0.09])
  const air = svf(noise(n, rng), sr, 'band', (t) => 1660 + 2060 * approach(t), 0.85)
  shape(air, sr, (t) => {
    const u = t / seconds
    const arc = Math.sin(Math.PI * u)
    return 0.68 * (0.19 * arc + 0.81 * arc ** 3)
  })
  return mix(air, whistle, sr)
}
