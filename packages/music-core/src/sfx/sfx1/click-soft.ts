// SPDX-License-Identifier: Apache-2.0
/** Soft click: a damped low-mid knock with a little muffled contact pressure. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'click-soft',
  category: 'interface',
  label: 'Soft click',
  file: 'clicksoft.wav',
  seconds: 0.06,
  loop: false,
  tags: ['tap', 'button', 'subtle', 'ui'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const n = out.length
  const centre = 410 + 12 * rng.next()
  const knock = tone(n, sr, t => centre + 155 * Math.exp(-t / 0.0038), hit(0.0019, 0.0065), [1, 0.09])
  const felt = shape(svf(noise(n, rng), sr, 'low', 680, 0.64), sr, hit(0.0024, 0.009))
  mix(out, knock, sr)
  return mix(out, felt, sr, 0.0007, 0.24)
}
