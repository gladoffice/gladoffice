// SPDX-License-Identifier: Apache-2.0
/** Frogs, insects, snakes and the big wild animals of land and sea. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, swell, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Recipe } from '../sfx1/types'
import { fork, TAU } from './kit'
import {
  type Points,
  line,
  wander,
  overload,
  voice,
  breathNoise,
  scaled,
  whistle,
  around,
  outdoors,
  joined,
  air,
  pulsing,
  times,
  animal,
  type Sfx2Sound,
} from './animals-kit'

// ── frogs and insects ──────────────────────────────────────────────────

/** one croaked syllable: a train of pulses through the resonance of the vocal sac */
const croak = (
  sr: number,
  rng: Random,
  length: number,
  rate: readonly [number, number],
  low: readonly [number, number],
  high: number,
): Signal =>
  voice(sr, rng, length, {
    f0: line([0, rate[0], length, rate[1]]),
    amp: line([0, 0, length * 0.35, 0.8, length * 0.8, 1, length, 0]),
    formants: [
      [line([0, low[0], length, low[1]]), low[0] * 0.16, 1],
      [high, high * 0.14, 0.75],
      [high * 1.6, high * 0.3, 0.15],
    ],
    tilt: 0.1,
    breath: 0.08,
    rough: 0.2,
  })

const frog: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const [at, k] of [
    [0, 1],
    [0.72, 1.03],
    [1.44, 0.98],
  ] as const) {
    mix(out, croak(sr, rng, 0.15, [62, 88], [900 * k, 1150 * k], 2150 * k), sr, at, 0.8)
    mix(out, croak(sr, rng, 0.17, [84, 118], [1150 * k, 1500 * k], 2600 * k), sr, at + 0.2)
  }
  return out
}

const frogsNight: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const [k, count, gain] of [
    [1, 9, 0.75],
    [1.14, 11, 0.5],
    [0.88, 8, 0.45],
    [1.25, 13, 0.3],
    [1.06, 10, 0.22],
    [0.95, 12, 0.18],
  ] as const) {
    const turn = rng.next()
    const first = croak(sr, rng, 0.13, [65 * k, 90 * k], [950 * k, 1150 * k], 2200 * k)
    const second = croak(sr, rng, 0.16, [88 * k, 115 * k], [1200 * k, 1480 * k], 2600 * k)
    for (let n = 0; n < count; n++) {
      if (rng.next() < 0.15) continue
      const at = ((n + turn + 0.12 * rng.next()) / count) * seconds
      const g = gain * (0.8 + 0.2 * rng.next())
      around(out, first, sr, at, g * 0.8)
      around(out, second, sr, at + 0.17, g)
    }
  }
  // a bullfrog across the pond
  for (const at of [1.6, 2.35, 5.9]) {
    const bull = voice(sr, rng, 0.6, {
      f0: line([0, 92, 0.25, 112, 0.6, 96]),
      amp: swell(0.6, 0.8),
      formants: [
        [230, 80, 1],
        [470, 120, 0.4],
        [1250, 250, 0.25],
      ],
      tilt: 0.5,
      breath: 0.05,
      rough: 0.2,
    })
    around(out, bull, sr, at, 0.35)
  }
  const wet = outdoors(out, sr, rng, 0.5, 0.5, true)
  mix(wet, air(sr, rng, seconds, 200, 1200), sr, 0, 0.03)
  return joined(mix(wet, air(sr, rng, seconds, 4200, 5200), sr, 0, 0.035), sr, 2.62)
}

const beeBuzz: Sfx1Recipe = (sr, rng, seconds) => {
  const long = seconds + LOOP_FADE
  const out = buffer(long, sr)
  for (const [pitch, gain] of [
    [222, 1],
    [247, 0.35],
  ] as const) {
    const pace = wander(rng, 13, seconds)
    const flight = wander(rng, 7, seconds)
    const bee = voice(sr, rng, long, {
      f0: (t) => pitch * (1 + 0.05 * pace(t) + 0.03 * flight(t)),
      amp: (t) => 0.62 + 0.36 * flight(t),
      formants: [
        [260, 220, 0.5],
        [720, 500, 0.8],
        [2400, 1500, 0.5],
      ],
      tilt: 0.7,
      breath: 0.1,
      rough: 0.12,
    })
    mix(out, bee, sr, 0, gain)
  }
  return seamless(out, sr, seconds)
}

