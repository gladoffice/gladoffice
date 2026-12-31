// SPDX-License-Identifier: Apache-2.0
/** Dogs, cats and the farm: pitches and formants follow published measurements of each species. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, swell, tone, type Signal } from '../dsp'
import type { Sfx1Recipe } from '../sfx1/types'
import { fork, TAU, type Curve } from './kit'
import {
  type Points,
  line,
  wander,
  type Formant,
  level,
  overload,
  throat,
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

// ── dogs and cats ──────────────────────────────────────────────────────

const dogBark: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const [at, k, gain] of [
    [0, 1, 0.9],
    [0.44, 1.06, 1],
  ] as const) {
    const bark = voice(sr, rng, 0.27, {
      f0: line([0, 170 * k, 0.05, 430 * k, 0.13, 370 * k, 0.27, 160 * k]),
      amp: line([0, 0, 0.02, 1, 0.11, 0.75, 0.18, 0.22, 0.27, 0]),
      formants: [
        [line([0, 420, 0.06, 880, 0.14, 760, 0.25, 430]), 180, 1],
        [line([0, 1150, 0.06, 1500, 0.25, 1100]), 220, 0.7],
        [2300, 280, 0.35],
        [3250, 350, 0.18],
      ],
      tilt: 0.8,
      breath: 0.45,
      rough: 0.6,
      sub: 0.2,
    })
    mix(out, bark, sr, at, gain)
  }
  return outdoors(out, sr, rng, 0.25, 0.25)
}

const smallDog: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const [at, k, gain] of [
    [0, 1, 0.9],
    [0.23, 1.05, 1],
    [0.6, 0.97, 0.95],
  ] as const) {
    const yap = voice(sr, rng, 0.13, {
      f0: line([0, 620 * k, 0.03, 1180 * k, 0.07, 1050 * k, 0.13, 560 * k]),
      amp: line([0, 0, 0.012, 1, 0.06, 0.7, 0.13, 0]),
      formants: [
        [line([0, 900, 0.035, 1500, 0.12, 900]), 300, 1],
        [2900, 420, 0.7],
        [4600, 600, 0.35],
      ],
      tilt: 0.7,
      breath: 0.35,
      rough: 0.45,
    })
    mix(out, yap, sr, at, gain)
  }
  return outdoors(out, sr, rng, 0.2, 0.2)
}

const dogGrowl: Sfx1Recipe = (sr, rng, seconds) => {
  const sway = wander(rng, 9, seconds)
  const growl = voice(sr, rng, seconds, {
    f0: (t) => 92 + 12 * Math.sin((Math.PI * t) / seconds) + 5 * sway(t),
    amp: times(
      line([0, 0, 0.25, 0.6, 1.2, 1, 1.7, 0.8, seconds, 0]),
      // the soft palate flutters under the voice
      pulsing(27, 0.6),
    ),
    formants: [
      [380, 120, 1],
      [line([0, 1050, 1.2, 1250, 2, 1100]), 170, 0.55],
      [2150, 260, 0.32],
      [3150, 350, 0.18],
    ],
    tilt: 0.75,
    breath: 0.55,
    rough: 0.8,
    sub: 0.35,
  })
  return overload(growl, 2.2)
}

const puppyWhine: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const whines: [number, number, Points][] = [
    [0, 0.62, [0, 820, 0.12, 1250, 0.35, 1420, 0.62, 900]],
    [0.74, 0.3, [0, 1000, 0.12, 1380, 0.3, 1050]],
    [1.12, 0.72, [0, 900, 0.2, 1520, 0.45, 1380, 0.72, 760]],
  ]
  for (const [at, length, pitch] of whines) {
    const f = line(pitch)
    const shake = wander(rng, Math.ceil(length * 14), length)
    const whine = voice(sr, rng, length, {
      f0: (t) => f(t) * (1 + 0.025 * shake(t)),
      amp: swell(length, 0.8),
      formants: [
        [1200, 500, 1],
        [2700, 600, 0.3],
        [4300, 700, 0.12],
      ],
      tilt: 1.5,
      breath: 0.05,
      rough: 0.05,
    })
    mix(out, whine, sr, at)
  }
  return out
}

/** the mouth of a "meow": closed, wide, round, closed */
const meow = (
  sr: number,
  rng: Random,
  length: number,
  pitch: Points,
  size: number,
  breath: number,
): Signal => {
  const at = (points: Points) => line(scaled(points, length, size))
  return voice(sr, rng, length, {
    f0: line(scaled(pitch, length, 1)),
    amp: line([
      0,
      0,
      0.09 * length,
      0.3,
      0.25 * length,
      0.9,
      0.55 * length,
      1,
      0.8 * length,
      0.5,
      length,
      0,
    ]),
    formants: [
      [at([0, 480, 0.14, 600, 0.42, 1350, 0.65, 1150, 1, 620]), 170 * size ** 3, 1],
      [at([0, 2000, 0.22, 2700, 0.5, 2100, 1, 1250]), 260 * size ** 2, 0.75],
      [at([0, 3500, 0.3, 4100, 1, 3400]), 400 * size, 0.3],
      [5600 * size, 600, 0.12],
    ],
    tilt: 0.85,
    breath,
    rough: 0.12,
  })
}

