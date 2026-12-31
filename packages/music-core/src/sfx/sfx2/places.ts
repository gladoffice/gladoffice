// SPDX-License-Identifier: Apache-2.0
/** Rooms, halls, streets and works, after the nature sounds of places-nature.ts; voices never form words. */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, partials, shape, svf, swell, tone, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { between, TAU, type Curve } from './kit'
import {
  CHINA,
  STEEL,
  WOOD,
  adults,
  around,
  babble,
  bed,
  blend,
  bubbles,
  children,
  drift,
  dull,
  dust,
  hall,
  knock,
  letDown,
  puff,
  ring,
  room,
  sound,
  talker,
  through,
  whistle,
  type Voice,
} from './places-kit'
import { nature } from './places-nature'

/** a shoe on a hard floor every `pace` seconds, coming near and going again */
function walker(
  sr: number,
  rng: Random,
  seconds: number,
  [from, count, pace]: [number, number, number],
): Signal {
  const out = buffer(seconds, sr)
  for (let k = 0; k < count; k++) {
    const at = from + k * pace + 0.015 * rng.next()
    const near = 0.25 + 0.75 * Math.sin((Math.PI * (k + 0.5)) / count) ** 2
    ring(out, knock(sr, rng, between(rng, 190, 230), 0.012, [1, 2.3, 5.2, 8.1], 1.1), sr, at, near)
    ring(out, puff(sr, rng, 1900, 0.8, 0.006, 0.014), sr, at + 0.11, 0.35 * near)
  }
  return out
}

/** a suitcase on small wheels passing over tiles: a rumble, and two clicks at every joint */
function trolley(sr: number, rng: Random, seconds: number, from: number, length: number): Signal {
  const near = swell(length)
  const pass: Curve = (t) => near((t - from + seconds) % seconds)
  const roll = shape(
    bed(sr, rng, seconds, [
      [310, 1.2, 1],
      [900, 1, 0.7],
      [2300, 1.2, 0.3],
    ]),
    sr,
    pass,
  )
  for (let t = 0; t < length; t += 0.118 + 0.006 * rng.next())
    for (const back of [0, 0.034])
      ring(roll, knock(sr, rng, 640, 0.005, WOOD, 0.8), sr, from + t + back, 0.5 * near(t))
  return roll
}

/** cutlery and crockery touched at random */
function tableware(sr: number, rng: Random, seconds: number, count: number): Signal {
  const out = buffer(seconds, sr)
  for (let k = 0; k < count; k++) {
    const at = (seconds * (k + rng.next())) / count
    const china = rng.next() < 0.5
    const hz = china ? between(rng, 1250, 2100) : between(rng, 2500, 4200)
    const taps = 1 + Math.floor(3 * rng.next())
    for (let j = 0; j < taps; j++) {
      const f = hz * between(rng, 0.97, 1.03)
      const tap = china ? knock(sr, rng, f, 0.03, CHINA, 0.6) : knock(sr, rng, f, 0.06, STEEL, 0.6)
      ring(out, tap, sr, at + j * between(rng, 0.07, 0.16), between(rng, 0.2, 1))
    }
  }
  return out
}

/** a page turned over: paper bending along the sweep, then settling */
function leaf(sr: number, rng: Random): Signal {
  const length = between(rng, 0.45, 0.7)
  const paper = dust(sr, rng, length, 2600, 3, swell(length, 0.8))
  const out = through(paper, sr, [
    [1500, 0.8, 0.8],
    [3600, 0.8, 1],
    [6800, 1, 0.8],
  ])
  return mix(out, puff(sr, rng, 900, 0.7, 0.01, 0.03), sr, length * 0.6, 0.06)
}

/** a diesel engine idling: `rate` firings a second, no two alike, through the block and the exhaust */
function diesel(sr: number, rng: Random, seconds: number, rate: number): Signal {
  const count = Math.round(rate * seconds)
  const out = buffer(seconds, sr)
  const cylinders = [1, 0.8, 0.92, 0.75]
  for (let k = 0; k < count; k++) {
    const at = (k * seconds) / count + 0.0015 * rng.next()
    const stroke = 2 * cylinders[k % 4]! * between(rng, 0.85, 1.1)
    ring(out, puff(sr, rng, 110, 0.9, 0.003, 0.012), sr, at, stroke)
    ring(out, puff(sr, rng, 1250, 0.9, 0.001, 0.004), sr, at, 0.3 * between(rng, 0.6, 1))
  }
  return out
}