const mosquito: Sfx1Recipe = (sr, rng, seconds) => {
  const pace = wander(rng, 16, seconds)
  const near = (t: number) => 1 / (1 + ((t - 1.75) / 0.42) ** 2)
  // past the ear: the pitch drops as it goes away
  const pass = line([0, 1.02, 1.4, 1.03, 2.1, 0.96, seconds, 0.95])
  const x = tone(
    Math.round(seconds * sr),
    sr,
    (t) => 565 * pass(t) * (1 + 0.022 * pace(t)),
    (t) => (0.1 + near(t)) * (1 + 0.12 * pace(t + 0.4)) * Math.min(1, t / 0.2, (seconds - t) / 0.3),
    [0.55, 1, 0.7, 0.5, 0.32, 0.22, 0.13, 0.08, 0.05],
  )
  return svf(x, sr, 'high', 450)
}

const cicadas: Sfx1Recipe = (sr, rng, seconds) => {
  const long = seconds + LOOP_FADE
  const out = buffer(long, sr)
  // all three are at the top of a swell at 0, where the loop joins
  for (const [centre, clicks, swells, gain] of [
    [4700, 118, 2, 1],
    [5600, 143, 3, 0.75],
    [6700, 171, 1, 0.5],
  ] as const) {
    // each tymbal click rings the hollow abdomen
    const x = noise(out.length, fork(rng))
    shape(x, sr, (t) => {
      const u = (clicks * t) % 1
      const slow = 0.5 + 0.5 * Math.cos((TAU * swells * t) / seconds)
      return Math.exp(-6 * u) * (0.3 + 0.7 * slow) * (0.72 + 0.28 * Math.cos(TAU * 9 * t))
    })
    mix(out, svf(svf(x, sr, 'band', centre, 5), sr, 'band', centre * 1.04, 3), sr, 0, gain)
  }
  return seamless(out, sr, seconds)
}

const snakeHiss: Sfx1Recipe = (sr, rng, seconds) => {
  const flow = wander(rng, 22, seconds)
  return breathNoise(
    sr,
    rng,
    seconds,
    [
      [2700, 1800, 0.35],
      [line([0, 5200, 0.5, 7000, 2, 6000]), 3200, 1],
      [8800, 3000, 0.6],
    ],
    times(line([0, 0, 0.12, 0.8, 0.6, 1, 1.3, 0.55, seconds, 0]), (t) => 1 + 0.12 * flow(t)),
  )
}

const rattlesnake: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const loud = line([0, 0.25, 0.35, 0.9, 1.5, 1, 2.1, 0.8, seconds, 0.05])
  const rate = line([0, 42, 0.4, 64, 2, 60, seconds, 44])
  // the tail swings about 60 times a second; at each swing several loose segments knock
  for (let at = 0; at < seconds - 0.02; at += (0.94 + 0.12 * rng.next()) / rate(at))
    for (let k = 0; k < 3; k++) {
      const f = 5200 + 3600 * rng.next()
      const knock = breathNoise(sr, rng, 0.012, [[f, 2200, 1]], hit(0.0003, 0.0016))
      mix(out, knock, sr, at + 0.005 * rng.next(), loud(at) * (0.4 + 0.6 * rng.next()))
    }
  return out
}

// ── wild ───────────────────────────────────────────────────────────────

const wolfHowl: Sfx1Recipe = (sr, rng, seconds) => {
  const sway = wander(rng, 11, seconds)
  const f = line([0, 290, 0.3, 400, 0.55, 590, 1.6, 560, 2.3, 530, 2.85, 360])
  const howl = voice(sr, rng, seconds, {
    f0: (t) => f(t) * (1 + 0.012 * sway(t)),
    amp: line([0, 0, 0.3, 0.55, 0.8, 1, 2, 0.85, 2.9, 0]),
    formants: [
      [line([0, 420, 0.6, 620, 2.9, 480]), 260, 1],
      [1250, 300, 0.4],
      [2300, 400, 0.12],
    ],
    tilt: 1.25,
    breath: 0.06,
    rough: 0.05,
  })
  return outdoors(howl, sr, rng, 0.9, 0.6)
}