const catMeow: Sfx1Recipe = (sr, rng, seconds) =>
  meow(sr, rng, seconds, [0, 430, 0.2, 610, 0.45, 660, 0.75, 560, 1, 400], 1, 0.1)

const kitten: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  mix(out, meow(sr, rng, 0.42, [0, 950, 0.3, 1330, 0.6, 1240, 1, 880], 1.4, 0.07), sr)
  mix(out, meow(sr, rng, 0.5, [0, 1000, 0.25, 1480, 0.6, 1320, 1, 800], 1.4, 0.07), sr, 0.6)
  return out
}

const catPurr: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  // breathing out is the longer, louder and slightly faster half
  for (let breath = 0; breath < 4; breath++) {
    for (const [from, length, rate, gain, bright] of [
      [0, 1.14, 26.5, 1, 1],
      [1.17, 0.8, 23.5, 0.72, 1.35],
    ] as const) {
      const count = Math.round(length * rate)
      for (let k = 0; k < count; k++) {
        const u = (k + 0.5) / count
        const pulse = level(
          throat(
            shape(
              noise(Math.round(0.075 * sr), fork(rng)),
              sr,
              hit(0.003, 0.007 + 0.002 * rng.next()),
            ),
            sr,
            [
              [150, 90, 1.6],
              [330 * bright, 150, 1],
              [820 * bright, 300, 0.5],
              [2300, 900, 0.16],
            ],
          ),
        )
        const soft = 0.3 + 0.7 * Math.sin(Math.PI * u) ** 0.6
        around(
          out,
          pulse,
          sr,
          breath * 2 + from + (k + 0.08 * rng.next()) / rate,
          gain * soft * (0.75 + 0.25 * rng.next()),
        )
      }
    }
  }
  const hush = air(sr, rng, seconds, 500, 3000)
  for (let i = 0; i < out.length; i++) {
    const t = i / sr / 2
    hush[i] = hush[i]! * (0.6 + 0.4 * Math.cos(TAU * (t - 0.28)))
  }
  return joined(mix(out, hush, sr, 0, 0.07), sr, 0.76)
}

const dogPanting: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const step = 0.216
  for (let k = 0; k * step + 0.2 < seconds; k++) {
    const g = 0.85 + 0.15 * rng.next()
    const shift = 1 + 0.05 * (rng.next() - 0.5)
    const outward = breathNoise(
      sr,
      rng,
      0.125,
      [
        [780 * shift, 300, 1],
        [1650 * shift, 420, 0.8],
        [2900, 700, 0.45],
        [5200, 1600, 0.2],
      ],
      swell(0.125, 0.6),
    )
    const inward = breathNoise(
      sr,
      rng,
      0.1,
      [
        [1250 * shift, 450, 0.7],
        [2500, 700, 1],
        [4600, 1500, 0.5],
      ],
      swell(0.1, 0.9),
    )
    mix(out, outward, sr, k * step, g)
    mix(out, inward, sr, k * step + 0.112, 0.42 * g)
  }
  return out
}

