// SPDX-License-Identifier: Apache-2.0
/** People close by: brushes, hands, breath, a stomach, and feet in grass and on cobbles. */
import { buffer, hit, mix, svf, tone } from '../dsp'
import type { Sfx1Module, Sfx1Recipe } from '../sfx1/types'
import { line } from './animals-kit'
import { rub, scatter, speck, step } from './film-life-kit'
import {
  between,
  bubble,
  burst,
  cycle,
  fork,
  glide,
  push,
  soft,
  sound,
  sweep,
  thump,
  type Mode,
} from './kit'
import { breath, OH, UH } from './people-sport-kit'

const hairBrushed: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  for (const [at, k, gain] of [
    [0.004, 1, 0.9],
    [0.29, 1.07, 1],
    [0.585, 0.95, 0.95],
  ] as const) {
    const long = 0.27
    // the pins go in at the head, run faster down the length, and leave the ends
    const pull = line([0, 0, 0.02, 0.7, 0.13, 1, 0.21, 0.7, long, 0])
    const run = line([0, 2600 * k, 0.16, 4300 * k, long, 5400 * k])
    mix(out, rub(sr, own, long, run, 0.8, pull, 420, 0.85), sr, at, gain)
    mix(out, rub(sr, own, long, 1250 * k, 1, pull, 190, 0.8), sr, at, gain * 0.35)
    mix(out, burst(sr, own, 420, 1, 0.004, 0.012), sr, at, gain * 0.25)
    // single hairs snap off the pins
    scatter(
      own,
      0.03,
      long,
      90,
      () => 90,
      (t, r) =>
        mix(out, speck(sr, r, between(r, 4500, 8500), 1.5, 0.0012), sr, at + t, 0.9 * r.next()),
    )
  }
  return out
}

const stomachRumble: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  // gas is squeezed through a narrow place in single bubbles; the gut sounds up and down with it
  const gut = line([0, 125, 0.22, 215, 0.42, 165, 0.66, 290, 0.9, 185, 1.15, 120])
  const pace = line([0, 24, 0.25, 36, 0.45, 23, 0.68, 44, 0.95, 24, 1.15, 15])
  const loud = line([0, 0.55, 0.06, 0.85, 0.24, 1, 0.42, 0.55, 0.66, 1, 0.92, 0.6, 1.15, 0.1])
  for (let t = 0.004; t < seconds - 0.08;) {
    const f = gut(t) * between(own, 0.88, 1.14)
    const tau = between(own, 0.014, 0.026)
    const blob = tone(
      Math.round(tau * 6 * sr),
      sr,
      (s) => f * (1 + (0.16 * s) / tau),
      hit(0.003, tau),
      [1, 0.55, 0.32, 0.16, 0.08],
    )
    mix(out, blob, sr, t, loud(t) * between(own, 0.5, 1))
    if (own.next() < 0.35)
      mix(out, bubble(sr, between(own, 480, 1000), 0.007), sr, t + 0.008, 0.2 * loud(t))
    t += between(own, 0.65, 1.4) / pace(t)
  }
  mix(
    out,
    sweep(sr, rng, seconds, (t) => 2.4 * gut(t), 1.5, loud),
    sr,
    0,
    0.09,
  )
  // through skin and a shirt
  return svf(out, sr, 'low', 1500)
}

const toothBrushing: Sfx1Recipe = (sr, rng, seconds) => {
  const count = 12
  const beat = seconds / count
  return cycle(sr, rng, seconds, { f: 3000, q: 0.5, gain: 0.05 }, 0.2, 0, (put) => {
    const own = fork(rng)
    for (let k = 0; k < count; k++) {
      // to, then fro; the join lies inside a stroke
      const long = beat * between(own, 1.02, 1.1)
      const at = ((k + 0.58) % count) * beat
      const force = between(own, 0.85, 1)
      const hz = (k % 2 ? 4700 : 3900) * between(own, 0.96, 1.04)
      const sway = push(long, 0.8)
      put(rub(sr, own, long, hz, 0.9, sway, 340, 0.75), at, force)
      // the cheek is a small room that opens and closes as the brush moves
      const mouth = k % 2 ? glide(1250, 1650, long) : glide(1650, 1200, long)
      put(rub(sr, own, long, mouth, 2.4, sway, 170, 0.6), at, 0.42 * force)
    }
    scatter(
      own,
      0,
      seconds,
      26,
      () => 26,
      (t, r) => put(bubble(sr, between(r, 1100, 2600), 0.003), t, 0.2 * r.next()),
    )
  })
}

const breathOut: Sfx1Recipe = (sr, rng, seconds) => {
  const flow = line([0, 0, 0.06, 0.7, 0.2, 1, 0.55, 0.62, 1, 0.2, seconds - 0.02, 0])
  const out = breath(sr, rng, seconds, UH, flow, 1.08)
  mix(out, breath(sr, rng, seconds, OH, flow, 1.1), sr, 0, 0.5)
  return mix(out, sweep(sr, rng, seconds, glide(2600, 1300, 1.2), 1.1, flow), sr, 0, 0.55)
}

