// SPDX-License-Identifier: Apache-2.0
/**
 * Guitars, basses and keys, and instruments from around the world: phrases written for these
 * files (docs/spec/sound-effects.md); notes are MIDI numbers.
 */
import { buffer, lowpass, mix, shape, svf, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import {
  blend,
  ease,
  key,
  line,
  picks,
  piece,
  pluck,
  soften,
  stray,
  strum,
  type Band,
  type Blown,
  type Pick,
} from './instruments-kit'
import { hiss, ring, room, unit } from './percussion-kit'

// ── guitars and their family ──────────────────────────────────────────

/** an amplifier driven hard, at twice the rate so that the new harmonics do not fold back */
function overdriven(c: Band, seconds: number, notes: Pick[], drive: number): Signal {
  const twice: Band = { ...c, sr: c.sr * 2 }
  const strings = svf(picks(twice, seconds, 'clean', notes, { hard: 2 }), twice.sr, 'high', 110)
  unit(strings)
  for (let i = 0; i < strings.length; i++)
    strings[i] = Math.tanh(drive * strings[i]! + 0.25) - Math.tanh(0.25)
  // the loudspeaker: a bump at 2.4 kHz and nothing above 5
  const bump = svf(strings, twice.sr, 'band', 2400, 1.2)
  mix(strings, bump, twice.sr, 0, 0.8)
  const cab = svf(svf(strings, twice.sr, 'low', 4300, 0.9), twice.sr, 'low', 4600)
  return Float64Array.from({ length: Math.round(seconds * c.sr) }, (_, i) => cab[2 * i] ?? 0)
}

export const guitars: Sfx1Module[] = [
  piece(
    'guitar-major',
    'Guitar strum, major',
    'gtrmajor',
    3.2,
    'guitar, acoustic, chord, happy, warm',
    (c, s) => {
      const x = picks(c, s, 'guitar', strum(0, [43, 47, 50, 55, 59, 67], 1, 0.019), { hard: 5 })
      return room(c, soften(x, 1.5), 0.7, 0.12)
    },
  ),
  piece(
    'guitar-minor',
    'Guitar strum, minor',
    'gtrminor',
    3.4,
    'guitar, acoustic, chord, sad, thoughtful',
    (c, s) => {
      const x = picks(c, s, 'guitar', strum(0, [45, 52, 57, 60, 64], 0.8, 0.042), { hard: 4 })
      return room(c, soften(x, 1.4), 0.9, 0.16)
    },
  ),
  // a finger at half or a third of the string leaves only the harmonics that are still there
  piece(
    'guitar-harmonics',
    'Guitar harmonics',
    'gtrharm',
    3.4,
    'guitar, harmonics, bell, delicate, calm',
    (c, s) => {
      const out = buffer(s, c.sr)
      for (const [i, note] of [62, 67, 71, 76, 74, 83].entries()) {
        const at = [0, 0.24, 0.48, 0.72, 1.08, 1.32][i]!
        const x = ring(c, s - at, [1, 1, 0.9, 2, 0.24, 0.5, 3, 0.09, 0.25, 4, 0.05, 0.12], {
          hz: 440 * 2 ** ((note + stray(c, 0.02) - 69) / 12),
          rise: 0.002,
        })
        mix(out, x, c.sr, at, i === 5 ? 1 : 0.8)
        mix(out, hiss(c, 0.1, [1900, 0.8, 0.12, 0.001, 0.006, 210, 3, 0.05, 0.001, 0.02]), c.sr, at)
      }
      return room(c, soften(out, 1.2), 1.2, 0.2)
    },
  ),
  piece(
    'guitar-picking',
    'Fingerpicked guitar',
    'gtrpick',
    3.4,
    'guitar, acoustic, folk, gentle, travel',
    (c, s) => {
      const notes: Pick[] = [48, 64, 55, 67, 52, 71, 55, 67].map((note, i): Pick => [
        i * 0.19,
        note,
        i % 2 ? 0.7 : 0.9,
      ])
      notes.push(
        [1.52, 41, 0.95],
        [1.52, 69, 0.8],
        [1.71, 57, 0.6],
        [1.9, 72, 0.85],
        [2.09, 60, 0.6],
        [2.28, 67, 0.8],
      )
      return room(c, soften(picks(c, s, 'guitar', notes, { hard: 3 }), 1.5), 0.8, 0.14)
    },
  ),
  piece(
    'electric-guitar',
    'Electric guitar, clean',
    'elgtr',
    3.3,
    'guitar, electric, tremolo, dreamy, chord',
    (c, s) => {
      const x = picks(c, s, 'clean', strum(0, [50, 57, 61, 66, 69, 76], 0.9, 0.055))
      // the amplifier's tremolo
      shape(x, c.sr, (t) => 1 - 0.32 * ease(t, 0.3, 0.7) * (1 - Math.cos(2 * Math.PI * 5.2 * t)))
      return room(c, lowpass(soften(x, 1.3), c.sr, 6000), 1.6, 0.26, 0.3)
    },
  ),
  piece(
    'heavy-guitar',
    'Electric guitar, heavy',
    'heavygtr',
    2.6,
    'guitar, rock, metal, distortion, power',
    (c, s) => {
      const chug = (at: number): Pick[] => [
        [at, 40, 0.9, 0.055],
        [at + 0.003, 47, 0.8, 0.055],
      ]
      const notes = [
        ...chug(0),
        ...chug(0.15),
        ...chug(0.3),
        ...strum(0.6, [43, 50, 55, 62], 1, 0.006),
      ]
      return room(c, overdriven(c, s, notes, 16), 0.5, 0.1)
    },
  ),
  piece(
    'slide-guitar',
    'Slide guitar',
    'slidegtr',
    3.4,
    'guitar, slide, blues, desert, country',
    (c, s) => {
      const out = buffer(s, c.sr)
      const shake = (t: number, from: number) =>
        0.22 * ease(t, from, from + 0.3) * Math.sin(2 * Math.PI * 5.4 * t)
      const slides: [number, number, number, (t: number) => number][] = [
        [0, 57, 0.62, (t) => -3 + 3 * ease(t, 0.06, 0.22)],
        [0.64, 60, 0.5, (t) => 2 * ease(t, 0.12, 0.3)],
        [1.16, 64, 9, (t) => -2 + 2 * ease(t, 0.03, 0.16) + shake(t, 0.3) - 7 * ease(t, 1.35, 2.1)],
      ]
      for (const [at, note, stop, bend] of slides) {
        mix(out, pluck(c, 'guitar', note, s - at, { hard: 3, stop, bend }), c.sr, at)
        // the bar on the wound string
        const rub = (t: number) => Math.min(1, 40 * Math.abs(bend(t + 0.005) - bend(t)))
        mix(out, shape(hiss(c, 1, [2300, 1.4, 0.03, 0.01, 0.6]), c.sr, rub), c.sr, at)
      }
      mix(out, pluck(c, 'guitar', 45, s - 1.16), c.sr, 1.16, 0.6)
      return room(c, soften(out, 1.6), 1, 0.16)
    },
  ),
  piece('slap-bass', 'Slap bass', 'slapbass', 2.2, 'bass, funk, groove, slap, cool', (c, s) => {
    const thumb: Pick[] = [
      [0, 28, 1, 0.19],
      [0.24, 28, 0.7, 0.07],
      [0.6, 31, 0.9, 0.1],
      [0.96, 33, 1, 0.17],
      [1.32, 31, 0.8, 0.1],
      [1.44, 28, 1],
    ]
    const pull: Pick[] = [
      [0.36, 40, 0.95, 0.1],
      [0.84, 38, 0.8, 0.07],
      [1.2, 40, 0.95, 0.08],
    ]
    const out = blend(
      c,
      s,
      [picks(c, s, 'slap', thumb, { hard: 6 }), 1],
      [picks(c, s, 'slap', pull, { hard: 7 }), 0.9],
    )
    for (const [at] of pull) mix(out, hiss(c, 0.05, [3200, 0.7, 0.3, 0.0003, 0.005]), c.sr, at)
    return soften(out, 1.8)
  }),
  piece(
    'walking-bass',
    'Walking double bass',
    'walkbass',
    3.3,
    'bass, jazz, walk, detective, cool',
    (c, s) => {
      const notes = [41, 45, 48, 51, 50, 46, 43, 41].map((note, i): Pick => [
        i * 0.34,
        note,
        i % 2 ? 0.95 : 0.85,
        i < 7 ? 0.32 : 2,
      ])
      // a skipped note leads into the third beat
      notes.push([5 * 0.34 + 0.225, 38, 0.45, 0.06])
      const x = picks(c, s, 'dbpizz', notes, { hard: 14 })
      // the growl of a close microphone, which small loudspeakers need to show the notes
      mix(x, svf(x, c.sr, 'band', 650, 0.6), c.sr, 0, 2.2)
      return room(c, soften(x, 2), 0.4, 0.09)
    },
  ),
  piece(
    'banjo-roll',
    'Banjo roll',
    'banjo',
    2.6,
    'banjo, country, bluegrass, farm, cheerful',
    (c, s) => {
      const roll = [55, 59, 67, 62, 59, 67, 55, 62, 57, 60, 67, 62, 54, 60, 62, 67]
      const notes = roll.map((note, i): Pick => [
        i * 0.108,
        note,
        i % 8 === 0 || i % 8 === 3 ? 1 : 0.78,
      ])
      notes.push(...strum(16 * 0.108, [55, 59, 62, 67], 1, 0.014))
      return room(c, soften(picks(c, s, 'banjo', notes), 1.8), 0.4, 0.1)
    },
  ),
  piece(
    'ukulele-strum',
    'Ukulele strum',
    'ukulele',
    2.5,
    'ukulele, beach, sunny, cheerful, holiday',
    (c, s) => {
      const first = [67, 60, 64, 72]
      const then = [69, 60, 65, 69]
      const up = (notes: number[]) => [...notes].reverse().slice(0, 3)
      const notes = [
        ...strum(0, first, 1, 0.012, 0.27),
        ...strum(0.28, first, 0.8, 0.011, 0.15),
        ...strum(0.44, up(first), 0.65, 0.01, 0.25),
        ...strum(0.72, up(then), 0.7, 0.01, 0.12),
        ...strum(0.84, then, 0.95, 0.012, 0.15),
        ...strum(1, up(then), 0.65, 0.01, 0.11),
        ...strum(1.12, first, 1, 0.022),
      ]
      return room(c, soften(picks(c, s, 'ukulele', notes, { hard: 2 }), 1.7), 0.4, 0.1)
    },
  ),
  piece(
    'mandolin-tremolo',
    'Mandolin tremolo',
    'mandolin',
    3,
    'mandolin, italy, romantic, tremolo, dinner',
    (c, s) => {
      return room(
        c,
        soften(
          tremolo(
            c,
            s,
            'mandolin',
            [
              [0, 69],
              [0.75, 72],
              [1.12, 71],
              [1.5, 76],
            ],
            13.5,
            2.45,
          ),
          1.6,
        ),
        0.8,
        0.16,
      )
    },
  ),
]

/** quick strokes that hold a melody: each pitch is plucked in three takes */
function tremolo(
  c: Band,
  seconds: number,
  name: 'mandolin' | 'pipa',
  melody: [at: number, note: number][],
  rate: number,
  end: number,
): Signal {
  const out = buffer(seconds, c.sr)
  let t = 0
  for (const [i, [at, note]] of melody.entries()) {
    const until = melody[i + 1]?.[0] ?? end
    const strokes = [0, -2, 1].map((hard) => pluck(c, name, note, 0.7, { hard, stop: 0.16 }))
    t = at
    for (let k = 0; t < until - 0.02; k++) {
      const push = 0.55 + 0.35 * Math.sin((Math.PI * (t - at)) / (until - at))
      mix(out, strokes[k % 3]!, c.sr, t, (k ? push : 0.95) * (1 + stray(c, 0.08)))
      t += (1 + stray(c, 0.06)) / rate
    }
  }
  mix(out, pluck(c, name, melody.at(-1)![1], seconds - t), c.sr, t, 0.9)
  return out
}

// ── keys ──────────────────────────────────────────────────────────────

/** a musette pair of reeds, a little apart */
const reeds = (c: Band, seconds: number, notes: Blown[]) =>
  blend(
    c,
    seconds,
    [line(c, seconds, 'accordion', notes, { rise: 0.025, tail: 0.04, dark: 0.7, cents: -5 }), 0.6],
    [line(c, seconds, 'accordion', notes, { rise: 0.025, tail: 0.04, dark: 0.7, cents: 6 }), 0.6],
  )

export const keys: Sfx1Module[] = [
  piece(
    'piano-bright',
    'Piano chord, bright',
    'pnobrite',
    3.4,
    'piano, chord, positive, open, logo',
    (c, s) => {
      const notes = [36, 48, 55, 62, 64, 67, 76].map((note, i): Pick => [
        0.004 * i,
        note,
        i < 2 ? 0.8 : 0.9,
      ])
      return room(c, soften(picks(c, s, 'piano', notes, { hard: 3 }), 1.5), 1.6, 0.2)
    },
  ),
  piece(
    'piano-sad',
    'Piano chord, sad',
    'pnosad',
    3.5,
    'piano, sad, slow, minor, memory',
    (c, s) => {
      const notes: Pick[] = [
        [0, 45, 0.8],
        [0.03, 52, 0.55],
        [0.36, 60, 0.6],
        [0.72, 64, 0.62],
        [1.08, 71, 0.85],
        [1.8, 69, 0.75],
      ]
      return room(c, soften(picks(c, s, 'piano', notes, { hard: -2 }), 1.4), 2, 0.26, 0.6)
    },
  ),
  piece(
    'piano-low',
    'Low piano hit',
    'pnolow',
    3.5,
    'piano, dark, dramatic, deep, suspense',
    (c, s) => {
      const x = picks(
        c,
        s,
        'piano',
        [
          [0, 26, 1],
          [0.002, 33, 0.7],
          [0.004, 38, 0.8],
        ],
        { hard: 3 },
      )
      return room(c, soften(x, 1.8), 2.4, 0.24, 0.5)
    },
  ),
  piece(
    'electric-piano',
    'Electric piano chord',
    'elpiano',
    3.4,
    'electric piano, soul, smooth, warm, chord',
    (c, s) => {
      const out = buffer(s, c.sr)
      for (const [i, note] of [38, 53, 57, 60, 64, 69].entries())
        mix(out, key(c, 'epiano', note, s, 0.75, { index: 3 }), c.sr, i * 0.016, i ? 0.8 : 0.5)
      shape(out, c.sr, (t) => 1 - 0.2 * (1 - Math.cos(2 * Math.PI * 4.6 * t)))
      return room(c, soften(out, 1.4), 0.9, 0.12)
    },
  ),
  piece(
    'harpsichord-flourish',
    'Harpsichord flourish',
    'harpsi',
    2.9,
    'harpsichord, baroque, palace, old, elegant',
    (c, s) => {
      const run = [69, 71, 73, 74, 76, 78, 79, 81, 79, 78, 79, 81]
      const notes = run.map((note, i): Pick => [i * 0.075, note, 0.8, 0.085])
      notes.push([0.9, 83, 0.8, 0.055], [0.955, 81, 0.8, 0.3])
      notes.push(...strum(1.2, [50, 57, 62, 66, 69, 74], 0.85, 0.028))
      return room(c, soften(picks(c, s, 'harpsi', notes), 1.6), 1, 0.17)
    },
  ),
  piece(
    'accordion-waltz',
    'Accordion waltz',
    'accordio',
    3,
    'accordion, paris, cafe, waltz, street',
    (c, s) => {
      const beat = 0.31
      const tune: Blown[] = [
        [0, 76, 0.55, 0.8],
        [0.62, 79, 0.27, 0.75],
        [0.93, 77, 0.29, 0.8, 0, 0.012],
        [1.24, 74, 0.27, 0.75],
        [1.55, 71, 0.27, 0.8],
        [1.86, 72, 0.9, 0.9],
      ]
      const out = blend(c, s, [reeds(c, s, tune), 1])
      const bass: Blown[] = [
        [0, 48, 0.24, 0.9],
        [3 * beat, 43, 0.24, 0.9],
        [6 * beat, 48, 0.85, 0.9],
      ]
      mix(out, line(c, s, 'accordion', bass, { rise: 0.02, tail: 0.05 }), c.sr, 0, 0.8)
      for (const [k, chord] of [
        [60, 64, 67],
        [59, 65, 67],
      ].entries())
        for (const note of chord)
          mix(
            out,
            reeds(
              c,
              s,
              [1, 2].map((b): Blown => [(3 * k + b) * beat, note, 0.13, 0.7]),
            ),
            c.sr,
            0,
            0.42,
          )
      for (const note of [60, 64, 67])
        mix(out, reeds(c, s, [[1.86, note, 0.85, 0.7]]), c.sr, 0, 0.42)
      return room(c, unit(out), 0.7, 0.13)
    },
  ),
]

// ── from around the world ─────────────────────────────────────────────

export const world: Sfx1Module[] = [
  piece('sitar', 'Sitar', 'sitar', 3.5, 'sitar, india, raga, meditation, drone', (c, s) => {
    const out = buffer(s, c.sr)
    const notes: [number, number, number, number, ((t: number) => number)?][] = [
      [0, 60, 0.9, 0.5],
      [0.42, 64, 0.8, 0.3],
      [
        0.66,
        65,
        1,
        9,
        (t) => 2 * ease(t, 0.14, 0.32) - 2 * ease(t, 0.52, 0.72) + 0.12 * Math.sin(38 * t),
      ],
      [1.5, 64, 0.8, 0.22],
      [1.68, 61, 0.8, 0.22],
      [1.86, 60, 1, 9],
    ]
    for (const [at, note, force, stop, bend] of notes)
      mix(out, pluck(c, 'sitar', note, s - at, { hard: 3, stop, bend }), c.sr, at, force)
    for (const [at, note] of [
      [0, 48],
      [1.86, 48],
      [2.06, 72],
      [2.18, 72],
    ] as const)
      mix(out, pluck(c, 'sitar', note, s - at, { hard: 2 }), c.sr, at, 0.4)
    // the strings underneath answer what is in tune with them
    const under = ring(
      c,
      s,
      [60, 67, 72, 76, 79, 84].flatMap((n) => [440 * 2 ** ((n - 69) / 12), 0.05, 1.6]),
      { rise: 0.5 },
    )
    return room(c, soften(blend(c, s, [unit(out), 1], [under, 0.5]), 1.5), 0.9, 0.12)
  }),
  piece('oud', 'Oud', 'oud', 2.9, 'oud, arabic, desert, bazaar, middle east', (c, s) => {
    // the third step lies between major and minor
    const notes: Pick[] = [
      [0, 55, 0.9],
      [0.17, 53, 0.75],
      [0.34, 51.5, 0.8],
      [0.51, 53, 0.75, 0.16],
      [0.68, 51.5, 0.85, 0.09],
      [0.765, 51.5, 0.6, 0.08],
      [0.85, 50, 0.85],
      [1.02, 51.5, 0.75, 0.16],
      [1.19, 50, 0.75, 0.16],
      [1.36, 48, 0.95],
      [1.38, 43, 0.8],
    ]
    return room(c, soften(picks(c, s, 'oud', notes, { hard: 4 }), 1.6), 0.7, 0.13)
  }),
  piece('koto-run', 'Koto run', 'koto', 2.7, 'koto, japan, run, garden, temple', (c, s) => {
    const run = [81, 77, 76, 72, 71, 69, 65, 64, 60, 59]
    const notes = run.map((note, i): Pick => [i * 0.062, note, 0.6 + 0.02 * i])
    const out = picks(c, s, 'koto', notes)
    // the left hand presses the string behind the bridge
    const press = (t: number) => ease(t, 0.12, 0.26) - ease(t, 0.45, 0.62)
    mix(out, pluck(c, 'koto', 76, s - 0.95, { hard: 2, bend: press }), c.sr, 0.95)
    mix(
      out,
      picks(c, s, 'koto', [
        [0.95, 57, 0.8],
        [1.75, 71, 0.8],
        [1.77, 64, 0.8],
      ]),
      c.sr,
    )
    return room(c, soften(out, 1.6), 1, 0.17)
  }),
  piece(
    'guzheng-run',
    'Guzheng run',
    'guzheng',
    3.4,
    'guzheng, china, zither, river, elegant',
    (c, s) => {
      const scale = [50, 52, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78]
      let t = 0
      const notes = scale.map((note, i): Pick => {
        const at = t
        t += 0.075 - 0.003 * i
        return [at, note, 0.55 + 0.025 * i]
      })
      const out = picks(c, s, 'guzheng', notes)
      const sway = (u: number) => 0.45 * ease(u, 0.15, 0.4) * Math.sin(2 * Math.PI * 5 * u)
      mix(out, pluck(c, 'guzheng', 81, s - t - 0.05, { hard: 2, bend: sway }), c.sr, t + 0.05)
      mix(
        out,
        picks(c, s, 'guzheng', [
          [t + 0.05, 50, 0.7],
          [t + 0.75, 78, 0.8],
          [t + 0.95, 74, 0.85],
          [t + 0.96, 57, 0.6],
        ]),
        c.sr,
      )
      return room(c, soften(out, 1.6), 1.3, 0.2)
    },
  ),
  piece(
    'shamisen',
    'Shamisen',
    'shamisen',
    2.6,
    'shamisen, japan, theatre, samurai, sharp',
    (c, s) => {
      // slow strokes that run together, as the theatre does before an entrance
      const notes: Pick[] = [0, 0.4, 0.7, 0.93, 1.1, 1.23, 1.33, 1.41].map((at, i) => [
        at,
        57,
        0.75 + 0.03 * i,
      ])
      notes.push([1.56, 62, 1, 0.16], [1.74, 63, 0.95, 0.2], [1.96, 57, 1], [1.965, 50, 0.9])
      return room(c, soften(picks(c, s, 'shamisen', notes, { hard: 2 }), 1.8), 0.5, 0.11)
    },
  ),
  piece('pipa-tremolo', 'Pipa tremolo', 'pipa', 3, 'pipa, china, tremolo, lute, story', (c, s) => {
    return room(
      c,
      soften(
        tremolo(
          c,
          s,
          'pipa',
          [
            [0, 69],
            [0.7, 74],
            [1.05, 72],
            [1.4, 69],
          ],
          17,
          2.2,
        ),
        1.7,
      ),
      0.8,
      0.14,
    )
  }),
  piece('erhu-glide', 'Erhu glide', 'erhu', 3.5, 'erhu, china, sad, fiddle, longing', (c, s) => {
    const notes: Blown[] = [
      [0, 69, 0.55, 0.8, -1.2],
      [0.55, 76, 0.7, 1, 0, 0.16],
      [1.25, 74, 0.16, 0.85, 0, 0.05],
      [1.41, 69, 0.34, 0.85, 0, 0.1],
      [1.75, 71, 0.3, 0.8, 0, 0.08],
      [2.05, 64, 1.05, 0.85, 0, 0.16],
    ]
    const x = line(c, s, 'erhu', notes, {
      rise: 0.08,
      tail: 0.18,
      dark: 1.2,
      open: 0.08,
      vibrato: [34, 5.7, 0.12],
      air: [2700, 0.6, 0.045],
    })
    return room(c, unit(x), 1.5, 0.2)
  }),
  piece('kora-run', 'Kora run', 'kora', 3, 'kora, africa, harp, sunrise, gentle', (c, s) => {
    const run = [77, 74, 76, 72, 74, 70, 72, 69, 70, 67, 69, 65, 67, 65]
    const notes = run.map((note, i): Pick => [i * 0.098, note, i % 2 ? 0.75 : 0.95])
    notes.push(
      [0, 53, 0.85],
      [0.588, 58, 0.75],
      [1.176, 48, 0.75],
      [1.47, 53, 0.9],
      [1.6, 60, 0.7],
      [1.73, 69, 0.8],
      [1.86, 72, 0.8],
      [1.99, 77, 0.9],
    )
    return room(c, soften(picks(c, s, 'kora', notes, { hard: 4 }), 1.7), 0.8, 0.15)
  }),
]
