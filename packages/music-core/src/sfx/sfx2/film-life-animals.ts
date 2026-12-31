// SPDX-License-Identifier: Apache-2.0
/** Dogs and horses without a voice: noses, coats, hooves and paws. */
import { buffer, lowpass, mix, shape, svf } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Module, Sfx1Recipe } from '../sfx1/types'
import { breathNoise, line, outdoors } from './animals-kit'
import { grain, rub, scatter, speck, step } from './film-life-kit'
import {
  between,
  bubble,
  burst,
  cycle,
  fork,
  push,
  ramp,
  soft,
  sound,
  struck,
  TAU,
  thump,
  type Mode,
} from './kit'

const sniffing: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  for (const [at, k, gain] of [
    [0.004, 1, 0.9],
    [0.272, 1.06, 1],
    [0.54, 0.97, 0.95],
  ] as const) {
    // in: air torn at two small wet holes, shut off suddenly
    const long = 0.13
    const nose = breathNoise(
      sr,
      own,
      long,
      [
        [line([0, 1500 * k, long, 2100 * k]), 700, 0.8],
        [3400 * k, 1100, 1],
        [6200 * k, 2000, 0.6],
      ],
      line([0, 0, 0.018, 0.75, 0.07, 1, 0.11, 0.7, long, 0]),
    )
    mix(out, nose, sr, at, gain)
    // a short puff out, lower
    const puff = breathNoise(
      sr,
      own,
      0.07,
      [
        [900 * k, 500, 1],
        [2300, 1200, 0.4],
      ],
      push(0.07),
    )
    mix(out, puff, sr, at + long + 0.012, gain * 0.32)
    for (let i = 0; i < 4; i++)
      mix(out, bubble(sr, between(own, 1400, 2900), 0.0025), sr, at + between(own, 0.01, 0.1), 0.22)
  }
  return out
}

const shaking: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  let at = 0.004
  for (let k = 0; at < seconds - 0.12; k++) {
    const u = at / seconds
    const gain = (k ? 1 : 0.8) * (1 - 0.65 * ramp(u, 0.6, 1)) * between(own, 0.85, 1)
    // an ear flies round and slaps the head, the loose skin after it
    const slap = burst(sr, own, between(own, 620, 780), 1.1, 0.002, 0.011)
    mix(slap, burst(sr, own, between(own, 1900, 2500), 0.9, 0.001, 0.005), sr, 0, 0.5)
    mix(out, slap, sr, at, gain)
    mix(out, thump(sr, 210, 130, 0.003, 0.018), sr, at, gain * 0.45)
    // between two slaps the coat swings through the air
    const gap = 0.104 + 0.085 * ramp(u, 0.35, 1)
    const fur = rub(sr, own, gap * 1.15, k % 2 ? 2600 : 3300, 0.7, push(gap * 1.15, 1), 260, 0.7)
    mix(out, fur, sr, at + gap * 0.12, gain * 0.3)
    at += gap * between(own, 0.96, 1.04)
  }
  return soft(out, 1.6)
}

const sneeze: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const long = 0.28
  const nose = breathNoise(
    sr,
    rng,
    long,
    [
      [line([0, 1250, 0.2, 850]), 450, 0.9],
      [line([0, 3000, 0.2, 2300]), 900, 1],
      [5600, 2000, 0.6],
    ],
    line([0, 0, 0.007, 1, 0.05, 0.75, 0.13, 0.25, long, 0]),
  )
  // the wet edges of the nostrils flutter in the blast
  shape(nose, sr, (t) => 1 - 0.6 * ramp(t, 0.03, 0.07) * (0.5 + 0.5 * Math.sin(TAU * 62 * t)) ** 2)
  mix(out, nose, sr, 0.003)
  mix(out, thump(sr, 260, 150, 0.003, 0.02), sr, 0.003, 0.35)
  const spray = (t: number) => 70 * (1 - t / long)
  scatter(rng, 0.03, long, 70, spray, (t, r) =>
    mix(out, speck(sr, r, between(r, 3000, 6500), 2, 0.002), sr, t, 0.14),
  )
  return soft(out, 1.4)
}

const snort: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const long = 0.88
  const air = breathNoise(
    sr,
    rng,
    long,
    [
      [430, 260, 1],
      [line([0, 1150, long, 850]), 500, 0.8],
      [2500, 1100, 0.45],
      [5000, 2200, 0.18],
    ],
    line([0, 0, 0.03, 0.75, 0.16, 1, 0.45, 0.55, long, 0]),
  )
  // big loose lips and nostrils flap, slower as the air runs out
  const pace = grain(rng, long, 16, 0.22)
  let phase = 0
  shape(air, sr, (t) => {
    phase = (phase + ((27 - (12 * t) / long) * pace(t)) / sr) % 1
    const flap = Math.min(1, phase / 0.12) * Math.exp(-3.2 * Math.max(0, phase - 0.12))
    return 0.22 + 0.95 * flap
  })
  mix(out, air, sr, 0.002)
  return lowpass(out, sr, 6500)
}

/** the leg's weight, the hollow of a hoof over stone, and the shoe's edge */
const HOOF: Mode[] = [
  [235, 0.5, 0.014],
  [690, 1, 0.017],
  [1180, 0.75, 0.011],
  [1960, 0.4, 0.007],
  [3150, 0.28, 0.006],
]
/** the four feet of a walk, one side and then the other: pitch, strength */
const FEET = [
  [0.92, 0.85],
  [1.12, 1],
  [0.97, 0.9],
  [1.07, 0.95],
] as const

