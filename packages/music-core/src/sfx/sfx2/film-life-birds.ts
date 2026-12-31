// SPDX-License-Identifier: Apache-2.0
/**
 * Birds by name, and a ladybird. Pitches and times follow what is published of each: skylark
 * syllables between 2 and 6 kHz without a pause; the blackbird's low motif and high twitter; the
 * great tit's higher note at 4.5 to 5 kHz and lower one at 3.5 to 4.5; the swift's rise from 4 to
 * 6.4 kHz with a roughness of 200 Hz; the sparrow's double chirp of 0.12 s; a cockatoo's chaotic
 * voice.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, shape, svf, tone, type Signal } from '../dsp'
import type { Sfx1Module, Sfx1Recipe } from '../sfx1/types'
import { breathNoise, line, outdoors, voice, whistle, type Points } from './animals-kit'
import { between, burst, fork, hold, pick, soft, sound, struck, TAU, type Curve } from './kit'

const warble =
  (rate: number, depth: number, turn = 0): Curve =>
  (t) =>
    1 + depth * Math.sin(TAU * (rate * t + turn))

/** a note that starts and stops as quickly as a syrinx does, whatever its length */
const note = (
  sr: number,
  seconds: number,
  f: Curve,
  amps: number[] = [1, 0.05],
  edge = 0.012,
): Signal => tone(Math.round(seconds * sr), sr, f, hold(seconds, edge, edge * 1.6), amps)

/** what a lark repeats a few times before it goes on to the next: times 0 to 1, pitches × f */
const SYLLABLES: readonly Points[] = [
  [0, 1.35, 1, 0.8],
  [0, 0.8, 1, 1.3],
  [0, 0.85, 0.45, 1.25, 1, 0.9],
  [0, 1.2, 0.5, 0.85, 1, 1.2],
  [0, 1, 0.4, 1.02, 0.55, 1.35, 1, 1.3],
  [0, 1.45, 0.3, 1.05, 1, 1],
]

const skylark: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const song = fork(rng)
  let last = -1
  let at = 0.004
  while (at < seconds - 0.12) {
    let kind = Math.floor(song.next() * SYLLABLES.length)
    if (kind === last) kind = (kind + 1) % SYLLABLES.length
    last = kind
    const f = between(song, 2700, 4400)
    const long = between(song, 0.032, 0.085)
    const buzz = song.next() < 0.3 ? 0.07 : 0
    // most of it is even, a few syllables ring out
    const gain = song.next() < 0.25 ? 1 : between(song, 0.25, 0.5)
    const bend = line(SYLLABLES[kind]!)
    const trill = warble(130, buzz)
    const count = long > 0.06 ? 2 + Math.floor(song.next() * 2) : 3 + Math.floor(song.next() * 5)
    for (let k = 0; k < count && at < seconds - 0.1; k++) {
      const x = note(sr, long, (t) => f * bend(t / long) * trill(t), [1, 0.04], 0.007)
      shape(x, sr, (t) => 1 - (0.7 * t) / long)
      mix(out, x, sr, at, gain * between(song, 0.85, 1))
      at += long + between(song, 0.012, 0.022)
    }
  }
  // some way up: the air takes the top, and hardly anything comes back from the ground
  return outdoors(svf(out, sr, 'low', 6500), sr, rng, 0.35, 0.15)
}

/** start, length, then the pitch as points of 0 to 1 and Hz */
type Fluted = readonly [at: number, long: number, points: Points]

const PHRASES: readonly (readonly [from: number, notes: readonly Fluted[], twitter: number])[] = [
  [
    0.008,
    [
      [0, 0.19, [0, 1880, 0.3, 1990, 1, 1960]],
      [0.215, 0.13, [0, 2350, 1, 2290]],
      [0.37, 0.24, [0, 2020, 0.35, 1720, 1, 1740]],
      [0.64, 0.1, [0, 2180, 1, 2480]],
      [0.76, 0.21, [0, 2520, 0.4, 2230, 1, 2080]],
    ],
    1,
  ],
  [
    1.78,
    [
      [0, 0.12, [0, 2150, 1, 2210]],
      [0.145, 0.27, [0, 1690, 0.3, 1830, 1, 1800]],
      [0.445, 0.11, [0, 2600, 1, 2400]],
      [0.58, 0.16, [0, 2060, 0.5, 2240, 1, 2190]],
      [0.765, 0.25, [0, 1920, 0.4, 1650, 1, 1610]],
    ],
    1.045,
  ],
]

const blackbird: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const song = fork(rng)
  for (const [from, notes, twitter] of PHRASES) {
    for (const [at, long, points] of notes) {
      const f = line(points)
      const lilt = warble(between(song, 17, 24), 0.007, song.next())
      const x = note(sr, long, (t) => f(t / long) * lilt(t), [1, 0.07, 0.03], 0.022)
      mix(out, x, sr, from + at, between(song, 0.8, 1))
    }
    // the squeaky end: short, thin and high, no two alike
    let at = from + twitter
    for (let k = 0; k < 8; k++) {
      const long = between(song, 0.022, 0.045)
      const f = between(song, 4300, 6500)
      const bend = pick(song, [0.75, 1.2, 1.35])
      const x = note(sr, long, (t) => f * bend ** (t / long), [1, 0.1], 0.006)
      mix(out, x, sr, at, between(song, 0.12, 0.26))
      at += long + between(song, 0.008, 0.02)
    }
  }
  return outdoors(out, sr, rng, 0.5, 0.45)
}