const lionRoar: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const roar = (length: number, pitch: number) =>
    voice(sr, rng, length, {
      f0: line([
        0,
        pitch * 0.55,
        length * 0.3,
        pitch,
        length * 0.65,
        pitch * 0.92,
        length,
        pitch * 0.45,
      ]),
      amp: times(
        line([0, 0, length * 0.25, 0.8, length * 0.5, 1, length * 0.75, 0.6, length, 0]),
        pulsing(24, 0.35),
      ),
      formants: [
        [line([0, 240, length * 0.4, 470, length, 260]), 130, 1],
        [line([0, 700, length * 0.4, 960, length, 720]), 200, 0.7],
        [1550, 280, 0.4],
        [2300, 400, 0.22],
        [3300, 600, 0.1],
      ],
      tilt: 0.6,
      breath: 0.9,
      rough: 1,
      sub: 0.5,
    })
  mix(out, roar(1.9, 190), sr)
  mix(out, roar(0.55, 140), sr, 2, 0.6)
  mix(out, roar(0.5, 125), sr, 2.7, 0.45)
  return outdoors(overload(out, 1.8), sr, rng, 0.4, 0.25)
}

const elephant: Sfx1Recipe = (sr, rng, seconds) => {
  const sway = wander(rng, 20, seconds)
  const f = line([0, 330, 0.06, 470, 0.35, 590, 0.75, 540, 1.1, 430, seconds, 290])
  const torn = line([0.3, 0, 0.5, 1])
  const x = voice(sr, rng, seconds, {
    f0: (t) => f(t) * (1 + 0.03 * sway(t)),
    // a hard start; then the air in the trunk flutters
    amp: times(
      line([0, 0, 0.02, 0.85, 0.3, 1, 0.8, 0.85, 1.2, 0.35, seconds, 0]),
      (t) => 1 - 0.65 * torn(t) * (0.5 + 0.5 * Math.cos(TAU * 27 * t)),
    ),
    // blown through the trunk: brassy, its upper harmonics as strong as the first
    formants: [
      [650, 300, 0.8],
      [line([0, 1200, 0.5, 1750, 1.6, 1300]), 420, 1],
      [2900, 600, 0.8],
      [4500, 900, 0.45],
    ],
    tilt: 0.25,
    breath: 0.45,
    rough: 1,
    sub: 0.5,
  })
  return outdoors(x, sr, rng, 0.35, 0.2)
}

const monkey: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const calls = [
    [0, 0.2, 330, 0, 0.13],
    [0.33, 0.18, 365, 0, 0.11],
    [0.62, 0.17, 405, 0.15, 0.09],
    [0.88, 0.15, 470, 0.4, 0.07],
    [1.1, 0.15, 620, 1, 0.05],
    [1.3, 0.14, 740, 1, 0.04],
    [1.48, 0.17, 780, 1, 0.05],
    [1.7, 0.3, 860, 1, 0.1],
  ] as const
  // from a round "oo" to an open "ah", faster and faster, with the breath drawn in between
  for (const [k, [at, length, pitch, open, gap]] of calls.entries()) {
    // the last two break upwards into a scream
    const peak = k > 5 ? 1.55 : 1.12
    const call = voice(sr, rng, length, {
      f0: line([0, pitch * 0.82, length * 0.45, pitch * peak, length, pitch * (peak - 0.27)]),
      amp: swell(length, 0.7),
      formants: [
        [430 + 620 * open, 160 + 100 * open, 1],
        [950 + 850 * open, 220, 0.35 + 0.35 * open],
        [2900, 400, 0.08 + 0.3 * open],
        [4200, 600, 0.2 * open],
      ],
      tilt: 1.3 - 0.6 * open,
      breath: 0.12 + 0.1 * open,
      rough: 0.1 + 0.3 * open,
    })
    mix(out, call, sr, at, 0.6 + 0.4 * open)
    const gasp = breathNoise(
      sr,
      rng,
      gap,
      [
        [900 + 400 * open, 400, 1],
        [2200, 700, 0.6],
      ],
      swell(gap),
    )
    mix(out, gasp, sr, at + length, 0.12 + 0.05 * open)
  }
  return out
}