const petDrinking: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (let k = 0; k * 0.29 + 0.25 < seconds; k++) {
    const at = 0.005 + k * 0.29 + 0.02 * rng.next()
    const slap = breathNoise(
      sr,
      rng,
      0.07,
      [
        [900 + 300 * rng.next(), 500, 1],
        [2600, 1200, 0.5],
      ],
      hit(0.004, 0.011),
    )
    mix(out, slap, sr, at, 0.55)
    // the tongue pulls a column of water up; it closes as bubbles, each ringing upwards
    const bubbles = 3 + Math.floor(3 * rng.next())
    for (let b = 0; b < bubbles; b++) {
      const f = 480 * 3.2 ** rng.next()
      const length = 0.05
      const ring = tone(
        Math.round(length * sr),
        sr,
        (t) => f * (1 + 5 * t),
        hit(0.002, 0.004 + 5 / f),
      )
      mix(out, ring, sr, at + 0.012 + 0.09 * rng.next(), 0.35 + 0.5 * rng.next())
    }
  }
  return out
}

// ── farm ───────────────────────────────────────────────────────────────

const cowMoo: Sfx1Recipe = (sr, rng, seconds) => {
  const sway = wander(rng, 12, seconds)
  const f = line([0, 88, 0.45, 112, 1, 152, 1.6, 148, seconds, 98])
  return voice(sr, rng, seconds, {
    f0: (t) => f(t) * (1 + 0.012 * sway(t)),
    amp: line([0, 0, 0.2, 0.35, 0.7, 0.6, 1.1, 1, 1.7, 0.85, seconds, 0]),
    formants: [
      [line([0, 230, 0.6, 250, 1.1, 480, 1.7, 430, 2.3, 270]), 70, 1],
      [line([0, 640, 0.6, 660, 1.1, 980, 1.7, 860, 2.3, 680]), 110, 0.6],
      [1500, 180, 0.22],
      [2150, 250, 0.14],
      [2900, 300, 0.07],
    ],
    tilt: 0.9,
    breath: 0.12,
    rough: 0.22,
    sub: 0.08,
  })
}

const sheep: Sfx1Recipe = (sr, rng, seconds) => {
  const f = line([0, 190, 0.12, 232, 0.6, 215, seconds, 165])
  const shake = line([0, 0, 0.2, 1])
  return voice(sr, rng, seconds, {
    f0: (t) => f(t) * (1 + 0.07 * shake(t) * Math.sin(TAU * 8.2 * t)),
    amp: times(
      line([0, 0, 0.07, 0.8, 0.3, 1, 0.75, 0.7, seconds, 0]),
      (t) => 1 - 0.65 * shake(t) * (0.5 + 0.5 * Math.cos(TAU * 8.2 * t)),
    ),
    formants: [
      [line([0, 420, 0.12, 780, 1, 690]), 130, 1],
      [line([0, 1250, 0.12, 1600, 1, 1480]), 180, 0.65],
      [2550, 260, 0.4],
      [3500, 350, 0.2],
    ],
    tilt: 0.7,
    breath: 0.15,
    rough: 0.2,
  })
}

const goat: Sfx1Recipe = (sr, rng, seconds) => {
  const f = line([0, 290, 0.15, 390, 0.6, 360, seconds, 270])
  const gate = line([0, 0, 0.22, 0, 0.36, 1])
  return voice(sr, rng, seconds, {
    f0: (t) => f(t) * (1 + 0.09 * gate(t) * Math.sin(TAU * 11.5 * t)),
    // the goat's bleat is chopped into pulses, where the sheep's only trembles
    amp: times(
      line([0, 0, 0.05, 0.6, 0.2, 1, 0.8, 0.8, seconds, 0]),
      (t) => 1 - 0.88 * gate(t) * (0.5 + 0.5 * Math.cos(TAU * 11.5 * t)),
    ),
    formants: [
      [line([0, 400, 0.18, 700]), 140, 0.8],
      [line([0, 1500, 0.18, 2050]), 200, 1],
      [3000, 280, 0.6],
      [4100, 400, 0.3],
    ],
    tilt: 0.6,
    breath: 0.12,
    rough: 0.2,
  })
}