const swifts: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  /** one bird that races by at `pass` seconds: louder as it nears, lower once it is past */
  const scream = (at: number, long: number, k: number, pass: number, gain: number) => {
    const rise = line([0, 2000, 0.09, 2900, 0.2, 3080, long, 3200])
    const far = (t: number) => (at + t - pass) / 0.42
    const near = (t: number) => 1 / (1 + far(t) ** 2)
    const doppler = (t: number) => 1 - 0.035 * (far(t) / Math.hypot(1, far(t)))
    const wobble = warble(11, 0.012, k)
    const edge = hold(long, 0.03, 0.09)
    const x = tone(
      Math.round(long * sr),
      sr,
      (t) => k * rise(t) * doppler(t) * wobble(t),
      (t) => edge(t) * near(t),
      // the second harmonic is what is heard of it
      [0.16, 1, 0.1, 0.12],
    )
    shape(x, sr, (t) => 0.6 + 0.4 * Math.sin(TAU * 205 * k * t))
    mix(out, x, sr, at, gain)
  }
  scream(0.006, 0.72, 0.97, 0.35, 0.9)
  scream(0.3, 0.8, 1.06, 0.75, 0.85)
  scream(0.72, 0.62, 0.92, 0.95, 1)
  scream(1.08, 0.66, 1.02, 1.12, 0.8)
  scream(1.28, 0.68, 0.96, 1.2, 0.8)
  return outdoors(out, sr, rng, 0.5, 0.3)
}

const magpie: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  for (let k = 0; k < 6; k++) {
    const long = between(own, 0.068, 0.078)
    const lift = between(own, 0.96, 1.05)
    const amp = line([0, 0, 0.005, 1, 0.03, 0.85, long * 0.75, 0.5, long, 0])
    // the middle of every note lies higher than its two ends
    const mouth = line([0, 2050 * lift, long * 0.45, 2900 * lift, long, 2150 * lift])
    const harsh = voice(sr, own, long, {
      f0: line([0, 830 * lift, long * 0.45, 1120 * lift, long, 820 * lift]),
      amp,
      formants: [
        [mouth, 800, 1],
        [4400, 1300, 0.55],
        [6600, 1500, 0.2],
      ],
      tilt: 0.25,
      breath: 0.9,
      rough: 1,
      sub: 0.5,
    })
    const dry = breathNoise(
      sr,
      own,
      long,
      [
        [mouth, 1300, 1],
        [4700, 1800, 0.5],
      ],
      amp,
    )
    shape(mix(harsh, dry, sr, 0, 0.9), sr, (t) => 0.55 + 0.45 * Math.sin(TAU * 155 * t))
    mix(out, harsh, sr, 0.004 + k * 0.116 + between(own, 0, 0.006), k ? between(own, 0.85, 1) : 0.8)
  }
  return outdoors(out, sr, rng, 0.35, 0.35)
}

const greatTit: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const at of [0.006, 0.425]) {
    // both are struck hard and let go
    const high = note(sr, 0.115, line([0, 4950, 0.03, 4880, 0.115, 4620]), [1, 0.05], 0.008)
    mix(out, shape(high, sr, line([0, 1, 0.03, 0.9, 0.115, 0.3])), sr, at, 0.8)
    const low = note(sr, 0.17, line([0, 3900, 0.025, 3640, 0.17, 3580]), [1, 0.08], 0.008)
    mix(out, shape(low, sr, line([0, 1, 0.02, 1, 0.06, 0.5, 0.17, 0.2])), sr, at + 0.165)
  }
  return outdoors(out, sr, rng, 0.2, 0.12)
}

const sparrow: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const own = fork(rng)
  for (const [at, k, gain] of [
    [0.004, 1, 0.9],
    [0.262, 0.93, 1],
    [0.545, 1.06, 0.9],
  ] as const) {
    // "chir-rup": an arch, and at once a second one a little lower
    const f = line([0, 2500, 0.022, 4000, 0.052, 2900, 0.066, 2450, 0.088, 3500, 0.13, 2300])
    const amp = line([0, 0, 0.006, 0.9, 0.04, 0.8, 0.06, 0.35, 0.08, 1, 0.105, 0.6, 0.13, 0])
    const dry = warble(88, 0.05, own.next())
    const x = tone(
      Math.round(0.13 * sr),
      sr,
      (t) => k * f(t) * dry(t),
      (t) => amp(t) * (0.72 + 0.28 * Math.sin(TAU * 176 * t)),
      [1, 0.42, 0.2, 0.06],
    )
    mix(out, x, sr, at, gain)
  }
  return outdoors(out, sr, rng, 0.2, 0.2)
}