const walkCobbles: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  for (let k = 0; k < 13; k++) {
    const [pitch, gain] = FEET[k % 4]!
    const at = 0.004 + k * 0.275 + (k ? between(own, -0.006, 0.006) : 0)
    const beat = step(sr, own, HOOF, 0.0006, pitch * between(own, 0.97, 1.03), [2400, 0.006, 0.35])
    mix(out, beat, sr, at, gain * between(own, 0.9, 1))
    // the toe leaves the stone
    mix(out, speck(sr, own, 2900, 1, 0.009), sr, at + 0.105, 0.06)
  }
  // behind a wall: what comes over it has lost its edge
  return outdoors(soft(svf(out, sr, 'low', 2900), 2.4), sr, rng, 0.25, 0.3)
}

/** what a ceiling passes on of a hoof on the roof above it */
const CEILING: Mode[] = [
  [128, 0.8, 0.045],
  [262, 1, 0.04],
  [430, 0.85, 0.028],
  [705, 0.6, 0.018],
  [1090, 0.35, 0.011],
]
const TILE: Mode[] = [
  [1420, 1, 0.01],
  [2230, 0.6, 0.007],
]

const hoovesOnRoof: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  for (const [k, at] of [0.004, 0.15, 0.46, 0.605, 0.92, 1.065].entries()) {
    const beat = step(sr, own, CEILING, 0.0015, k % 2 ? 1.17 : 0.97, [900, 0.006, 0.25])
    mix(out, beat, sr, at, k % 2 ? 0.85 : 1)
    // the tile under it knocks against its neighbour
    mix(out, struck(sr, TILE, 0.0004, between(own, 0.92, 1.1)), sr, at + 0.021, 0.12)
  }
  return soft(svf(out, sr, 'low', 1900), 1.5)
}

const RINGS: Mode[] = [
  [3650, 1, 0.022],
  [5480, 0.8, 0.018],
  [7900, 0.4, 0.01],
]

const sledDogs: Sfx1Recipe = (sr, rng, seconds) => {
  const out = cycle(sr, rng, seconds, { f: 2300, q: 0.45, gain: 0.02 }, 0.3, 0, (put) => {
    const own = fork(rng)
    // six trots of whole strides, so that every dog comes round to its own first step
    for (let dog = 0; dog < 6; dog++) {
      const strides = 15 + (dog % 3)
      const start = own.next() * (seconds / strides)
      // the nearest leads: six equally strong trots are only rustling
      const near = 0.68 ** dog
      const weight = between(own, 0.9, 1.15)
      for (let k = 0; k < strides * 2; k++) {
        // a diagonal pair of paws: a pat, and the packed snow giving way under it
        const at = start + ((k + between(own, 0, 0.1)) * seconds) / (strides * 2)
        const force = near * between(own, 0.75, 1)
        put(burst(sr, own, 330 * weight, 1, 0.003, 0.014), at, 0.8 * force)
        const snow = rub(sr, own, 0.055, 1500 * weight, 1, push(0.055, 1), 420, 0.9)
        put(snow, at + 0.006, 0.5 * force)
      }
      if (dog > 2) continue
      // open mouths, one breath to a stride
      for (let k = 0; k < strides; k++) {
        const pant = breathNoise(
          sr,
          own,
          0.13,
          [
            [1050, 500, 1],
            [2500, 1000, 0.6],
          ],
          push(0.13, 1.2),
        )
        put(pant, start + ((k + 0.3) * seconds) / strides, 0.4 * near)
      }
    }
    // rings and snap hooks on the lines
    scatter(
      own,
      0,
      seconds,
      15,
      () => 15,
      (t, r) =>
        put(struck(sr, RINGS, 0.0002, between(r, 0.86, 1.16)), t, 0.07 + 0.18 * r.next() ** 2),
    )
  })
  // two runners behind, their hiss a little uneven with the snow
  const long = seconds + LOOP_FADE
  const runners = rub(sr, rng, long, 3900, 0.7, () => 0.035, 9, 0.35)
  return soft(mix(out, seamless(runners, sr, seconds), sr), 1.5)
}

export const lifeAnimals: Sfx1Module[] = [
  sound(
    'animals',
    'dog-sniffing',
    'Dog sniffing',
    0.8,
    ['dog', 'sniff', 'nose', 'smell', 'pet'],
    sniffing,
  ),
  sound(
    'animals',
    'dog-shakes-itself',
    'Dog shakes itself',
    1.6,
    ['dog', 'shake', 'wet', 'fur', 'ears', 'coat'],
    shaking,
  ),
  sound(
    'animals',
    'dog-sneeze',
    'Dog sneeze',
    0.4,
    ['dog', 'sneeze', 'nose', 'snort', 'pet'],
    sneeze,
  ),
  sound(
    'animals',
    'horse-snort',
    'Horse snort',
    0.9,
    ['horse', 'snort', 'blow', 'nose', 'lips'],
    snort,
  ),
  sound(
    'animals',
    'horse-walk-cobbles',
    'Horse walking on stone',
    3.5,
    ['horse', 'hooves', 'walk', 'cobbles', 'street'],
    walkCobbles,
  ),
  sound(
    'animals',
    'hooves-on-roof',
    'Hooves on the roof',
    1.4,
    ['horse', 'hooves', 'roof', 'steps', 'muffled'],
    hoovesOnRoof,
  ),
  sound(
    'animals',
    'sled-dogs-running-loop',
    'Sled dogs running',
    6,
    ['dog', 'sled', 'snow', 'husky', 'winter', 'team'],
    sledDogs,
  ),
]