const pigGrunt: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const [at, length, pitch, gain] of [
    [0, 0.2, 78, 0.8],
    [0.34, 0.17, 88, 0.9],
    [0.64, 0.3, 82, 1],
  ] as const) {
    const grunt = voice(sr, rng, length, {
      f0: line([0, pitch * 0.8, length * 0.4, pitch * 1.25, length, pitch * 0.75]),
      amp: line([0, 0, 0.03, 1, length * 0.6, 0.7, length, 0]),
      formants: [
        [line([0, 320, length * 0.5, 470, length, 340]), 120, 1],
        [1050, 200, 0.65],
        [1900, 280, 0.4],
        [2900, 400, 0.2],
      ],
      tilt: 0.55,
      breath: 0.9,
      rough: 0.7,
      sub: 0.3,
    })
    mix(out, grunt, sr, at, gain)
  }
  // the snort: air drawn in through a fluttering snout
  const snort = breathNoise(
    sr,
    rng,
    0.34,
    [
      [620, 180, 1],
      [1450, 260, 0.9],
      [2500, 500, 0.5],
    ],
    times(swell(0.34, 1.3), pulsing(38, 0.85)),
  )
  return overload(mix(out, snort, sr, 1.02, 0.7), 2.2)
}

const horseNeigh: Sfx1Recipe = (sr, rng, seconds) => {
  const mouth: Formant[] = [
    [line([0, 650, 0.4, 1150, 1.3, 950, 2.2, 520]), 300, 1],
    [line([0, 1700, 0.4, 2200, 2.2, 1500]), 400, 0.7],
    [3300, 500, 0.4],
    [4500, 700, 0.2],
  ]
  // the whinny holds two voices: a whistle in the larynx, and the folds near 200 Hz, which
  // stay under it until it gives out
  const f = line([0, 750, 0.14, 1300, 0.45, 1650, 0.9, 1450, 1.4, 1000, 1.8, 640])
  const tremble = line([0, 0, 0.35, 0.15, 0.9, 1])
  // the trembling slows from 12 to 7 times a second
  const turn: Curve = (t) => TAU * (12 * t - 1.25 * t * t)
  const chop: Curve = (t) => 1 - 0.75 * tremble(t) * (0.5 + 0.5 * Math.cos(turn(t)))
  const high = voice(sr, rng, seconds, {
    f0: (t) => f(t) * (1 + 0.08 * tremble(t) * Math.sin(turn(t))),
    amp: times(line([0, 0, 0.08, 0.7, 0.45, 1, 1.2, 0.75, 1.85, 0]), chop),
    formants: mouth,
    tilt: 1.1,
    breath: 0.12,
    rough: 0.12,
  })
  const low = voice(sr, rng, seconds, {
    f0: line([0, 170, 0.4, 250, 1.2, 215, 2, 120]),
    amp: times(line([0, 0, 0.1, 0.35, 1.3, 0.35, 1.6, 1, 1.85, 0.6, 2, 0]), chop),
    formants: mouth,
    tilt: 0.7,
    breath: 0.4,
    rough: 0.4,
  })
  const snort = breathNoise(
    sr,
    rng,
    0.32,
    [
      [480, 200, 1],
      [1300, 400, 0.7],
      [2700, 900, 0.4],
    ],
    times(line([0, 0, 0.05, 1, 0.16, 0.7, 0.32, 0]), pulsing(25, 0.85)),
  )
  return mix(mix(high, low, sr, 0, 0.8), snort, sr, 1.87, 0.55)
}

const horseGallop: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const strides = 10
  // four hooves close together, then the moment when none touches the ground
  const hooves = [
    [0, 0.65, 1.1],
    [0.17, 0.8, 0.95],
    [0.36, 0.85, 1.05],
    [0.53, 1, 0.88],
  ] as const
  for (let k = 0; k < strides; k++)
    for (const [beat, gain, size] of hooves) {
      const f = size * (0.96 + 0.08 * rng.next())
      const thud = partials(0.2, sr, 88 * f, [
        [1, 1, 0.035],
        [1.75, 0.6, 0.022],
        [2.9, 0.35, 0.014],
      ])
      const earth = breathNoise(
        sr,
        rng,
        0.16,
        [
          [260 * f, 160, 1],
          [700 * f, 450, 0.55],
          [2200, 1500, 0.22],
        ],
        hit(0.003, 0.02),
      )
      mix(thud, earth, sr, 0, 1.6)
      around(
        out,
        thud,
        sr,
        ((k + beat + 0.012 * rng.next()) / strides) * seconds,
        gain * (0.88 + 0.12 * rng.next()),
      )
    }
  return joined(mix(out, air(sr, rng, seconds, 300, 2500), sr, 0, 0.02), sr, 1.64)
}