const tui: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const bell = (at: number, long: number, f: number, gain: number) => {
    const bend = line([0, f * 0.985, 0.03, f, long, f * 0.995])
    const fade = line([0, 1, long * 0.3, 0.95, long, 0.45])
    // two voices of the syrinx a hair apart: the bell in the note
    for (const [k, share] of [
      [1, 1],
      [1.0012, 0.45],
    ] as const) {
      const x = note(sr, long, (t) => k * bend(t), [1, 0.16, 0.07, 0.02], 0.02)
      mix(out, shape(x, sr, fade), sr, at, share * gain)
    }
  }
  bell(0.004, 0.3, 1568, 0.9)
  bell(0.35, 0.42, 1175, 1)
  for (const [at, k, gain] of [
    [0.86, 1, 0.9],
    [0.895, 0.86, 0.6],
  ] as const) {
    const tick = struck(
      sr,
      [
        [640, 1, 0.009],
        [1480, 0.7, 0.005],
        [2900, 0.4, 0.003],
      ],
      0.0004,
      k,
    )
    mix(out, tick, sr, at, gain)
    mix(out, burst(sr, rng, 2300 * k, 1, 0.0004, 0.004), sr, at, gain * 0.5)
  }
  return outdoors(out, sr, rng, 0.4, 0.3)
}

const cockatoo: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const long = 0.46
  const squawk = voice(sr, rng, long, {
    f0: line([0, 520, 0.07, 760, 0.3, 720, long, 900]),
    amp: line([0, 0, 0.018, 0.8, 0.12, 1, 0.34, 0.85, long, 0]),
    formants: [
      [line([0, 1300, 0.1, 2000, 0.34, 1900, long, 2400]), 600, 1],
      [3300, 800, 0.8],
      [5200, 1200, 0.35],
    ],
    tilt: 0.3,
    breath: 0.4,
    rough: 1,
    sub: 0.55,
  })
  mix(out, squawk, sr, 0.002, 0.9)
  const pipe = whistle(sr, [0, 1750, 0.09, 2150, 0.2, 2700, 0.3, 2350], [1, 0.12, 0.05], 0.8)
  return mix(out, pipe, sr, 0.62, 0.42)
}

const ladybird: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  // the wing cases part: a tiny dry shell
  const shell = struck(
    sr,
    [
      [3300, 1, 0.0022],
      [5900, 0.7, 0.0014],
      [8200, 0.3, 0.001],
    ],
    0.0002,
  )
  mix(out, shell, sr, 0.003, 0.3)
  mix(out, burst(sr, rng, 5200, 1, 0.0003, 0.0015), sr, 0.003, 0.08)
  const long = seconds - 0.05
  const whir = voice(sr, rng, long, {
    f0: line([0, 74, 0.09, 92, long * 0.7, 88, long, 96]),
    amp: line([0, 0, 0.05, 0.8, 0.2, 1, long * 0.65, 0.75, long, 0]),
    formants: [
      [620, 500, 0.5],
      [1500, 900, 0.9],
      [3300, 1800, 0.8],
    ],
    tilt: 0.45,
    breath: 0.5,
    rough: 0.25,
  })
  // so small a wing moves too little air for its own 90 Hz to be heard: what is left is the flutter
  return soft(mix(out, svf(whir, sr, 'high', 480), sr, 0.045, 0.6), 1.7)
}

const bird = (
  id: string,
  label: string,
  seconds: number,
  tags: string[],
  recipe: (sr: number, rng: Random, seconds: number) => Signal,
) => sound('animals', id, label, seconds, tags, recipe)

export const lifeBirds: Sfx1Module[] = [
  bird('skylark-song', 'Skylark', 2.5, ['lark', 'bird', 'song', 'field', 'summer'], skylark),
  bird('blackbird-song', 'Blackbird', 3.4, ['bird', 'song', 'morning', 'roof', 'flute'], blackbird),
  bird('swifts-screaming', 'Swifts', 2, ['bird', 'scream', 'summer', 'evening', 'sky'], swifts),
  bird('magpie-chatter', 'Magpie', 0.8, ['bird', 'chatter', 'rattle', 'garden'], magpie),
  bird('great-tit-call', 'Great tit', 0.8, ['bird', 'song', 'spring', 'garden'], greatTit),
  bird('sparrow-chirps', 'House sparrow', 0.8, ['bird', 'chirp', 'city', 'garden'], sparrow),
  bird('tui-call', 'Tui', 1.2, ['bird', 'new zealand', 'song', 'flute', 'click'], tui),
  bird('cockatoo-squawk', 'Cockatoo', 1, ['bird', 'parrot', 'squawk', 'whistle', 'pet'], cockatoo),
  bird(
    'ladybird-flight',
    'Ladybird takes off',
    0.7,
    ['ladybug', 'beetle', 'insect', 'wings', 'fly'],
    ladybird,
  ),
]