const dolphin: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const call = (at: number, points: Points, gain: number) =>
    mix(out, whistle(sr, scaled(points, 1, 0.85), [1, 0.12], 0.9), sr, at, gain)
  call(0, [0, 4600, 0.12, 7600, 0.24, 8600, 0.36, 5400], 0.8)
  call(0.36, [0, 4800, 0.13, 7900, 0.25, 8900, 0.4, 5200], 0.9)
  // the click train closes up into a creak
  let at = 0.86
  while (at < 1.6) {
    const click = breathNoise(
      sr,
      rng,
      0.008,
      [
        [6200, 3500, 1],
        [2600, 1500, 0.5],
      ],
      hit(0.0003, 0.001),
    )
    mix(out, click, sr, at, 0.55)
    at += 1 / (35 + 230 * ((at - 0.86) / 0.74) ** 1.5)
  }
  call(1.66, [0, 5200, 0.1, 6800, 0.3, 9200, 0.42, 8200], 0.85)
  return outdoors(out, sr, rng, 0.3, 0.3)
}

const whaleSong: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const sing = (at: number, length: number, pitch: Points, tilt: number, gain: number) => {
    const f = line(pitch)
    const sway = wander(rng, Math.ceil(length * 5), length)
    const x = voice(sr, rng, length, {
      f0: (t) => f(t) * (1 + 0.02 * sway(t)),
      amp: swell(length, 0.85),
      formants: [
        [350, 350, 1],
        [900, 600, 0.7],
        [2000, 900, 0.25],
      ],
      tilt,
      breath: 0.02,
      rough: 0.1,
    })
    mix(out, x, sr, at, gain)
  }
  sing(0, 1.35, [0, 170, 0.5, 330, 0.9, 300, 1.35, 190], 1.1, 0.9)
  sing(1.2, 0.95, [0, 420, 0.45, 780, 0.7, 1350, 0.95, 1150], 1.6, 0.7)
  sing(2.1, 1, [0, 300, 0.4, 210, 1, 125], 0.8, 0.9)
  // the sea carries every note on for seconds
  const deep = outdoors(out, sr, rng, 1.3, 1.3)
  return outdoors(deep, sr, rng, 0.5, 0.7)
}

export const wildAnimals: Sfx2Sound[] = [
  animal('frog', 'Frog', 'frog', 1.85, ['ribbit', 'croak', 'pond', 'toad'], frog),
  animal(
    'frogs-loop',
    'Frogs at night',
    'frogloop',
    8,
    ['pond', 'croak', 'swamp', 'night', 'loop'],
    frogsNight,
  ),
  animal(
    'bee-loop',
    'Bee buzzing',
    'beeloop',
    6,
    ['bee', 'insect', 'buzz', 'wasp', 'loop'],
    beeBuzz,
  ),
  animal(
    'mosquito',
    'Mosquito',
    'mosquito',
    3,
    ['insect', 'buzz', 'whine', 'night', 'summer'],
    mosquito,
  ),
  animal(
    'cicadas-loop',
    'Cicadas',
    'cicadas',
    8,
    ['insects', 'summer', 'heat', 'buzz', 'loop'],
    cicadas,
  ),
  animal('snake-hiss', 'Snake hiss', 'hiss', 2, ['snake', 'hiss', 'danger', 'reptile'], snakeHiss),
  animal(
    'rattlesnake',
    'Rattlesnake',
    'rattler',
    2.6,
    ['snake', 'rattle', 'desert', 'danger', 'warning'],
    rattlesnake,
  ),
  animal(
    'wolf-howl',
    'Wolf howl',
    'wolfhowl',
    3.5,
    ['wolf', 'howl', 'night', 'moon', 'spooky'],
    wolfHowl,
  ),
  animal(
    'lion-roar',
    'Lion roar',
    'lionroar',
    3.4,
    ['lion', 'roar', 'tiger', 'savanna', 'wild'],
    lionRoar,
  ),
  animal('elephant', 'Elephant', 'elephant', 1.6, ['trumpet', 'trunk', 'safari', 'wild'], elephant),
  animal(
    'monkey',
    'Monkey',
    'monkey',
    2.15,
    ['chimpanzee', 'ape', 'jungle', 'zoo', 'funny'],
    monkey,
  ),
  animal('dolphin', 'Dolphin', 'dolphin', 2.3, ['whistle', 'click', 'sea', 'ocean'], dolphin),
  animal(
    'whale-song',
    'Whale song',
    'whale',
    3.5,
    ['whale', 'ocean', 'underwater', 'deep'],
    whaleSong,
  ),
]