const rooster: Sfx1Recipe = (sr, rng, seconds) =>
  outdoors(
    voice(sr, rng, seconds, {
      f0: line([
        0, 430, 0.08, 560, 0.19, 520, 0.27, 640, 0.38, 700, 0.48, 700, 0.62, 890, 0.86, 820, 0.95,
        700, 1.15, 940, 1.6, 870, 2, 660, 2.25, 480,
      ]),
      amp: line([
        0, 0, 0.03, 0.7, 0.15, 0.6, 0.22, 0.03, 0.28, 0.75, 0.38, 0.6, 0.44, 0.03, 0.5, 0.85, 0.8,
        0.8, 0.91, 0.05, 1, 0.9, 1.2, 1, 1.7, 0.75, 2.25, 0,
      ]),
      formants: [
        [line([0, 850, 0.6, 1150, 0.95, 900, 1.2, 1250, 2.2, 850]), 320, 1],
        [2250, 420, 0.8],
        [3500, 550, 0.45],
        [5000, 800, 0.2],
      ],
      tilt: 0.6,
      breath: 0.12,
      rough: 0.22,
    }),
    sr,
    rng,
    0.35,
    0.3,
  )

const henCluck: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const beak: Formant[] = [
    [850, 260, 1],
    [1800, 350, 0.7],
    [3100, 500, 0.35],
  ]
  for (const [at, k] of [
    [0, 1],
    [0.25, 0.94],
    [0.46, 1.04],
    [0.65, 1.1],
  ] as const) {
    const cluck = voice(sr, rng, 0.075, {
      f0: line([0, 480 * k, 0.075, 270 * k]),
      amp: hit(0.008, 0.02),
      formants: beak,
      tilt: 0.6,
      breath: 0.35,
      rough: 0.35,
    })
    mix(out, cluck, sr, at, 0.75)
  }
  const cackle = voice(sr, rng, 0.46, {
    f0: line([0, 420, 0.07, 560, 0.17, 960, 0.3, 880, 0.46, 520]),
    amp: line([0, 0, 0.02, 0.55, 0.08, 0.45, 0.16, 1, 0.3, 0.8, 0.46, 0]),
    formants: [
      [line([0, 800, 0.17, 1300, 0.46, 950]), 300, 1],
      [2300, 400, 0.75],
      [3700, 600, 0.35],
    ],
    tilt: 0.6,
    breath: 0.2,
    rough: 0.35,
  })
  return mix(out, cackle, sr, 0.84)
}

const chicks: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const [bird, count, gain] of [
    [1, 14, 1],
    [1.13, 11, 0.6],
    [0.92, 9, 0.4],
  ] as const)
    for (let k = 0; k < count; k++) {
      if (rng.next() < 0.12) continue
      const f = bird * (0.97 + 0.06 * rng.next())
      const length = 0.1 + 0.035 * rng.next()
      const peep = whistle(
        sr,
        [0, 3500 * f, length * 0.25, 4500 * f, length, 2900 * f],
        [1, 0.1, 0.03],
        0.6,
      )
      around(
        out,
        peep,
        sr,
        ((k + 0.45 * rng.next()) / count) * seconds,
        gain * (0.7 + 0.3 * rng.next()),
      )
    }
  return joined(mix(out, air(sr, rng, seconds, 400, 5000), sr, 0, 0.02), sr, 1.02)
}

const duckQuack: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  // the female mallard's series: the first is the loudest, then each shorter and softer
  const quacks = [
    [0, 0.25, 0.85],
    [0.31, 0.21, 1],
    [0.58, 0.18, 0.8],
    [0.82, 0.16, 0.6],
    [1.04, 0.14, 0.42],
  ] as const
  for (const [at, length, gain] of quacks) {
    const quack = voice(sr, rng, length, {
      f0: line([0, 215, length * 0.3, 262, length, 205]),
      amp: line([0, 0, 0.018, 1, length * 0.55, 0.75, length, 0]),
      formants: [
        [line([0, 950, length * 0.3, 1450, length, 1080]), 170, 1],
        [line([0, 2100, length * 0.3, 2650, length, 2300]), 240, 0.85],
        [3900, 400, 0.4],
        [560, 200, 0.2],
      ],
      tilt: 0.3,
      breath: 0.18,
      rough: 0.28,
    })
    mix(out, quack, sr, at, gain)
  }
  return out
}

