// SPDX-License-Identifier: Apache-2.0
/** A continuous flame bed folds in slow puffs, with seeded pairs and clusters of wood-fibre snaps and occasional hollow ember pops. */
import type { Random } from '../../synth/prng'
import { hit, lowpass, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'fire-loop',
  category: 'nature',
  label: 'Fire',
  file: 'fireloop.wav',
  seconds: 6.0,
  loop: true,
  tags: ['fireplace', 'campfire', 'crackle', 'loop'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const long = seconds + LOOP_FADE
  const n = Math.round(long * sr)
  const phase = rng.next() * 2 * Math.PI
  const breath = (t: number) => 0.77 + 0.12 * Math.cos(4 * Math.PI * t / seconds + phase) +
    0.09 * Math.sin(10 * Math.PI * t / seconds + 0.75)
  // Controls use a fixed number of random draws per event, before sample-rate-dependent noise.
  const fibres: { at: number; hz: number; strength: number; tau: number }[] = []
  const embers: { at: number; strength: number }[] = []
  for (let at = 0.39; at < seconds - LOOP_FADE - 0.24; at += 0.17 + 0.39 * rng.next()) {
    const count = rng.next() < 0.36 ? 2 : 1
    const strength = 0.17 + 0.19 * rng.next()
    for (let j = 0; j < count; j++) {
      const event = at + j * (0.015 + 0.041 * rng.next())
      fibres.push({ at: event, hz: 1200 + 2500 * rng.next(), strength, tau: 0.004 + 0.007 * rng.next() })
    }
    if (rng.next() < 0.45) embers.push({ at: at + 0.008, strength: 0.10 + 0.11 * rng.next() })
  }
  const fuel = noise(n, rng)
  const body = lowpass(svf(fuel, sr, 'band', 185, 0.62), sr, 510)
  const flame = svf(noise(n, rng), sr, 'band', (t) => 520 + 240 * breath(t), 0.68)
  mix(body, flame, sr, 0, 0.27)
  shape(body, sr, breath)
  for (const f of fibres) {
    const splinter = svf(noise(Math.round(sr * 0.09), rng), sr, 'band', f.hz, 1.05)
    mix(body, shape(splinter, sr, hit(0.0012, f.tau)), sr, f.at, f.strength)
  }
  for (const ember of embers) {
    const pop = tone(Math.round(0.13 * sr), sr, (t) => 231 + 125 * Math.exp(-t / 0.01),
      hit(0.003, 0.022), [1, 0.19])
    mix(body, pop, sr, ember.at, ember.strength)
  }
  return seamless(body, sr, seconds)
}