const indoors: Sfx1Module[] = [
  sound(
    'restaurant-loop',
    'ambience',
    'Restaurant',
    'dining',
    10,
    ['dinner', 'dining', 'cutlery', 'chatter', 'loop'],
    (sr, rng, s) =>
      blend(
        [hall(babble(sr, rng, s, 14, adults(rng, 0.65)), sr, 0.8, 3800, 0.22), 0],
        [hall(tableware(sr, rng, s, 22), sr, 0.8, 6000, 0.16), -4],
        [
          bed(sr, rng, s, [
            [210, 0.6, 1],
            [900, 0.6, 0.3],
          ]),
          -17,
        ],
      ),
  ),

  sound(
    'library-loop',
    'ambience',
    'Library',
    'library',
    10,
    ['quiet', 'reading', 'study', 'pages', 'loop'],
    (sr, rng, s) => {
      const near = buffer(s, sr)
      for (const [at, gain] of [
        [1.2, 1],
        [4.7, 0.5],
        [7.6, 0.8],
      ] as const)
        ring(near, leaf(sr, rng), sr, at, gain)
      const strokes: Curve = (t) => (t > 2.6 && t < 4.1 ? Math.max(0, Math.sin(TAU * 3.4 * t)) : 0)
      const pencil = through(dust(sr, rng, s, 900, 2, strokes), sr, [
        [2600, 1.2, 1],
        [5200, 1.5, 0.7],
      ])
      const far = walker(sr, rng, s, [5.2, 6, 0.6])
      ring(far, knock(sr, rng, 170, 0.04, WOOD, 0.5), sr, 9.1, 0.8)
      return blend(
        [
          dull(
            bed(sr, rng, s, [
              [130, 0.7, 1.2],
              [420, 0.5, 0.6],
            ]),
            sr,
            900,
          ),
          -7,
        ],
        [hall(near, sr, 1.2, 4500, 0.12, 1.3), -7],
        [pencil, -18],
        [dull(hall(far, sr, 1.6, 2200, 0.5, 1.5), sr, 1800), -13],
      )
    },
  ),

  sound(
    'classroom-loop',
    'ambience',
    'Classroom',
    'class',
    10,
    ['school', 'children', 'pupils', 'lesson', 'loop'],
    (sr, rng, s) => {
      const desk = buffer(s, sr)
      for (const [at, length] of [
        [2.1, 0.35],
        [7.4, 0.5],
      ] as const) {
        const scrape = through(dust(sr, rng, length, 320, 1), sr, [
          [410, 9, 1],
          [930, 9, 0.8],
          [1750, 6, 0.5],
        ])
        ring(desk, shape(scrape, sr, swell(length)), sr, at, 2)
      }
      for (const at of [3.6, 3.75, 5.9, 8.8])
        ring(desk, knock(sr, rng, between(rng, 480, 800), 0.012, WOOD, 0.8), sr, at, 0.7)
      ring(desk, leaf(sr, rng), sr, 5.1, 0.2)
      return blend(
        [hall(babble(sr, rng, s, 12, children(rng, 0.55)), sr, 0.7, 4200, 0.25), 0],
        [hall(desk, sr, 0.7, 4200, 0.15), -5],
        [
          bed(sr, rng, s, [
            [190, 0.6, 1],
            [800, 0.6, 0.3],
          ]),
          -19,
        ],
      )
    },
  ),

  sound(
    'station-loop',
    'ambience',
    'Station hall',
    'station',
    10,
    ['train', 'railway', 'travel', 'crowd', 'loop'],
    (sr, rng, s) => {
      const call = buffer(s, sr)
      for (const [k, hz] of [392, 523.25, 659.25].entries())
        ring(
          call,
          partials(1.4, sr, hz, [
            [1, 1, 0.4],
            [2, 0.35, 0.25],
            [3, 0.12, 0.15],
          ]),
          sr,
          0.8 + 0.42 * k,
        )
      ring(call, talker(sr, rng, 4.2, { pitch: 205, tract: 1.15, busy: 0.85 }), sr, 2.7, 1.6)
      const speaker = through(call, sr, [
        [700, 0.9, 1],
        [1700, 0.9, 0.8],
      ])
      const floor = walker(sr, rng, s, [0.4, 14, 0.5])
      mix(floor, walker(sr, rng, s, [0.1, 12, 0.61]), sr, 0, 0.6)
      return blend(
        [hall(babble(sr, rng, s, 10, adults(rng)), sr, 3, 2600, 0.7, 2.1), 0],
        [hall(speaker, sr, 3.2, 2600, 0.7, 2.1), -7],
        [hall(floor, sr, 3, 3500, 0.35, 2.1), -10],
        [
          dull(
            bed(sr, rng, s, [
              [70, 0.8, 1],
              [230, 0.7, 0.6],
            ]),
            sr,
            500,
          ),
          -10,
        ],
      )
    },
  ),

  sound(
    'airport-loop',
    'ambience',
    'Airport hall',
    'airport',
    10,
    ['travel', 'terminal', 'departure', 'suitcase', 'loop'],
    (sr, rng, s) => {
      const call = buffer(s, sr)
      for (const [k, hz] of [659.25, 493.88].entries())
        ring(
          call,
          partials(2.2, sr, hz, [
            [1, 1, 0.7],
            [2.01, 0.2, 0.4],
            [3.98, 0.06, 0.15],
          ]),
          sr,
          6.4 + 0.6 * k,
        )
      return blend(
        [hall(babble(sr, rng, s, 9, adults(rng, 0.45)), sr, 1.7, 2400, 0.5, 1.8), -2],
        [hall(trolley(sr, rng, s, 0.6, 4.6), sr, 1.5, 3000, 0.2, 1.8), -6],
        [hall(trolley(sr, rng, s, 7, 3.6), sr, 1.7, 1800, 0.4, 1.8), -14],
        [hall(call, sr, 1.9, 3000, 0.45, 1.8), -8],
        [
          dull(
            bed(sr, rng, s, [
              [110, 0.7, 1],
              [480, 0.5, 0.7],
            ]),
            sr,
            1400,
          ),
          -7,
        ],
      )
    },
  ),

  sound(
    'server-room-loop',
    'ambience',
    'Server room',
    'servers',
    8,
    ['computers', 'fans', 'data centre', 'hum', 'loop'],
    (sr, rng, s) => {
      // whole cycles in the period; near pairs beat, as fans of one model do
      const fans = buffer(s, sr)
      for (const [hz, gain] of [
        [236, 1],
        [239.5, 0.9],
        [471, 0.4],
        [612.25, 0.6],
        [617, 0.5],
        [1226, 0.2],
        [1840.5, 0.12],
      ] as const)
        mix(
          fans,
          tone(
            fans.length,
            sr,
            () => hz,
            () => 1,
          ),
          sr,
          0,
          gain,
        )
      return blend(
        [
          bed(sr, rng, s, [
            [160, 0.6, 0.8],
            [620, 0.5, 1],
            [2300, 0.5, 0.35],
            [5200, 0.7, 0.15],
          ]),
          0,
        ],
        [fans, -3],
        [
          tone(
            fans.length,
            sr,
            () => 100,
            () => 1,
            [1, 0.5, 0.35, 0.1],
          ),
          -9,
        ],
      )
    },
  ),

  sound(
    'hospital-loop',
    'ambience',
    'Hospital monitor',
    'monitor',
    8,
    ['hospital', 'heart', 'beep', 'medical', 'loop'],
    (sr, rng, s) => {
      const beeps = buffer(s, sr)
      const press: Curve = (t) => Math.min(1, t / 0.006, (0.11 - t) / 0.02)
      const beep = tone(Math.round(0.11 * sr), sr, () => 932, press, [1, 0.18, 0.22, 0, 0.06])
      for (let k = 0; k < 10; k++) ring(beeps, beep, sr, 0.25 + (k * s) / 10)
      // a ventilator: air in for a second, then let go more slowly
      const release = swell(1.6, 0.5)
      const lungs: Curve = (t) => {
        const u = t % (s / 2)
        return u < 1.1 ? Math.sin((Math.PI * u) / 1.1) ** 2 : 0.55 * release(u - 1.3)
      }
      return blend(
        [hall(beeps, sr, 0.5, 4000, 0.12), -6],
        [
          shape(
            bed(sr, rng, s, [
              [650, 0.7, 1],
              [1900, 0.8, 0.5],
            ]),
            sr,
            lungs,
          ),
          -13,
        ],
        [
          bed(sr, rng, s, [
            [120, 0.7, 1],
            [500, 0.5, 0.5],
          ]),
          -14,
        ],
      )
    },
  ),

  sound(
    'pool-hall-loop',
    'ambience',
    'Swimming pool',
    'poolhall',
    10,
    ['swimming', 'pool', 'splash', 'children', 'loop'],
    (sr, rng, s) => {
      const water = buffer(s, sr)
      for (let t = 0.3; t < s; t += between(rng, 0.45, 1.5)) {
        const gain = between(rng, 0.25, 1)
        const [hz, attack, tau] = [
          between(rng, 700, 1700),
          between(rng, 0.01, 0.05),
          between(rng, 0.06, 0.16),
        ]
        ring(water, puff(sr, rng, hz, 0.7, attack, tau), sr, t, gain)
        ring(
          water,
          bubbles(sr, rng, 0.9, 110, [1.2, 6], (u) => Math.exp(-u / 0.3)),
          sr,
          t + 0.05,
          0.8 * gain,
        )
      }
      return blend(
        [hall(babble(sr, rng, s, 7, children(rng, 0.45, 1.8, 0.38)), sr, 2.6, 3000, 0.75, 1.9), 0],
        [hall(water, sr, 2.4, 3400, 0.4, 1.9), 0],
        [bubbles(sr, rng, s, 28, [2, 8]), -13],
        [
          bed(sr, rng, s, [
            [190, 0.6, 1],
            [900, 0.5, 0.4],
          ]),
          -15,
        ],
      )
    },
  ),

  sound(
    'factory-loop',
    'ambience',
    'Factory',
    'factory',
    8,
    ['machines', 'industry', 'press', 'conveyor', 'loop'],
    (sr, rng, s) => {
      const line = buffer(s, sr)
      for (let k = 0; k < 4; k++) {
        const at = (k * s) / 4
        ring(line, knock(sr, rng, 82, 0.07, [1, 2.3, 4.1, 7.7, 13], 0.7), sr, at + 0.3)
        ring(line, knock(sr, rng, 540, 0.05, STEEL, 1), sr, at + 0.31, 0.4)
        ring(line, puff(sr, rng, 4500, 0.5, 0.01, 0.09), sr, at + 0.85, 0.5)
        for (const step of [1.25, 1.4, 1.55, 1.7])
          ring(line, knock(sr, rng, 1250, 0.02, STEEL, 0.7), sr, at + step, 0.16)
      }
      const hum = [0.8, 1, 0.3, 0.7, 0.15, 0.45, 0.1, 0.3, 0.05, 0.15, 0, 0.12]
      return blend(
        [hall(line, sr, 1.8, 2800, 0.3, 1.9), 0],
        [
          tone(
            line.length,
            sr,
            () => 49.5,
            () => 1,
            hum,
          ),
          -10,
        ],
        [
          bed(sr, rng, s, [
            [180, 0.7, 1],
            [700, 0.5, 0.7],
            [2400, 0.6, 0.35],
          ]),
          -6,
        ],
      )
    },
  ),
]