const lathering: Sfx1Recipe = (sr, rng, seconds) => {
  const count = 8
  const beat = seconds / count
  return cycle(sr, rng, seconds, { f: 2600, q: 0.5, gain: 0.045 }, 0.2, 0, (put) => {
    const own = fork(rng)
    for (let k = 0; k < count; k++) {
      const long = beat * between(own, 1.05, 1.15)
      const at = ((k + 0.55) % count) * beat
      const force = between(own, 0.85, 1)
      const slide = push(long, 0.9)
      const palm = k % 2 ? glide(760, 1150, long) : glide(1200, 720, long)
      put(rub(sr, own, long, palm, 1.5, slide, 85, 0.45), at, force)
      put(rub(sr, own, long, k % 2 ? 2500 : 3000, 0.8, slide, 260, 0.6), at, 0.42 * force)
      // the palms part a little at each turn: the film between them gives way
      for (let i = 0; i < 5; i++)
        put(
          bubble(sr, between(own, 420, 980), between(own, 0.005, 0.01)),
          at + long * between(own, 0.86, 1),
          between(own, 0.15, 0.4),
        )
    }
    // foam: many bubbles too small to be heard one by one
    scatter(
      own,
      0,
      seconds,
      150,
      () => 150,
      (t, r) => put(bubble(sr, between(r, 2200, 6000), 0.0016), t, 0.26 * r.next() ** 2),
    )
  })
}

const grassSteps: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  for (let k = 0; k < 5; k++) {
    const at = 0.003 + k * 0.505 + (k ? between(own, -0.012, 0.012) : 0)
    const long = between(own, 0.36, 0.41)
    const gain = between(own, 0.85, 1)
    // the shin parts the stalks, then they spring back along the leg
    const part = line([0, 0, 0.035, 0.75, 0.11, 1, 0.2, 0.45, 0.27, 0.5, long, 0])
    const hz = line([0, 2700, 0.12, 4300, long, 3300])
    mix(out, rub(sr, own, long, hz, 0.65, part, 300, 0.75), sr, at, gain * 0.75)
    const stalks = (t: number) => 260 * part(t)
    scatter(own, 0, long, 260, stalks, (t, r) => {
      const stalk = speck(sr, r, between(r, 2300, 7500), 2, between(r, 0.0015, 0.004))
      mix(out, stalk, sr, at + t, 0.75 * r.next() ** 1.5)
    })
    mix(out, thump(sr, 150, 95, 0.008, 0.03), sr, at + 0.09, gain * 0.16)
  }
  return soft(out, 2.2)
}

/** a leather heel on a cobble */
const HEEL: Mode[] = [
  [190, 0.8, 0.018],
  [520, 0.9, 0.011],
  [1130, 1, 0.008],
  [2050, 0.55, 0.005],
]

const groupOnCobbles: Sfx1Recipe = (sr, rng, seconds) => {
  const out = cycle(sr, rng, seconds, { f: 700, q: 0.5, gain: 0.02 }, 0.5, 0.05, (put) => {
    const own = fork(rng)
    for (let walker = 0; walker < 12; walker++) {
      // everyone has a pace of her own, in whole steps, so that the loop closes
      const steps = 10 + (walker % 4)
      const start = own.next() * (seconds / steps)
      const near = between(own, 0.45, 1)
      const size = between(own, 0.85, 1.25)
      for (let k = 0; k < steps; k++) {
        const at = start + ((k + between(own, 0, 0.08)) * seconds) / steps
        const pitch = size * between(own, 0.92, 1.08)
        const force = near * between(own, 0.75, 1)
        put(step(sr, own, HEEL, 0.0006, pitch, [2300, 0.005, 0.3]), at, force)
        // the sole comes down after the heel and scuffs
        put(burst(sr, own, 760 * pitch, 0.9, 0.003, 0.013), at + 0.085, 0.3 * force)
        put(rub(sr, own, 0.09, 2600, 0.8, push(0.09, 1), 300, 0.8), at + 0.1, 0.1 * force)
        // a hem swings with every step
        put(rub(sr, own, 0.34, 3300, 0.7, push(0.34, 1), 70, 0.5), at + 0.05, 0.055 * near)
      }
    }
  })
  return soft(svf(out, sr, 'low', 4200), 2)
}

export const lifePeople: Sfx1Module[] = [
  sound(
    'people',
    'hair-brushed',
    'Hair being brushed',
    1,
    ['hair', 'brush', 'comb', 'bathroom', 'salon'],
    hairBrushed,
  ),
  sound(
    'people',
    'stomach-rumble',
    'Stomach rumble',
    1.2,
    ['stomach', 'hungry', 'gurgle', 'belly', 'growl'],
    stomachRumble,
  ),
  sound(
    'people',
    'tooth-brushing-loop',
    'Brushing teeth',
    4,
    ['teeth', 'toothbrush', 'bathroom', 'morning', 'brush'],
    toothBrushing,
  ),
  sound(
    'people',
    'breath-out',
    'Breath out',
    1.4,
    ['exhale', 'breathe', 'sigh', 'calm', 'air'],
    breathOut,
  ),
  sound(
    'people',
    'hands-lathering-loop',
    'Soaping hands',
    4,
    ['soap', 'wash', 'hands', 'foam', 'bathroom'],
    lathering,
  ),
  sound(
    'people',
    'grass-steps',
    'Steps in tall grass',
    2.6,
    ['grass', 'meadow', 'walk', 'footsteps', 'summer'],
    grassSteps,
  ),
  sound(
    'people',
    'march-cobbles-loop',
    'Group walking on stone',
    6,
    ['footsteps', 'march', 'crowd', 'street', 'boots', 'cobbles'],
    groupOnCobbles,
  ),
]
