// SPDX-License-Identifier: Apache-2.0
/** Gongs, small cymbals, tuned percussion and bells (docs/spec/sound-effects.md). */
import { buffer, hit, mix, shape, tone, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { midi } from './kit'
import {
  blend,
  hiss,
  near,
  place,
  plate,
  ring,
  roll,
  room,
  sound,
  unit,
  type Hit,
  type Modes,
  type Room,
} from './percussion-kit'

/** a note of tuned metal or wood: its modes as ratios, and the mallet's touch */
const note =
  (c: Room, seconds: number, modes: Modes, touch: number[], rise = 0) =>
  (n: number): Signal =>
    blend(c, [ring(c, seconds, modes, { hz: midi(n), rise }), 1], [hiss(c, 0.1, touch), 1])

/** notes as time, MIDI note, gain, and so on */
function tune(c: Room, seconds: number, play: (n: number) => Signal, list: number[]): Signal {
  const hits: Hit[] = []
  for (let i = 0; i < list.length; i += 3) hits.push([list[i]!, play(list[i + 1]!), list[i + 2]!])
  return place(c, seconds, hits)
}

const FINGER_CYMBALS: Modes = [2790, 0.7, 0.62, 4630, 0.4, 0.4, 7420, 0.5, 0.28, 10300, 0.22, 0.15]
const SMALL_GONG: Modes = [
  233, 0.6, 1, 342, 0.7, 0.95, 531, 0.55, 0.8, 688, 0.4, 0.7, 871, 0.34, 0.6,
]
// prettier-ignore
const OPERA_GONG = [
  [630, 1, 0.42], [1010, 0.35, 0.3], [1295, 0.5, 0.28], [1880, 0.32, 0.2], [2570, 0.3, 0.15],
  [3700, 0.2, 0.1],
]
// hum, prime, minor third, fifth and octave: the partials a founder tunes
// prettier-ignore
const CHURCH_BELL: Modes = [
  131, 0.45, 2.6, 262, 0.5, 1.5, 314, 0.75, 1.5, 393, 0.22, 0.8, 524, 1, 1, 659, 0.24, 0.5,
  786, 0.5, 0.55, 1092, 0.4, 0.36, 1431, 0.28, 0.24, 1790, 0.2, 0.17, 2180, 0.13, 0.12,
]
// prettier-ignore
const HAND_BELL: Modes = [
  1244, 0.6, 0.36, 2050, 0.3, 0.26, 2930, 0.8, 0.28, 4480, 0.4, 0.17, 6170, 0.3, 0.1,
]
// prettier-ignore
const SHIPS_BELL: Modes = [
  446, 0.3, 1.5, 905, 0.7, 1, 1088, 0.55, 0.9, 1375, 0.2, 0.6, 1822, 1, 0.75, 2710, 0.5, 0.42,
  3725, 0.34, 0.26, 4880, 0.2, 0.15,
]
// pairs a hertz or two apart: the slow throb that temple bells are cast for
// prettier-ignore
const TEMPLE_BELL: Modes = [
  128, 1, 3, 129.4, 0.4, 3, 217, 0.5, 1.9, 218.7, 0.35, 1.9, 332, 0.42, 1.2, 334.2, 0.25, 1.2,
  471, 0.26, 0.8, 628, 0.2, 0.5, 829, 0.13, 0.3,
]

export const tuned: Sfx1Module[] = [
  sound(
    'finger-cymbals',
    'Finger cymbals',
    'fingcymb',
    2,
    'zills, ting, meditation, small bell',
    (c, s) =>
      // two thick little plates that are never quite the same: they beat
      blend(
        c,
        [ring(c, s, FINGER_CYMBALS, { split: 0.0021 }), 1],
        [hiss(c, 0.05, [8000, 0.7, 0.2, 0.0003, 0.003]), 1],
      ),
  ),
  sound('small-gong', 'Small gong', 'gongsmal', 3.2, 'asian, metal, announce, dinner', (c, s) =>
    blend(
      c,
      [ring(c, s, SMALL_GONG, { rise: 0.008, split: 0.004 }), 0.7],
      // the soft beater's energy climbs into the plate's upper modes
      [plate(c, s, 1000, 5200, 60, (hz) => 700 / hz, 0.07), 0.5],
      [hiss(c, 0.2, [520, 0.7, 0.3, 0.002, 0.014]), 1],
    ),
  ),
  sound(
    'opera-gong',
    'Opera gong',
    'opergong',
    1.9,
    'chinese, peking opera, luo, rising',
    (c, s) => {
      const out = buffer(s, c.sr)
      // the small gong's domed face stiffens as it settles, so its note slides up
      for (const [hz, amp, tau] of OPERA_GONG) {
        const up = (t: number) => hz! * (1 - 0.17 * Math.exp(-t / 0.12))
        mix(out, tone(out.length, c.sr, up, hit(0.0015, tau!)), c.sr, 0, amp!)
      }
      mix(out, hiss(c, 0.25, [2400, 0.6, 0.4, 0.0005, 0.018]), c.sr)
      return room(c, out, 0.8, 0.12)
    },
  ),
  sound(
    'opera-cymbals',
    'Opera cymbals',
    'opercymb',
    1.7,
    'chinese, peking opera, clash, bo',
    (c, s) => {
      // small heavy cymbals clashed and held against each other, the last pair left ringing
      const clash = (tau: number) =>
        unit(
          blend(
            c,
            [plate(c, 1, 640, 7800, 70, (hz) => tau * (1500 / (hz + 700)) ** 0.5, 0.001), 0.8],
            [hiss(c, 1, [1700, 0.8, 0.16, 0.001, tau * 0.8, 4300, 0.8, 0.24, 0.001, tau * 0.6]), 1],
          ),
        )
      const hits: Hit[] = [
        [0, clash(0.05), 0.75],
        [0.17, clash(0.05), 0.7],
        [0.34, clash(0.06), 0.85],
        [0.68, clash(0.24), 1],
      ]
      return room(c, place(c, s, hits), 0.7, 0.12)
    },
  ),
  sound('bell-tree', 'Bell tree', 'belltree', 3, 'magic, glissando, shimmer, dream', (c, s) => {
    // a rod drawn down a stack of nested cups, each a little larger than the last
    const cups: Hit[] = []
    let t = 0
    for (let i = 0; i < 26; i++) {
      const hz = 5400 * 0.952 ** i * near(c, 0.012)
      const cup = ring(c, 1.6, [1, 1, 0.42, 1.73, 0.3, 0.2, 2.65, 0.25, 0.12], { hz })
      cups.push([t, cup, 0.35 + 0.012 * i])
      t += 0.052 * near(c, 0.2)
    }
    return room(c, place(c, s, cups), 1.4, 0.16, 0.2)
  }),

  sound('crotales', 'Crotales', 'crotales', 3.2, 'antique cymbals, bright, bell, pure', (c, s) => {
    const disc = note(
      c,
      s,
      [1, 1, 1.1, 1.996, 0.45, 0.75, 3.42, 0.12, 0.3],
      [7000, 0.8, 0.2, 0.0003, 0.002],
    )
    return room(c, tune(c, s, disc, [0, 96, 0.8, 0.42, 103, 0.7]), 1.6, 0.12, 0.2)
  }),
  sound(
    'glockenspiel',
    'Glockenspiel',
    'glockens',
    2.4,
    'bells, bright, notes, happy, child',
    (c, s) => {
      const bar = note(
        c,
        2,
        [1, 1, 0.6, 2.76, 0.28, 0.18, 5.4, 0.13, 0.07],
        [6000, 0.8, 0.12, 0.0003, 0.002],
      )
      const notes = [0, 91, 0.8, 0.13, 95, 0.8, 0.26, 98, 0.85, 0.39, 103, 1]
      return room(c, tune(c, s, bar, notes), 1, 0.1, 0.2)
    },
  ),
  sound('marimba', 'Marimba', 'marimba', 1.7, 'wood, notes, warm, tropical, mallet', (c, s) => {
    // the arch under each bar tunes its overtone to two octaves; low bars ring longer
    const bar = (n: number) => {
      const tau = 0.2 * 2 ** ((60 - n) / 16)
      const modes = [1, 1, tau, 3.98, 0.16, tau * 0.3, 9.9, 0.07, tau * 0.12]
      return note(c, 1.2, modes, [700, 0.8, 0.07, 0.001, 0.008], 0.0015)(n)
    }
    const notes = [
      0, 57, 0.9, 0.15, 64, 0.8, 0.3, 69, 0.85, 0.45, 66, 0.7, 0.6, 73, 1, 0.6, 57, 0.7,
    ]
    return room(c, tune(c, s, bar, notes), 0.8, 0.12)
  }),
  sound(
    'vibraphone',
    'Vibraphone',
    'vibraph',
    3.3,
    'jazz, chord, dreamy, mellow, mallet',
    (c, s) => {
      const bar = note(
        c,
        s,
        [1, 1, 1.6, 4, 0.2, 0.48, 10, 0.09, 0.19],
        [800, 0.8, 0.02, 0.001, 0.006],
        0.002,
      )
      const out = tune(c, s, bar, [0, 53, 0.8, 0.025, 60, 0.7, 0.05, 64, 0.7, 0.075, 67, 0.75])
      // the motor's discs open and close the resonators
      shape(out, c.sr, (t) => 0.78 + 0.22 * Math.cos(2 * Math.PI * 5.4 * t))
      return room(c, out, 1.4, 0.14)
    },
  ),
  sound('celesta', 'Celesta', 'celesta', 2.4, 'magic, fairy, sweet, notes, bells', (c, s) => {
    // felt hammers on steel plates over wooden boxes: nearly a pure tone
    const key = note(
      c,
      1.8,
      [1, 1, 0.65, 3, 0.06, 0.06, 3.77, 0.045, 0.12],
      [900, 0.8, 0.035, 0.001, 0.007],
      0.001,
    )
    const notes = [79, 86, 83, 90, 88, 95].flatMap((n, i) => [i * 0.14, n, 0.8])
    return room(c, tune(c, s, key, notes), 1.4, 0.16)
  }),
  sound('handpan', 'Handpan', 'handpan', 3.4, 'hang, meditation, calm, steel, notes', (c, s) => {
    // each field is tuned to its note, the octave and the twelfth
    const field = note(
      c,
      2.8,
      [1, 1, 1, 2.003, 0.62, 0.7, 2.996, 0.34, 0.5, 4.9, 0.05, 0.08],
      [480, 0.7, 0.09, 0.002, 0.012],
      0.003,
    )
    const notes = [0, 50, 1, 0.3, 57, 0.65, 0.6, 60, 0.7, 0.9, 65, 0.75, 1.2, 62, 0.7]
    return room(c, tune(c, s, field, notes), 1.6, 0.2)
  }),
  sound(
    'steelpan',
    'Steelpan',
    'steelpan',
    1.9,
    'caribbean, steel drum, island, summer',
    (c, s) => {
      const field = note(c, 1.1, [1, 1, 0.26], [1900, 0.7, 0.07, 0.0008, 0.01], 0.002)
      // the field drives its octave and upper partials after the stroke, not with it
      const upper = [2.004, 0.75, 0.17, 3.01, 0.34, 0.12, 4.03, 0.4, 0.1, 5.05, 0.26, 0.07]
      const pan = (n: number) =>
        blend(
          c,
          [field(n), 1],
          [ring(c, 1.1, upper, { hz: midi(n), rise: 0.018, split: 0.003 }), 1],
        )
      const notes = [
        0, 67, 0.8, 0.18, 71, 0.7, 0.36, 74, 0.8, 0.54, 79, 0.7, 0.72, 76, 0.75, 0.9, 79, 0.95,
      ]
      return room(c, tune(c, s, pan, notes), 0.8, 0.14)
    },
  ),
  sound('music-box', 'Music box', 'musbox', 3.3, 'lullaby, child, toy, nostalgic, baby', (c, s) => {
    // plucked steel teeth: a clear tone, a clamped bar's far overtone, the pin's tick
    const tooth = note(
      c,
      1.8,
      [1, 1, 0.36, 2, 0.07, 0.25, 6.27, 0.13, 0.03],
      [5200, 0.9, 0.09, 0.0003, 0.003],
      0.0006,
    )
    // the spring is running down
    const at = (i: number) => 0.193 * i + 0.007 * i * i
    const notes = [84, 91, 88, 93, 91, 86, 89, 88, 84].flatMap((n, i) => [
      at(i),
      n,
      i % 3 ? 0.75 : 0.95,
    ])
    notes.push(0, 72, 0.6, at(3), 76, 0.5, at(8), 72, 0.7)
    return room(c, tune(c, s, tooth, notes), 0.6, 0.1, 0.3)
  }),

  sound(
    'church-bell',
    'Church bell, one stroke',
    'churchbl',
    3.5,
    'tower, toll, wedding, cathedral, hour',
    (c, s) => {
      const clapper = hiss(c, 0.17, [1900, 0.6, 0.35, 0.0006, 0.012])
      return room(
        c,
        blend(c, [ring(c, s, CHURCH_BELL, { split: 0.0016 }), 1], [clapper, 1]),
        2.4,
        0.16,
      )
    },
  ),
  sound(
    'hand-bell',
    'School hand bell',
    'handbell',
    2.5,
    'class, ring, teacher, attention, shake',
    (c, s) => {
      // the clapper meets the two sides of the mouth in turn
      const sides = [1, 1.0025].map((hz) =>
        blend(
          c,
          [ring(c, 1.4, HAND_BELL, { hz, split: 0.0028 }), 1],
          [hiss(c, 0.05, [5200, 0.7, 0.3, 0.0003, 0.003]), 1],
        ),
      )
      const shaken = roll(
        c,
        0,
        1.6,
        () => 6.6,
        sides,
        () => 0.8,
      )
      return room(c, place(c, s, shaken), 0.8, 0.12)
    },
  ),
  sound(
    'ships-bell',
    "Ship's bell",
    'shipbell',
    3,
    'boat, harbour, brass, nautical, watch',
    (c, s) => {
      const blow = blend(
        c,
        [ring(c, s, SHIPS_BELL, { split: 0.0019 }), 1],
        [hiss(c, 0.1, [3600, 0.7, 0.35, 0.0004, 0.006]), 1],
      )
      // bells are struck in pairs
      return room(
        c,
        place(c, s, [
          [0, blow, 0.85],
          [0.36, blow, 1],
        ]),
        0.7,
        0.09,
      )
    },
  ),
  sound(
    'temple-bell',
    'Temple bell',
    'templbel',
    3.5,
    'buddhist, japanese, monastery, zen, deep',
    (c, s) => {
      // a hung log strikes it: no hard attack
      const log = hiss(c, 0.35, [260, 0.8, 0.3, 0.003, 0.025, 700, 0.8, 0.1, 0.002, 0.012])
      return room(c, blend(c, [ring(c, s, TEMPLE_BELL, { rise: 0.007 }), 1], [log, 1]), 2.6, 0.2)
    },
  ),
]