const outdoors: Sfx1Module[] = [
  sound(
    'market-loop',
    'ambience',
    'Market',
    'market',
    10,
    ['bazaar', 'street', 'crowd', 'shopping', 'loop'],
    (sr, rng, s) => {
      const calls = buffer(s, sr)
      for (const [pitch, tract, turn] of [
        [165, 1, 0.1],
        [290, 1.15, 0.6],
      ] as const)
        ring(
          calls,
          talker(sr, rng, s, { pitch, tract, busy: 0.35, stretch: 2.1, swing: 0.22 }),
          sr,
          turn * s,
        )
      const wares = buffer(s, sr)
      for (let k = 0; k < 5; k++)
        ring(wares, leaf(sr, rng), sr, s * ((k + rng.next()) / 5), between(rng, 0.4, 1))
      for (const at of [1.7, 2.05, 6.4, 8.8])
        ring(wares, knock(sr, rng, between(rng, 210, 330), 0.03, WOOD, 0.8), sr, at, 0.5)
      return blend(
        [babble(sr, rng, s, 13, adults(rng, 0.7)), 0],
        [hall(calls, sr, 0.5, 3500, 0.2), 0],
        [wares, -8],
        [walker(sr, rng, s, [3.2, 9, 0.52]), -20],
        [
          bed(sr, rng, s, [
            [160, 0.6, 1],
            [1000, 0.5, 0.35],
          ]),
          -14,
        ],
      )
    },
  ),

  sound(
    'playground-loop',
    'ambience',
    'Playground',
    'playgrnd',
    10,
    ['children', 'kids', 'school', 'playing', 'loop'],
    (sr, rng, s) => {
      const toys = buffer(s, sr)
      // a swing's dry hinge, there and back, and a ball that bounces lower and lower
      const hinge = [1, 0.5, 0.35, 0.2]
      for (let k = 0; k < 4; k++) {
        ring(toys, whistle(sr, 0.3, [1450, 1720, 1640], hinge, 0.02, 55), sr, 0.5 + 2.5 * k, 0.16)
        ring(toys, whistle(sr, 0.24, [1240, 1130], hinge, 0.02, 50), sr, 1.7 + 2.5 * k, 0.12)
      }
      for (let k = 0, t = 6; k < 7; k++, t += 0.52 * 0.82 ** k)
        ring(toys, knock(sr, rng, 118, 0.03, [1, 2.1, 3.7, 7.5], 0.5), sr, t, 0.8 ** k)
      return blend(
        [babble(sr, rng, s, 9, children(rng, 0.5)), -3],
        [hall(babble(sr, rng, s, 6, children(rng, 0.35, 2.4, 0.4)), sr, 0.5, 4500, 0.16, 1.5), -2],
        [toys, -7],
        [
          bed(sr, rng, s, [
            [260, 0.5, 1],
            [2100, 0.5, 0.35],
          ]),
          -18,
        ],
      )
    },
  ),

  sound(
    'harbour-loop',
    'ambience',
    'Harbour',
    'harbour',
    10,
    ['port', 'boats', 'sea', 'gulls', 'loop'],
    (sr, rng, s) => {
      const slosh = drift(rng, s, 9)
      const gulls = buffer(s, sr)
      for (const [at, count, f] of [
        [1.2, 5, 1180],
        [5.9, 3, 1040],
        [8.3, 4, 1260],
      ] as const)
        for (let k = 0; k < count; k++) {
          const top = f * (1.25 - 0.05 * k)
          const glide = [f * 0.8, top, top * 0.94, f * 0.75]
          const cry = whistle(sr, k ? 0.27 : 0.5, glide, [0.8, 1, 0.7, 0.4, 0.2], 0.012, 68)
          ring(gulls, cry, sr, at + (k ? 0.28 : 0) + 0.34 * k, 1 - 0.12 * k)
        }
      const horn = buffer(s, sr)
      const blow: Curve = (t) => Math.min(1, t / 0.12, (1.7 - t) / 0.25)
      for (const hz of [116.5, 146.8])
        ring(
          horn,
          tone(Math.round(1.7 * sr), sr, () => hz, blow, [1, 0.9, 0.8, 0.6, 0.45, 0.3, 0.2]),
          sr,
          3.6,
        )
      const rig = buffer(s, sr)
      for (let t = 0.3; t < s; t += between(rng, 0.5, 1.7))
        ring(
          rig,
          knock(sr, rng, 1480 * between(rng, 0.98, 1.02), 0.09, STEEL, 0.5),
          sr,
          t,
          between(rng, 0.2, 1),
        )
      const wash = dull(
        bed(sr, rng, s, [
          [240, 0.6, 1],
          [800, 0.7, 0.6],
        ]),
        sr,
        1800,
      )
      return blend(
        [bubbles(sr, rng, s, 45, [2, 10], (t) => slosh(t) ** 2), -4],
        [shape(wash, sr, (t) => 0.2 + slosh(t) ** 2), -6],
        [hall(gulls, sr, 1.2, 3500, 0.2, 2), -5],
        [dull(hall(horn, sr, 2.6, 900, 0.8, 2.1), sr, 900), -7],
        [rig, -17],
        [bed(sr, rng, s, [[420, 0.5, 1]]), -17],
      )
    },
  ),

  sound(
    'construction-loop',
    'ambience',
    'Construction site',
    'building',
    10,
    ['building', 'jackhammer', 'work', 'tools', 'loop'],
    (sr, rng, s) => {
      const drill = buffer(s, sr)
      for (const [from, length] of [
        [0.8, 2.3],
        [6.6, 1.6],
      ] as const)
        for (let t = 0; t < length; t += 1 / 23 + 0.002 * rng.next()) {
          // the ground answers each blow differently: one pitch throughout would buzz
          const blow = knock(sr, rng, between(rng, 115, 175), 0.009, [1, 2.2, 4.7, 9.3], 1.3)
          ring(drill, blow, sr, from + t, between(rng, 0.8, 1))
          ring(drill, puff(sr, rng, 1800, 0.6, 0.002, 0.012), sr, from + t + 0.012, 0.5)
        }
      const hammer = buffer(s, sr)
      for (const at of [3.9, 4.42, 4.93, 5.46, 5.97])
        ring(hammer, knock(sr, rng, 980, 0.045, STEEL, 1), sr, at + 0.02 * rng.next())
      const reverse = buffer(s, sr)
      const press: Curve = (t) => Math.min(1, t / 0.005, (0.42 - t) / 0.01)
      const pip = tone(Math.round(0.42 * sr), sr, () => 1180, press, [1, 0, 0.3])
      for (let k = 0; k < 4; k++) ring(reverse, pip, sr, 2.6 + 0.95 * k)
      return blend(
        [hall(drill, sr, 0.6, 3500, 0.15, 1.8), -1],
        [hall(hammer, sr, 0.8, 4000, 0.2, 1.9), -10],
        [dull(hall(reverse, sr, 0.8, 3000, 0.3, 1.9), sr, 2500), -17],
        [diesel(sr, rng, s, 26), -6],
      )
    },
  ),

  sound(
    'stadium-loop',
    'ambience',
    'Stadium',
    'stadium',
    10,
    ['crowd', 'sport', 'football', 'fans', 'loop'],
    (sr, rng, s) => {
      const heat = drift(rng, s, 4)
      const fan = (j: number): Voice => ({
        pitch: j % 3 ? between(rng, 170, 260) : between(rng, 280, 360),
        tract: j % 3 ? 1.02 : 1.17,
        busy: 0.7,
        stretch: 3,
        swing: 0.2,
      })
      const mass = around(noise(Math.round(s * sr), rng), (longer) => {
        const out = svf(longer, sr, 'band', (t) => 520 + 200 * heat(t), 1.3)
        return mix(
          out,
          svf(longer, sr, 'band', (t) => 1080 + 260 * heat(t), 1.8),
          sr,
          0,
          0.8,
        )
      })
      const whistles = buffer(s, sr)
      for (const [at, f] of [
        [2.4, 2350],
        [2.75, 2450],
        [7.1, 2700],
      ] as const)
        ring(whistles, whistle(sr, 0.3, [f * 0.85, f, f * 1.05, f * 0.8], [1, 0.05]), sr, at)
      const claps = through(dust(sr, rng, s, 130, 2), sr, [
        [900, 1.5, 1],
        [1700, 1.4, 0.8],
      ])
      return blend(
        [shape(mass, sr, (t) => 0.55 + 0.8 * heat(t)), 0],
        [hall(babble(sr, rng, s, 14, fan), sr, 2, 2400, 0.6, 2.1), -3],
        [hall(claps, sr, 1.6, 2600, 0.4, 2.1), -14],
        [hall(whistles, sr, 1.8, 3500, 0.5, 2.1), -21],
      )
    },
  ),

  sound(
    'church-bells',
    'music',
    'Church bells ringing',
    'bells',
    3.5,
    ['church', 'bell', 'wedding', 'tower', 'ringing'],
    (sr, rng, s) => {
      const out = buffer(s, sr)
      // hum, prime, minor third, fifth, octave, then the upper partials; near pairs warble
      const modes: [number, number, number][] = [
        [0.5, 0.35, 2.6],
        [0.503, 0.2, 2.3],
        [1, 0.5, 1.3],
        [1.183, 0.7, 1.5],
        [1.187, 0.3, 1.4],
        [1.506, 0.25, 0.7],
        [2, 1, 0.95],
        [2.006, 0.4, 0.85],
        [2.514, 0.3, 0.4],
        [2.662, 0.3, 0.35],
        [3.011, 0.5, 0.4],
        [4.166, 0.35, 0.2],
        [5.433, 0.2, 0.11],
      ]
      const bell = (hz: number) =>
        mix(partials(s, sr, hz, modes), puff(sr, rng, 2600, 0.7, 0.0008, 0.008), sr, 0, 0.5)
      const large = bell(392)
      const small = bell(493.9)
      for (const [at, gain] of [
        [0.004, 1],
        [1.28, 0.95],
        [2.54, 1],
      ] as const)
        mix(out, large, sr, at, gain)
      for (const [at, gain] of [
        [0.52, 0.75],
        [1.52, 0.8],
        [2.5, 0.7],
      ] as const)
        mix(out, small, sr, at, gain)
      return letDown(room(out, sr, 1.8, 3500, 0.12, 1.9), sr, 0.8)
    },
  ),
]

export const places: Sfx1Module[] = [...nature, ...indoors, ...outdoors]
