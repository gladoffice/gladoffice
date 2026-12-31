// SPDX-License-Identifier: Apache-2.0
/** Rain, water, ground, disasters, wind and wildlife, each from what strikes, breaks, bubbles or blows. */
import type { Random } from '../../synth/prng'
import { buffer, hit, lowpass, mix, noise, shape, svf, swell, tone, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { between, TAU, type Curve } from './kit'
import {
  STONE,
  WOOD,
  bed,
  blend,
  bubble,
  bubbles,
  drift,
  dull,
  dust,
  hall,
  knock,
  letDown,
  moving,
  puff,
  ring,
  room,
  sound,
  tame,
  through,
  whistle,
} from './places-kit'

const rainfall = (sr: number, rng: Random, seconds: number): Signal =>
  blend(
    [
      bed(sr, rng, seconds, [
        [260, 0.6, 1],
        [900, 0.5, 1],
        [3300, 0.6, 0.4],
      ]),
      0,
    ],
    [
      through(dust(sr, rng, seconds, 900, 4), sr, [
        [1150, 2, 1],
        [2600, 1.3, 1],
        [5400, 1.4, 0.6],
      ]),
      -5,
    ],
    [bubbles(sr, rng, seconds, 110, [0.8, 3]), -11],
  )

/** distant thunder: several strokes of dark noise, each later one softer */
function rolling(sr: number, rng: Random, length: number): Signal {
  const out = buffer(length, sr)
  for (let k = 0; k < 6; k++) {
    const [hz, attack, tau] = [
      between(rng, 70, 190),
      between(rng, 0.06, 0.16),
      between(rng, 0.2, 0.45),
    ]
    const at = length * 0.55 * (k / 6) ** 1.2 + 0.05 * rng.next()
    mix(out, puff(sr, rng, hz, 0.6, attack, tau), sr, at, 0.85 ** k * between(rng, 0.6, 1))
  }
  return letDown(lowpass(out, sr, 420), sr, length * 0.4)
}

/** a foot pressed into loose ground: heel, then ball, each a burst of small breaks */
function treads(
  sr: number,
  rng: Random,
  seconds: number,
  [rate, heavy, length]: [number, number, number],
  modes: Parameters<typeof through>[2],
): Signal {
  const out = buffer(seconds, sr)
  const count = 5
  const pace = (seconds - length - 0.12) / (count - 1)
  for (let k = 0; k < count; k++) {
    const at = 0.01 + k * pace + (k ? 0.03 * (rng.next() - 0.5) : 0)
    const heel = swell(length * 0.5, 0.6)
    const ball = swell(length * 0.6, 0.7)
    const press: Curve = (t) => Math.min(1, heel(t) + 0.8 * ball(t - length * 0.38))
    const part = shape(dust(sr, rng, length, rate, heavy, press), sr, (t) => 0.35 + 0.65 * press(t))
    mix(out, through(part, sr, modes), sr, at, (k % 2 ? 0.85 : 1) * between(rng, 0.85, 1.05))
  }
  return out
}

/** a cricket: `calls` chirps a second of `pulses` wing strokes, `gap` seconds apart, on one note */
function chirper(
  sr: number,
  rng: Random,
  seconds: number,
  [hz, calls, pulses, gap]: [number, number, number, number],
): Signal {
  const out = buffer(seconds, sr)
  const count = Math.round(calls * seconds)
  const first = rng.next() * seconds
  const stroke = whistle(sr, gap * 0.72, [hz * 1.02, hz, hz * 0.975], [1, 0.06])
  for (let k = 0; k < count; k++) {
    const at = first + (k * seconds) / count + 0.03 * (rng.next() - 0.5)
    for (let j = 0; j < pulses; j++)
      ring(out, stroke, sr, at + j * gap, Math.min(1, 0.45 + 0.3 * j, 0.4 + 0.2 * (pulses - j)))
  }
  return out
}

const rain: Sfx1Module[] = [
  sound(
    'rain-heavy-loop',
    'nature',
    'Heavy rain',
    'hvyrain',
    8,
    ['rain', 'downpour', 'weather', 'pouring', 'loop'],
    (sr, rng, s) => {
      const gust = drift(rng, s)
      return shape(rainfall(sr, rng, s), sr, (t) => 0.8 + 0.4 * gust(t))
    },
  ),

  sound(
    'rain-window-loop',
    'nature',
    'Rain on a window',
    'winrain',
    8,
    ['rain', 'window', 'glass', 'cosy', 'loop'],
    (sr, rng, s) => {
      const gust = drift(rng, s, 6)
      const drops = dust(sr, rng, s, 85, 3.5, (t) => 0.25 + 0.75 * gust(t))
      return blend(
        [
          through(drops, sr, [
            [430, 7, 0.9],
            [780, 8, 0.8],
            [1370, 7, 0.7],
            [3100, 3, 0.8],
            [5300, 2, 0.5],
          ]),
          0,
        ],
        [dull(rainfall(sr, rng, s), sr, 700), -6],
        [bubbles(sr, rng, s, 9, [1.4, 4]), -16],
      )
    },
  ),

  sound(
    'rain-tent-loop',
    'nature',
    'Rain on a tent',
    'tentrain',
    8,
    ['rain', 'tent', 'camping', 'canvas', 'loop'],
    (sr, rng, s) => {
      const gust = drift(rng, s)
      const drops = dust(sr, rng, s, 230, 2.5)
      const flap = moving(sr, rng, s, (t) => 110 + 120 * gust(t), 0.9)
      return blend(
        [
          through(drops, sr, [
            [175, 2.6, 1.3],
            [340, 2.2, 1.2],
            [690, 1.5, 0.9],
            [1700, 0.9, 0.35],
          ]),
          0,
        ],
        [
          bed(sr, rng, s, [
            [420, 0.6, 1],
            [1500, 0.7, 0.3],
          ]),
          -9,
        ],
        [shape(flap, sr, (t) => gust(t) ** 2), -12],
      )
    },
  ),

  sound(
    'rain-umbrella-loop',
    'nature',
    'Rain on an umbrella',
    'umbrella',
    8,
    ['rain', 'umbrella', 'walk', 'drops', 'loop'],
    (sr, rng, s) =>
      blend(
        [
          through(dust(sr, rng, s, 70, 2.2), sr, [
            [250, 3.5, 0.7],
            [520, 3, 1],
            [1050, 2, 1],
            [2700, 1.2, 0.8],
          ]),
          0,
        ],
        [
          bed(sr, rng, s, [
            [2400, 0.6, 0.8],
            [5600, 0.7, 1],
          ]),
          -8,
        ],
        [
          through(dust(sr, rng, s, 400, 4), sr, [
            [3400, 1.2, 1],
            [6400, 1.4, 1],
          ]),
          -13,
        ],
      ),
  ),

  sound(
    'storm-loop',
    'nature',
    'Storm',
    'storm',
    10,
    ['thunderstorm', 'thunder', 'rain', 'wind', 'loop'],
    (sr, rng, s) => {
      const gust = drift(rng, s)
      const thunder = buffer(s, sr)
      ring(thunder, rolling(sr, rng, 3.6), sr, 1.1)
      ring(thunder, rolling(sr, rng, 4.2), sr, 6.3, 0.7)
      const howl = moving(sr, rng, s, (t) => 330 + 420 * gust(t), 1.6)
      return blend(
        [shape(rainfall(sr, rng, s), sr, (t) => 0.6 + 0.8 * gust(t)), -6],
        [shape(howl, sr, (t) => 0.15 + gust(t) ** 1.7), -8],
        [thunder, 1],
      )
    },
  ),

  sound(
    'hail',
    'nature',
    'Hail',
    'hail',
    3.2,
    ['hailstones', 'ice', 'storm', 'roof', 'weather'],
    (sr, rng, s) => {
      const out = buffer(s, sr)
      const fall = swell(s * 1.1, 0.7)
      for (let t = 0.005; t < s - 0.35; t += between(rng, 0.002, 0.03)) {
        const size = rng.next() ** 2
        if (t > 0.1 && rng.next() > 0.25 + fall(t)) continue
        const stone = knock(
          sr,
          rng,
          2300 - 1350 * size + 350 * rng.next(),
          0.004 + 0.006 * size,
          STONE,
          1.2,
        )
        const gain = 0.15 + 0.85 * size
        mix(out, stone, sr, t, gain)
        mix(out, stone, sr, t + between(rng, 0.05, 0.13), gain * 0.3)
      }
      const roof = through(out, sr, [
        [390, 5, 1],
        [830, 4, 0.7],
      ])
      const air = shape(bed(sr, rng, s, [[2600, 0.5, 1]]), sr, fall)
      return letDown(blend([out, 0], [roof, -8], [air, -13]), sr, 0.5)
    },
  ),
]

const water: Sfx1Module[] = [
  sound(
    'water-drop',
    'nature',
    'Water drop',
    'drip',
    0.7,
    ['drip', 'water', 'droplet', 'plop'],
    (sr, rng, s) => {
      const out = buffer(s, sr)
      mix(out, puff(sr, rng, 4200, 0.9, 0.0004, 0.002), sr, 0.004, 0.16)
      mix(
        out,
        tone(Math.round(0.2 * sr), sr, (t) => 880 + 5200 * t, hit(0.001, 0.028), [1, 0.05]),
        sr,
        0.018,
      )
      mix(out, bubble(sr, 1.9, 0.12), sr, 0.105, 0.22)
      return letDown(room(out, sr, 0.55, 3800, 0.16, 0.6), sr, 0.2)
    },
  ),

  sound(
    'cave-drip-loop',
    'nature',
    'Dripping cave',
    'cavedrip',
    9,
    ['cave', 'drip', 'water', 'echo', 'loop'],
    (sr, rng, s) => {
      const out = buffer(s, sr)
      const drops = [
        [0.4, 3.4, 1],
        [1.55, 2.3, 0.45],
        [2.5, 3.35, 0.9],
        [3.9, 5.2, 0.7],
        [4.65, 3.4, 0.95],
        [5.4, 1.9, 0.35],
        [6.75, 3.3, 1],
        [7.3, 2.35, 0.4],
        [8.3, 4.6, 0.6],
      ] as const
      for (const [at, mm, gain] of drops) {
        const plop = tone(
          Math.round(0.25 * sr),
          sr,
          (t) => (3260 / mm) * (1 + 3 * t),
          hit(0.001, 0.007 * mm),
        )
        ring(out, puff(sr, rng, 3600, 0.9, 0.0005, 0.002), sr, at, 0.2 * gain)
        ring(out, plop, sr, at + 0.014, gain)
      }
      const air = dull(
        bed(sr, rng, s, [
          [170, 0.6, 1],
          [600, 0.7, 0.4],
        ]),
        sr,
        900,
      )
      return blend([hall(out, sr, 2.8, 3200, 0.4, 1.5), 0], [air, -19])
    },
  ),

  sound(
    'waterfall-loop',
    'nature',
    'Waterfall',
    'waterfal',
    8,
    ['water', 'falls', 'cascade', 'river', 'loop'],
    (sr, rng, s) => {
      const surge = drift(rng, s, 7)
      const fall = bed(sr, rng, s, [
        [120, 0.6, 1.4],
        [420, 0.5, 1.2],
        [1500, 0.5, 0.7],
      ])
      return blend(
        [shape(fall, sr, (t) => 0.85 + 0.3 * surge(t)), 0],
        [bed(sr, rng, s, [[4200, 0.5, 1]]), -11],
        [bubbles(sr, rng, s, 260, [1.2, 9]), -7],
      )
    },
  ),

  sound(
    'lake-shore-loop',
    'ambience',
    'Lake shore',
    'lakeshor',
    9,
    ['lake', 'water', 'lapping', 'calm', 'loop'],
    (sr, rng, s) => {
      const wash = swell(1.25, 0.65)
      const laps = [0.2, 1.9, 3.3, 5.3, 6.7, 8.1].map((at) => [at, between(rng, 0.5, 1)] as const)
      const lap: Curve = (t) =>
        laps.reduce((m, [at, gain]) => m + gain * wash((t - at + 2 * s) % s), 0)
      const rush = dull(
        moving(sr, rng, s, (t) => 420 + 700 * lap(t), 0.7),
        sr,
        1900,
      )
      return blend(
        [bubbles(sr, rng, s, 75, [1.3, 7], (t) => 0.03 + 0.97 * lap(t - 0.12)), 0],
        [shape(rush, sr, (t) => 0.06 + lap(t)), -8],
        [
          bed(sr, rng, s, [
            [500, 0.5, 1],
            [2600, 0.7, 0.35],
          ]),
          -21,
        ],
      )
    },
  ),

  sound(
    'underwater-loop',
    'ambience',
    'Underwater',
    'undrwatr',
    8,
    ['sea', 'diving', 'bubbles', 'deep', 'loop'],
    (sr, rng, s) => {
      const sway = drift(rng, s)
      const air = buffer(s, sr)
      for (const [at, count] of [
        [0.6, 13],
        [3.1, 8],
        [4.9, 16],
        [7.2, 7],
      ] as const)
        for (let k = 0, t = at as number; k < count; k++) {
          ring(air, bubble(sr, between(rng, 4.5, 11), 0.22), sr, t, between(rng, 0.4, 1))
          t += between(rng, 0.03, 0.12) * (1 + k / count)
        }
      const depth = shape(
        moving(sr, rng, s, (t) => 130 + 130 * sway(t), 0.7),
        sr,
        (t) => 0.7 + 0.6 * sway(t),
      )
      return blend([dull(depth, sr, 250), 0], [dull(hall(air, sr, 1.1, 1100, 0.3), sr, 2000), 0])
    },
  ),

  sound(
    'splash-small',
    'nature',
    'Small splash',
    'splashsm',
    0.75,
    ['splash', 'water', 'plop', 'drop'],
    (sr, rng, s) => {
      const slap = shape(noise(Math.round(s * sr), rng), sr, hit(0.003, 0.045))
      const spray = svf(slap, sr, 'band', (t) => 1500 + 2600 * Math.min(1, t / 0.12), 0.6)
      const back: Curve = (t) => (t < 0.05 ? 0.2 : Math.exp(-(t - 0.05) / 0.2))
      const drops = bubbles(sr, rng, s, 150, [0.8, 4], back)
      mix(
        drops,
        tone(Math.round(0.3 * sr), sr, (t) => 330 + 900 * t, hit(0.004, 0.045), [1, 0.1]),
        sr,
        0.045,
        1.6,
      )
      return letDown(blend([spray, 0], [drops, 3]), sr, 0.2)
    },
  ),

  sound(
    'splash-big',
    'nature',
    'Big splash',
    'splashbg',
    2.6,
    ['splash', 'water', 'jump', 'dive', 'pool'],
    (sr, rng, s) => {
      const n = Math.round(s * sr)
      const slap = svf(noise(n, rng), sr, 'band', (t) => 900 + 1500 * Math.min(1, t / 0.3), 0.5)
      // the crown thrown up falls back around half a second later
      const plume: Curve = (t) => Math.exp(-((Math.log(Math.max(t, 0.01) / 0.5) / 0.55) ** 2))
      const spray = shape(svf(noise(n, rng), sr, 'band', 3400, 0.5), sr, plume)
      const back: Curve = (t) => Math.min(1, 0.15 + plume(t * 0.9)) * Math.min(1, (s - t) / 1.4)
      const thump = tone(
        n,
        sr,
        (t) => 70 + 85 * Math.exp(-t / 0.05),
        hit(0.006, 0.12),
        [1, 0.4, 0.2],
      )
      const out = blend(
        [shape(slap, sr, hit(0.004, 0.13)), 0],
        [spray, -5],
        [bubbles(sr, rng, s, 330, [0.9, 11], back), -1],
        [thump, -4],
      )
      return letDown(out, sr, 0.9)
    },
  ),
]

const ground: Sfx1Module[] = [
  sound(
    'snow-steps',
    'people',
    'Steps in snow',
    'snowstep',
    3.2,
    ['snow', 'walk', 'footsteps', 'winter', 'crunch'],
    (sr, rng, s) => {
      const crunch = treads(
        sr,
        rng,
        s,
        [3200, 2.4, 0.36],
        [
          [240, 1.2, 0.9],
          [620, 2.2, 0.9],
          [1500, 1.6, 1],
          [2900, 1.2, 0.6],
        ],
      )
      return tame(crunch, 18)
    },
  ),

  sound(
    'leaves-steps',
    'people',
    'Steps in leaves',
    'leafwalk',
    3.2,
    ['leaves', 'walk', 'autumn', 'footsteps', 'forest'],
    (sr, rng, s) => {
      const crackle = treads(
        sr,
        rng,
        s,
        [1300, 3.5, 0.46],
        [
          [1700, 1.5, 0.9],
          [3800, 1.2, 1],
          [7400, 1.3, 0.5],
        ],
      )
      const swish = treads(
        sr,
        rng,
        s,
        [6000, 1.5, 0.46],
        [
          [1600, 0.6, 1],
          [5000, 0.8, 0.5],
        ],
      )
      return tame(blend([crackle, 0], [swish, -8]), 18)
    },
  ),

  sound(
    'gravel-steps',
    'people',
    'Steps on gravel',
    'gravel',
    3.2,
    ['gravel', 'walk', 'footsteps', 'stones', 'path'],
    (sr, rng, s) => {
      const out = buffer(s, sr)
      for (let k = 0; k < 5; k++) {
        const at = 0.01 + (k * (s - 0.44)) / 4
        for (let j = 0; j < 75; j++) {
          const u = rng.next()
          const when = rng.next() < 0.55 ? 0.13 * u : 0.13 + 0.19 * u
          const size = rng.next() ** 2.4
          const stone = knock(
            sr,
            rng,
            3400 - 2200 * size + 700 * rng.next(),
            0.0025 + 0.002 * size,
            STONE,
            1,
          )
          mix(out, stone, sr, at + when, 0.1 + 0.9 * size)
        }
        mix(out, puff(sr, rng, 190, 0.9, 0.006, 0.03), sr, at, 1.6)
      }
      return out
    },
  ),

  sound(
    'branch-snap',
    'nature',
    'Branch snap',
    'twigsnap',
    0.6,
    ['branch', 'twig', 'stick', 'wood', 'break'],
    (sr, rng, s) => {
      const out = buffer(s, sr)
      // fibres give way first, then the wood, then splinters
      const breaks = [
        [0.003, 1900, 0.16],
        [0.026, 1500, 0.22],
        [0.041, 2300, 0.3],
        [0.058, 620, 1],
        [0.064, 1150, 0.7],
        [0.083, 1700, 0.28],
        [0.125, 2100, 0.14],
        [0.21, 1400, 0.09],
      ] as const
      for (const [at, hz, gain] of breaks)
        mix(out, knock(sr, rng, hz, hz < 1000 ? 0.013 : 0.006, WOOD, 1.5), sr, at, gain)
      return tame(letDown(room(out, sr, 0.5, 4000, 0.12, 0.9), sr, 0.25), 18)
    },
  ),

  sound(
    'ice-crack',
    'nature',
    'Ice crack',
    'icecrack',
    1.9,
    ['ice', 'frozen', 'lake', 'break', 'winter'],
    (sr, rng, s) => {
      const out = buffer(s, sr)
      for (const [at, far, gain] of [
        [0.004, 1, 1],
        [0.21, 1.7, 0.4],
        [0.33, 0.7, 0.55],
        [0.8, 2.3, 0.35],
      ] as const) {
        mix(out, puff(sr, rng, 3300, 0.6, 0.0004, 0.005), sr, at, 0.9 * gain)
        mix(out, knock(sr, rng, 210 / Math.sqrt(far), 0.03, STONE, 0.4), sr, at, 0.6 * gain)
        // bending waves in a plate: high notes run ahead, so the crack arrives as a falling chirp
        const chirp: Curve = (t) => 170 + 5200 / (1 + t / (0.011 * far)) ** 2
        mix(
          out,
          tone(Math.round(0.7 * sr), sr, chirp, hit(0.003, 0.09 * far), [1, 0.12]),
          sr,
          at + 0.004,
          0.45 * gain,
        )
      }
      return letDown(room(out, sr, 2.2, 4200, 0.17, 1.4), sr, 0.6)
    },
  ),

  sound(
    'rock-fall',
    'nature',
    'Rock fall',
    'rockfall',
    3.4,
    ['rocks', 'stones', 'landslide', 'avalanche', 'mountain'],
    (sr, rng, s) => {
      const out = buffer(s, sr)
      const flow = swell(s, 0.6)
      for (let k = 0; k < 190; k++) {
        const t = k ? (s - 0.45) * rng.next() : 0.004
        const size = rng.next() ** 3
        if (k && rng.next() > 0.1 + flow(t)) continue
        const hz = (1700 - 1480 * Math.sqrt(size)) * between(rng, 0.85, 1.15)
        mix(out, knock(sr, rng, hz, 0.004 + 0.022 * size, STONE, 1.1), sr, t, 0.12 + size)
      }
      const grit = through(dust(sr, rng, s, 2500, 3, flow), sr, [
        [1300, 1, 1],
        [3000, 1, 0.8],
      ])
      const mass = dull(
        bed(sr, rng, s, [
          [75, 0.8, 1.2],
          [230, 0.7, 0.8],
        ]),
        sr,
        420,
      )
      const all = blend([out, 0], [shape(grit, sr, flow), -9], [shape(mass, sr, flow), -4])
      return letDown(room(all, sr, 1.1, 2600, 0.12, 1.5), sr, 0.8)
    },
  ),

  sound(
    'earthquake',
    'nature',
    'Earthquake',
    'quake',
    3.5,
    ['quake', 'rumble', 'tremor', 'shake', 'disaster'],
    (sr, rng, s) => {
      const force = swell(s, 0.75)
      const jolt = drift(rng, 0.9, 4)
      const shake: Curve = (t) => (0.05 + force(t)) * (0.45 + 0.9 * jolt(t))
      const rock = dull(
        bed(sr, rng, s, [
          [42, 0.9, 1.5],
          [95, 0.8, 1.1],
          [240, 0.7, 0.5],
        ]),
        sr,
        320,
      )
      const rattle = dust(sr, rng, s, 190, 3, (t) => shake(t) ** 2)
      const house = through(rattle, sr, [
        [310, 7, 1],
        [560, 8, 0.9],
        [1250, 8, 0.6],
        [2900, 12, 0.5],
      ])
      return letDown(blend([shape(rock, sr, shake), 0], [house, -9]), sr, 0.6).map((v) =>
        Math.tanh(0.8 * v),
      )
    },
  ),

  sound(
    'volcano-loop',
    'nature',
    'Volcano',
    'volcano',
    9,
    ['eruption', 'lava', 'rumble', 'disaster', 'loop'],
    (sr, rng, s) => {
      const push = drift(rng, s, 7)
      const blasts = buffer(s, sr)
      for (const [at, gain] of [
        [0.7, 1],
        [2.3, 0.5],
        [3.2, 0.8],
        [5.4, 1],
        [6.1, 0.55],
        [7.7, 0.7],
      ] as const) {
        ring(blasts, puff(sr, rng, 85, 0.6, 0.02, 0.33), sr, at, 1.5 * gain)
        ring(blasts, puff(sr, rng, 420, 0.5, 0.012, 0.2), sr, at, 0.7 * gain)
      }
      const roar = dull(
        bed(sr, rng, s, [
          [48, 0.9, 1.3],
          [130, 0.7, 1],
        ]),
        sr,
        300,
      )
      const jet = moving(sr, rng, s, (t) => 420 + 500 * push(t), 0.6)
      return blend(
        [shape(roar, sr, (t) => 0.5 + 0.8 * push(t)), 0],
        [dull(blasts, sr, 900), -1],
        [shape(jet, sr, (t) => 0.3 + push(t)), -7],
        [
          through(dust(sr, rng, s, 28, 3), sr, [
            [700, 2, 1],
            [1900, 2, 0.8],
          ]),
          -17,
        ],
      )
    },
  ),
]

const air: Sfx1Module[] = [
  sound(
    'leaves-loop',
    'nature',
    'Rustling leaves',
    'leaves',
    8,
    ['leaves', 'tree', 'wind', 'rustle', 'loop'],
    (sr, rng, s) => {
      const gust = drift(rng, s, 5)
      const press: Curve = (t) => 0.05 + 0.95 * gust(t) ** 2
      return blend(
        [
          through(dust(sr, rng, s, 2600, 3, press), sr, [
            [2300, 1, 1],
            [4300, 1, 1],
            [7600, 1.2, 0.5],
          ]),
          0,
        ],
        [
          shape(
            moving(sr, rng, s, (t) => 2600 + 2200 * gust(t), 0.6),
            sr,
            press,
          ),
          -3,
        ],
        [shape(bed(sr, rng, s, [[330, 0.6, 1]]), sr, press), -11],
      )
    },
  ),

  sound(
    'campfire-loop',
    'nature',
    'Campfire in the wind',
    'campfire',
    9,
    ['fire', 'camping', 'crackle', 'wind', 'loop'],
    (sr, rng, s) => {
      const gust = drift(rng, s)
      const flutter = drift(rng, s, 60)
      const snaps = buffer(s, sr)
      for (let t = 0; t < s; t += between(rng, 0.05, 0.6)) {
        const count = 1 + Math.floor(4 * rng.next() ** 2)
        for (let k = 0; k < count; k++) {
          const size = rng.next() ** 2.5
          const snap = knock(sr, rng, 2600 - 1700 * size, 0.0025 + 0.004 * size, WOOD, 1.6)
          ring(snaps, snap, sr, t + 0.05 * k * rng.next(), 0.12 + size)
        }
      }
      const flame = bed(sr, rng, s, [
        [110, 0.7, 1],
        [380, 0.6, 0.6],
      ])
      const wind = moving(sr, rng, s, (t) => 360 + 520 * gust(t), 0.9)
      return blend(
        [snaps, -3],
        [
          through(dust(sr, rng, s, 60, 5), sr, [
            [4200, 1.3, 1],
            [7000, 1.5, 0.8],
          ]),
          -13,
        ],
        [shape(flame, sr, (t) => 0.2 + (0.4 + gust(t)) * flutter(t)), -4],
        [shape(wind, sr, (t) => 0.08 + gust(t) ** 2), -5],
      )
    },
  ),

  sound(
    'desert-wind-loop',
    'nature',
    'Desert wind',
    'desert',
    10,
    ['wind', 'desert', 'sand', 'lonely', 'loop'],
    (sr, rng, s) => {
      const gust = drift(rng, s)
      const turn = drift(rng, s, 6)
      const sing: Curve = (t) => 330 + 330 * gust(t) + 60 * turn(t)
      return blend(
        [shape(moving(sr, rng, s, sing, 11), sr, (t) => 0.1 + gust(t) ** 1.5), -2],
        [
          shape(
            moving(sr, rng, s, (t) => 1.52 * sing(t), 14),
            sr,
            (t) => gust(t) ** 2,
          ),
          -10,
        ],
        [
          shape(
            moving(sr, rng, s, (t) => 240 + 300 * gust(t), 0.6),
            sr,
            (t) => 0.3 + gust(t),
          ),
          -1,
        ],
        [shape(bed(sr, rng, s, [[6200, 0.9, 1]]), sr, (t) => 0.05 + gust(t) ** 3), -12],
      )
    },
  ),

  sound(
    'jungle-loop',
    'ambience',
    'Jungle',
    'jungle',
    10,
    ['rainforest', 'tropical', 'insects', 'birds', 'loop'],
    (sr, rng, s) => {
      const swarm = drift(rng, s, 3)
      const buzz: Curve = (t) => (0.35 + swarm(t)) * (0.55 + 0.45 * Math.sin(TAU * 86 * t)) ** 2
      const insects = blend(
        [
          shape(
            bed(sr, rng, s, [
              [5100, 9, 1],
              [6300, 12, 0.6],
            ]),
            sr,
            buzz,
          ),
          0,
        ],
        [chirper(sr, rng, s, [3300, 1.4, 14, 0.028]), -8],
        [chirper(sr, rng, s, [4150, 3.1, 4, 0.035]), -10],
      )
      const birds = buffer(s, sr)
      // a rising whoop that quickens, a two-note flute, and a scolding run
      for (let k = 0, t = 1.1; k < 7; k++, t += 0.34 - 0.025 * k) {
        const whoop = whistle(sr, 0.2, [620 + 45 * k, 1050 + 70 * k, 800 + 50 * k], [1, 0.2, 0.06])
        ring(birds, whoop, sr, t, 0.35 + 0.09 * k)
      }
      for (const t of [4.4, 8.6]) {
        ring(birds, whistle(sr, 0.42, [1750, 1800, 1720], [1, 0.05], 0.012, 24), sr, t, 0.6)
        ring(birds, whistle(sr, 0.55, [1310, 1350, 1240], [1, 0.05], 0.012, 21), sr, t + 0.5, 0.6)
      }
      for (let k = 0; k < 9; k++)
        ring(birds, whistle(sr, 0.06, [3200, 2300], [1, 0.3, 0.1]), sr, 6.2 + 0.095 * k, 0.4)
      return blend(
        [insects, -5],
        [hall(birds, sr, 1.6, 2800, 0.3, 1.7), -2],
        [
          bed(sr, rng, s, [
            [380, 0.5, 1],
            [1800, 0.6, 0.3],
          ]),
          -14,
        ],
        [bubbles(sr, rng, s, 5, [1.6, 4]), -22],
      )
    },
  ),

  sound(
    'forest-loop',
    'ambience',
    'Forest morning',
    'forest',
    10,
    ['forest', 'birds', 'morning', 'woods', 'loop'],
    (sr, rng, s) => {
      const gust = drift(rng, s)
      const near = buffer(s, sr)
      const far = buffer(s, sr)
      // a warbler's strophe: falling notes, slowing down
      for (const at of [0.7, 5.6])
        for (let k = 0, t = at; k < 11; k++, t += 0.095 + 0.006 * k) {
          const f = 5400 - 210 * k + 160 * rng.next()
          ring(
            near,
            whistle(sr, 0.075 + 0.003 * k, [f * 1.12, f, f * 0.93]),
            sr,
            t,
            0.35 + 0.06 * k,
          )
        }
      // a tit's two notes, sawing
      for (let k = 0; k < 5; k++) {
        ring(near, whistle(sr, 0.11, [4650, 4700]), sr, 3.2 + 0.31 * k, 0.5)
        ring(near, whistle(sr, 0.13, [3560, 3500]), sr, 3.34 + 0.31 * k, 0.55)
      }
      // a thrush far away: slow flutes, no phrase like another
      for (let t = 0.2; t < s - 0.6; t += between(rng, 0.45, 1.3)) {
        const f = between(rng, 1900, 2900)
        const flute = [f, f * between(rng, 0.8, 1.25), f * between(rng, 0.85, 1.1)]
        ring(far, whistle(sr, between(rng, 0.14, 0.32), flute), sr, t)
      }
      // a woodpecker on a dead trunk
      for (let k = 0; k < 13; k++)
        ring(
          far,
          knock(sr, rng, 830, 0.014, WOOD, 0.4),
          sr,
          8.1 + 0.052 * k - 0.0006 * k * k,
          0.9 * Math.exp(-k / 9),
        )
      return blend(
        [hall(near, sr, 1.3, 5000, 0.13, 1.8), -3],
        [hall(far, sr, 1.9, 2600, 0.5, 1.9), -8],
        [
          shape(
            bed(sr, rng, s, [
              [420, 0.5, 0.7],
              [2600, 0.5, 1],
            ]),
            sr,
            (t) => 0.5 + gust(t),
          ),
          -15,
        ],
      )
    },
  ),

  sound(
    'night-garden-loop',
    'ambience',
    'Night garden',
    'nightgdn',
    10,
    ['night', 'crickets', 'owl', 'summer', 'loop'],
    (sr, rng, s) => {
      const owl = buffer(s, sr)
      const breath = [1, 0.1, 0.05]
      ring(owl, whistle(sr, 0.62, [385, 415, 395], breath), sr, 2.2)
      ring(owl, whistle(sr, 0.16, [375, 380], breath), sr, 4.3, 0.55)
      ring(owl, whistle(sr, 1.05, [405, 420, 412, 380], breath, 0.012, 13), sr, 4.62)
      return blend(
        [chirper(sr, rng, s, [4480, 2.3, 3, 0.036]), -4],
        [chirper(sr, rng, s, [4730, 1.9, 4, 0.034]), -12],
        [chirper(sr, rng, s, [2870, 0.5, 34, 0.021]), -11],
        [hall(owl, sr, 1.8, 1500, 0.4, 1.9), -7],
        [
          bed(sr, rng, s, [
            [300, 0.5, 1],
            [2100, 0.6, 0.4],
          ]),
          -20,
        ],
      )
    },
  ),
]

export const nature: Sfx1Module[] = [...rain, ...water, ...ground, ...air]
