// SPDX-License-Identifier: Apache-2.0
/** A gently closing leaf pushes air, seats a solid low wooden panel and then releases a brighter spring latch into its keeper. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, swell, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'door-close',
  category: 'home',
  label: 'Door close',
  file: 'doorclose.wav',
  seconds: 0.9,
  loop: false,
  tags: ['door', 'shut', 'latch', 'home'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const run = seconds * 0.54
  const swish = svf(
    noise(Math.round(run * sr), rng),
    sr,
    'band',
    (t) => 360 + 770 * (t / run) ** 1.4,
    0.75,
  )
  mix(out, shape(swish, sr, swell(run, 1.17)), sr, 0, 0.5)
  const seat = 0.53 * seconds
  const body = partials(seconds - seat, sr, 102, [
    [1, 0.7, 0.076],
    [1.83, 0.68, 0.056],
    [3.29, 0.48, 0.041],
    [5.65, 0.22, 0.024],
  ])
  shape(body, sr, (t) => 1 - Math.exp(-t / 0.0034))
  mix(out, body, sr, seat, 0.89)
  const tickAt = seat + 0.096
  const n = Math.round((seconds - tickAt) * sr)
  const tongue = tone(n, sr, (t) => 1560 + 415 * Math.exp(-t / 0.004), hit(0.001, 0.012), [1, 0.29])
  const snap = shape(svf(noise(n, rng), sr, 'band', 2750, 1.1), sr, hit(0.0008, 0.004))
  mix(out, tongue, sr, tickAt, 0.51)
  mix(out, snap, sr, tickAt, 0.55)
  return out
}