const goose: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const [at, k, gain] of [
    [0, 1, 1],
    [0.5, 1.13, 0.7],
    [0.95, 1.02, 1],
    [1.42, 1.15, 0.65],
  ] as const) {
    const honk = voice(sr, rng, 0.36, {
      // the voice breaks from a low grunt to the honk an octave's half above
      f0: line([0, 310 * k, 0.085, 340 * k, 0.105, 520 * k, 0.26, 500 * k, 0.36, 390 * k]),
      amp: line([0, 0, 0.02, 0.45, 0.08, 0.4, 0.12, 1, 0.25, 0.8, 0.36, 0]),
      formants: [
        [line([0, 700, 0.12, 1080, 0.36, 850]), 220, 1],
        [2050, 320, 0.75],
        [3300, 500, 0.35],
      ],
      tilt: 0.45,
      breath: 0.15,
      rough: 0.25,
    })
    mix(out, honk, sr, at, gain)
  }
  return outdoors(out, sr, rng, 0.4, 0.3)
}

export const homeAnimals: Sfx2Sound[] = [
  animal('dog-bark', 'Dog bark', 'dogbark', 0.9, ['dog', 'bark', 'woof', 'pet', 'guard'], dogBark),
  animal(
    'small-dog',
    'Small dog',
    'smalldog',
    0.85,
    ['dog', 'yap', 'bark', 'puppy', 'pet'],
    smallDog,
  ),
  animal(
    'dog-growl',
    'Dog growl',
    'doggrowl',
    2,
    ['dog', 'growl', 'angry', 'threat', 'snarl'],
    dogGrowl,
  ),
  animal(
    'puppy-whine',
    'Puppy whine',
    'whine',
    1.85,
    ['dog', 'puppy', 'whimper', 'sad', 'pet'],
    puppyWhine,
  ),
  animal(
    'dog-panting',
    'Dog panting',
    'panting',
    2.6,
    ['dog', 'breath', 'tired', 'happy', 'pet'],
    dogPanting,
  ),
  animal('cat-meow', 'Cat meow', 'meow', 0.85, ['cat', 'meow', 'pet', 'kitty'], catMeow),
  animal('kitten', 'Kitten', 'kitten', 1.1, ['cat', 'mew', 'baby', 'cute', 'pet'], kitten),
  animal(
    'cat-purr-loop',
    'Cat purring',
    'purrloop',
    8,
    ['cat', 'purr', 'content', 'pet', 'loop'],
    catPurr,
  ),
  animal(
    'pet-drinking',
    'Pet drinking',
    'lapping',
    2.7,
    ['lap', 'water', 'drink', 'dog', 'cat'],
    petDrinking,
  ),
  animal('cow-moo', 'Cow', 'cowmoo', 2.3, ['cow', 'moo', 'farm', 'cattle'], cowMoo),
  animal('sheep', 'Sheep', 'sheep', 1.05, ['baa', 'bleat', 'lamb', 'farm'], sheep),
  animal('goat', 'Goat', 'goat', 1.15, ['bleat', 'meh', 'farm', 'kid'], goat),
  animal('pig-grunt', 'Pig', 'pig', 1.4, ['oink', 'grunt', 'snort', 'farm'], pigGrunt),
  animal(
    'horse-neigh',
    'Horse neigh',
    'neigh',
    2.2,
    ['horse', 'whinny', 'pony', 'farm'],
    horseNeigh,
  ),
  animal(
    'horse-gallop-loop',
    'Horse gallop',
    'gallop',
    4.6,
    ['horse', 'hooves', 'run', 'ride', 'loop'],
    horseGallop,
  ),
  animal(
    'rooster',
    'Rooster',
    'rooster',
    2.5,
    ['cock', 'crow', 'morning', 'wake up', 'farm'],
    rooster,
  ),
  animal('hen-cluck', 'Hen', 'hen', 1.32, ['chicken', 'cluck', 'cackle', 'farm', 'egg'], henCluck),
  animal('chicks-loop', 'Chicks', 'chicks', 6, ['chicken', 'peep', 'baby', 'farm', 'loop'], chicks),
  animal('duck-quack', 'Duck', 'duck', 1.2, ['quack', 'pond', 'bird', 'farm'], duckQuack),
  animal('goose', 'Goose', 'goose', 2, ['honk', 'geese', 'bird', 'farm'], goose),
]
