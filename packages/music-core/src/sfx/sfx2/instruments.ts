// SPDX-License-Identifier: Apache-2.0
/**
 * Short phrases and chords, one instrument each, for films, slides and logos
 * (docs/spec/sound-effects.md). All of them are written for these files; notes are MIDI numbers.
 */
import { buffer, mix, shape, svf, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import {
  blend,
  ease,
  echo,
  key,
  line,
  picks,
  piece,
  pluck,
  section,
  soften,
  stray,
  strum,
  type Band,
  type Blown,
  type Breath,
  type Pick,
} from './instruments-kit'
import { guitars, keys, world } from './instruments-plucked'
import { around, hiss, ring, room, skin, takes, unit } from './percussion-kit'

// ── strings and brass ─────────────────────────────────────────────────

const BOW: Breath = { rise: 0.05, tail: 0.09, dark: 1.3, open: 0.09, vibrato: [11, 5.6, 0.2] }
type Bow = 'cello' | 'viola' | 'violin'
const bowed = (note: number): Bow => (note < 53 ? 'cello' : note < 62 ? 'viola' : 'violin')

/** a chord of the string section, swelling by `force` */
function strings(
  c: Band,
  seconds: number,
  chord: number[],
  length: number,
  breath: Breath,
  players = 3,
) {
  const out = buffer(seconds, c.sr)
  for (const note of chord)
    mix(
      out,
      section(c, seconds, bowed(note), [[0, note, length, 0.95]], players, {
        ...breath,
        air: [2600, 0.7, 0.02],
      }),
      c.sr,
    )
  return out
}

const orchestra: Sfx1Module[] = [
  piece(
    'plucked-strings',
    'Plucked strings',
    'plucked',
    2.2,
    'strings, pizzicato, playful, comedy, light',
    (c, s) => {
      const out = buffer(s, c.sr)
      const tune: [number, number][] = [
        [0, 74],
        [0.18, 67],
        [0.36, 72],
        [0.54, 66],
        [0.9, 67],
        [1.26, 79],
      ]
      // four players, never quite together
      for (let i = 0; i < 4; i++)
        for (const [at, note] of tune)
          mix(
            out,
            pluck(c, 'pizz', note + stray(c, 0.06), 1, { hard: 2 }),
            c.sr,
            at + Math.abs(stray(c, 0.012)),
            0.45,
          )
      const low: Pick[] = [
        [0, 43, 1],
        [0.36, 50, 0.8],
        [0.72, 45, 0.8],
        [0.9, 43, 0.9],
        [1.26, 43, 1],
      ]
      mix(out, picks(c, s, 'dbpizz', low, { hard: 5 }), c.sr, 0, 0.6)
      mix(
        out,
        picks(c, s, 'pizz', [
          [0.9, 59, 0.7],
          [0.91, 62, 0.7],
          [1.26, 59, 0.8],
          [1.265, 67, 0.8],
        ]),
        c.sr,
      )
      return room(c, soften(out, 1.7), 1.1, 0.22)
    },
  ),
  piece(
    'string-tremolo',
    'String tremolo',
    'strtrem',
    3.3,
    'strings, tremolo, tension, suspense, thriller',
    (c, s) => {
      const x = strings(c, s, [50, 56, 62, 65, 71], 2.7, {
        ...BOW,
        rise: 0.014,
        tail: 0.1,
        tremble: 14,
        vibrato: [0, 5, 0],
      })
      shape(x, c.sr, (t) => 0.18 + 0.82 * ease(t, 0, 2.6) ** 1.4)
      return room(c, unit(x), 1.5, 0.2)
    },
  ),
  piece(
    'string-swell',
    'Warm string swell',
    'strswell',
    3.5,
    'strings, warm, emotional, orchestra, hope',
    (c, s) => {
      const x = strings(c, s, [41, 48, 57, 60, 64, 67], 2.6, {
        ...BOW,
        rise: 0.12,
        tail: 0.5,
        dark: 1.6,
        open: 0.5,
      })
      shape(x, c.sr, (t) => 0.2 + 0.8 * Math.sin((Math.PI / 2) * Math.min(1, t / 1.7)) ** 2)
      return room(c, unit(x), 2, 0.26)
    },
  ),
  piece(
    'string-pulse-loop',
    'Driving strings',
    'strpulse',
    4,
    'strings, ostinato, action, news, urgent',
    (c, s) => {
      const step = s / 16
      const low = [50, 50, 57, 50, 58, 50, 57, 50, 48, 48, 55, 48, 57, 48, 55, 52]
      const high = [74, 74, 77, 74, 77, 74, 76, 74, 72, 72, 76, 72, 76, 72, 74, 73]
      const short: Breath = { rise: 0.01, tail: 0.05, dark: 1, open: 0.018, air: [2800, 0.7, 0.05] }
      const part = (notes: number[]) =>
        // the last stroke leads back into the first
        notes.map((note, i): Blown => [
          i * step,
          note,
          i === 15 ? 0.2 : 0.13,
          i % 4 === 0 && i !== 8 ? 1 : i === 15 ? 0.6 : i === 8 ? 1.1 : 0.7,
        ])
      const out = blend(
        c,
        s + 1,
        [section(c, s + 1, 'cello', part(low), 3, short), 1],
        [section(c, s + 1, 'violin', part(high), 2, short), 0.6],
      )
      return around(c, unit(room(c, out, 0.8, 0.16)), s)
    },
  ),
  piece('cello-solo', 'Solo cello', 'cello', 3.5, 'cello, sad, solo, emotional, drama', (c, s) => {
    const notes: Blown[] = [
      [0, 50, 0.72, 0.75],
      [0.72, 57, 0.62, 0.9, 0, 0.07],
      [1.34, 58, 0.22, 0.9, 0, 0.03],
      [1.56, 57, 0.24, 0.8, 0, 0.03],
      [1.8, 53, 1.15, 0.85, 0, 0.09],
    ]
    const x = line(c, s, 'cello', notes, {
      rise: 0.09,
      tail: 0.22,
      dark: 1.1,
      open: 0.1,
      vibrato: [22, 5.3, 0.14],
      air: [1500, 0.7, 0.03],
    })
    return room(c, unit(x), 1.8, 0.24)
  }),
  piece(
    'horn-call',
    'Horn call',
    'horncall',
    3,
    'french horn, hunt, noble, adventure, mountains',
    (c, s) => {
      const notes: Blown[] = [
        [0, 53, 0.24, 0.8, -0.5],
        [0.3, 60, 0.46, 0.95, -0.7],
        [0.84, 58, 0.14, 0.75],
        [1.02, 60, 0.14, 0.8],
        [1.2, 65, 1.15, 1, -0.8],
      ]
      const x = section(c, s, 'horn', notes, 3, {
        rise: 0.045,
        tail: 0.12,
        dark: 2.4,
        open: 0.08,
        air: [700, 0.8, 0.012],
      })
      return room(c, unit(x), 2.2, 0.32, 0.5)
    },
  ),
  piece(
    'muted-trumpet',
    'Muted trumpet',
    'mutedtpt',
    2.7,
    'trumpet, mute, jazz, night, noir',
    (c, s) => {
      const notes: Blown[] = [
        [0, 67, 0.13, 0.85, -0.8],
        [0.2, 70, 0.46, 1, -1.2],
        [0.72, 69, 0.1, 0.75],
        [0.86, 67, 0.13, 0.8],
        [1.06, 62, 1.05, 0.95, -0.8],
      ]
      const x = line(c, s, 'muted', notes, {
        rise: 0.022,
        tail: 0.09,
        dark: 1.8,
        open: 0.035,
        vibrato: [24, 5.2, 0.3],
        air: [3200, 0.9, 0.025],
      })
      return room(c, unit(x), 1.2, 0.2)
    },
  ),
  piece(
    'brass-stab',
    'Brass stab',
    'brasstab',
    1.2,
    'brass, trumpet, funk, accent, show',
    (c, s) => {
      const hits: [number, number, number][] = [
        [0, 0.1, 0.85],
        [0.19, 0.3, 1],
      ]
      const breath: Breath = {
        rise: 0.018,
        tail: 0.05,
        dark: 1.9,
        open: 0.022,
        air: [2400, 0.8, 0.012],
      }
      const out = buffer(s, c.sr)
      for (const [note, name] of [
        [46, 'trombone'],
        [58, 'trombone'],
        [62, 'trombone'],
        [68, 'trumpet'],
        [72, 'trumpet'],
        [74, 'trumpet'],
      ] as const) {
        const notes = hits.map(([at, length, force]): Blown => [at, note, length, force, -0.6])
        mix(out, section(c, s, name, notes, 2, breath, 6), c.sr, 0, note === 46 ? 1 : 0.7)
      }
      return room(c, soften(out, 1.4), 0.9, 0.17)
    },
  ),
]

// ── winds and voices ──────────────────────────────────────────────────

const winds: Sfx1Module[] = [
  piece(
    'saxophone-lick',
    'Saxophone lick',
    'saxlick',
    2.7,
    'saxophone, jazz, blues, night, smooth',
    (c, s) => {
      const notes: Blown[] = [
        [0, 67, 0.34, 0.9, -1],
        [0.34, 63, 0.11, 0.75],
        [0.45, 62, 0.11, 0.75],
        [0.56, 65, 0.3, 0.9, 0, 0.05],
        [0.98, 58, 0.12, 0.75, -0.4],
        [1.1, 60, 0.12, 0.8],
        [1.22, 62, 0.2, 0.9],
        [1.42, 55, 0.8, 0.95, 0, 0.05],
      ]
      const x = line(c, s, 'sax', notes, {
        rise: 0.03,
        tail: 0.1,
        dark: 1.3,
        open: 0.035,
        vibrato: [26, 5.1, 0.25],
        air: [3000, 0.6, 0.03],
      })
      return room(c, soften(x, 1.3), 1.3, 0.2)
    },
  ),
  piece(
    'flute-trill',
    'Flute trill',
    'flutetrl',
    2.4,
    'flute, trill, light, bird, classical',
    (c, s) => {
      const notes: Blown[] = [[0, 74, 0.32, 0.8]]
      let t = 0.32
      for (let i = 0; t < 1.25; i++) {
        const gap = 0.085 - 0.03 * ease(t, 0.3, 0.8)
        notes.push([t, i % 2 ? 76 : 78, gap, 0.8 + 0.15 * ease(t, 0.3, 1.1), 0, 0.012])
        t += gap
      }
      notes.push([t, 74, 0.1, 0.9], [t + 0.1, 76, 0.1, 0.9], [t + 0.2, 79, 0.45, 1])
      const x = line(c, s, 'flute', notes, {
        rise: 0.05,
        tail: 0.1,
        dark: 2.5,
        open: 0.05,
        vibrato: [14, 5.4, 0.12],
        air: [3800, 0.6, 0.035],
      })
      return room(c, unit(x), 1.5, 0.22)
    },
  ),
  piece(
    'clarinet-glide',
    'Clarinet glide',
    'clarglid',
    2.6,
    'clarinet, slide, funny, lazy, yawn',
    (c, s) => {
      const notes: Blown[] = [
        // two slides down, a small one and a long one
        [0, 72, 0.4, 0.9, -0.4],
        [0.4, 69, 0.34, 0.85, 0, 0.24],
        [0.86, 64, 0.12, 0.8],
        [1.02, 65, 0.12, 0.85],
        [1.18, 62, 0.22, 0.95],
        [1.4, 57, 0.75, 0.85, 0, 0.42],
      ]
      const x = line(c, s, 'clarinet', notes, {
        rise: 0.05,
        tail: 0.09,
        dark: 2,
        open: 0.06,
        vibrato: [20, 5, 0.4],
        air: [2600, 0.7, 0.016],
      })
      return room(c, soften(x, 1.2), 1.1, 0.17)
    },
  ),
  piece(
    'pan-flute',
    'Pan flute',
    'panflute',
    3.2,
    'pan flute, andes, mountains, peaceful, wind',
    (c, s) => {
      const notes: Blown[] = [
        [0, 76, 0.5, 0.95, -0.5],
        [0.56, 69, 0.18, 0.75, -0.3],
        [0.78, 71, 0.4, 0.9, -0.4],
        [1.24, 67, 0.14, 0.75, -0.3],
        [1.42, 69, 0.14, 0.8, -0.3],
        [1.62, 64, 0.95, 0.95, -0.5],
      ]
      const x = line(c, s, 'panpipe', notes, {
        rise: 0.035,
        tail: 0.08,
        dark: 2,
        open: 0.04,
        vibrato: [16, 4.8, 0.3],
        air: [1900, 0.7, 0.09],
      })
      // the lip's puff at the start of each pipe
      for (const [at] of notes) mix(x, hiss(c, 0.2, [1500, 0.8, 0.4, 0.006, 0.022]), c.sr, at)
      return room(c, unit(x), 2, 0.28)
    },
  ),
  piece('ocarina', 'Ocarina', 'ocarina', 2.7, 'ocarina, fantasy, forest, gentle, game', (c, s) => {
    const notes: Blown[] = [
      [0, 74, 0.2, 0.85, -0.3],
      [0.24, 79, 0.2, 0.9, -0.3],
      [0.48, 78, 0.1, 0.8],
      [0.58, 79, 0.1, 0.8],
      [0.7, 81, 0.36, 0.95, -0.3],
      [1.1, 76, 0.18, 0.8, -0.2],
      [1.3, 79, 0.7, 0.95, -0.3],
    ]
    const x = line(c, s, 'ocarina', notes, {
      rise: 0.035,
      tail: 0.06,
      dark: 3,
      open: 0.05,
      vibrato: [18, 5.6, 0.2],
      air: [2300, 0.8, 0.05],
    })
    return room(c, unit(x), 1.6, 0.24)
  }),
  // the bag is struck, the drones sag into tune, then the pipe answers
  piece(
    'bagpipes',
    'Bagpipes',
    'bagpipes',
    3.5,
    'bagpipes, scotland, highlands, march, parade',
    (c, s) => {
      const drones: Breath = { rise: 0.16, tail: 0.08, dark: 1.4, open: 0.25 }
      const out = buffer(s, c.sr)
      for (const [note, cents] of [
        [45, 0],
        [57, -2],
        [57, 2.5],
      ] as const)
        mix(
          out,
          line(
            c,
            s,
            'drone',
            [
              [0, note - 1.6, 0.3, 0.8],
              [0.3, note, s - 0.42, 0.95, 0, 0.5],
            ],
            { ...drones, cents },
          ),
          c.sr,
          0,
          0.27,
        )
      const tune: Blown[] = []
      for (const [at, note, length] of [
        [0.95, 76, 0.4],
        [1.35, 73, 0.2],
        [1.55, 74, 0.2],
        [1.75, 76, 0.4],
        [2.15, 78, 0.2],
        [2.35, 76, 0.2],
        [2.55, 73, 0.83],
      ] as const)
        tune.push(
          [at, 81, 0.035, 0.95, 0, 0.004],
          [at + 0.035, note, length - 0.035, 0.95, 0, 0.006],
        )
      mix(
        out,
        line(c, s, 'chanter', tune, { rise: 0.03, tail: 0.05, dark: 0.8, open: 0.03 }),
        c.sr,
        0,
        0.85,
      )
      return room(c, unit(out), 1, 0.12)
    },
  ),
  piece(
    'choir-chord',
    'Choir chord',
    'choir',
    3.5,
    'choir, voices, heavenly, church, awe',
    (c, s) => {
      const out = buffer(s, c.sr)
      for (const note of [48, 55, 60, 64, 67, 72])
        for (const [k, tone] of [0.93, 1.07].entries()) {
          const x = key(c, 'choir', note + stray(c, 0.08), 2.5, 1, {
            attack: 0.5 + 0.12 * k,
            release: 0.9,
            detune: 9,
            vibratoDepth: 14,
            vibratoRate: 5 + stray(c, 0.5),
            breath: 0.04,
            tone,
          })
          mix(out, x, c.sr, 0, note < 60 ? 0.8 : 1)
        }
      return room(c, unit(out), 2.6, 0.34)
    },
  ),
]

// ── synthesizers, loops and endings ───────────────────────────────────

/** quarter notes at 80 bpm: a soft electric piano over a lazy beat, as if from an old tape */
function lofi(c: Band, seconds: number): Signal {
  const beat = seconds / 8
  const out = buffer(seconds + 2, c.sr)
  const chords: [number, number[]][] = [
    [0, [50, 57, 60, 65, 69]],
    [1.5, [57, 60, 65]],
    [2, [49, 56, 59, 65, 68]],
    [4, [48, 55, 59, 64, 67]],
    [5.5, [55, 59, 64]],
    [6, [45, 55, 61, 64, 71]],
    [7.5, [55, 60, 63, 68]],
  ]
  for (const [at, notes] of chords)
    for (const [i, note] of notes.entries()) {
      const x = key(
        c,
        'epiano',
        note + 0.06 * Math.sin(at),
        notes.length > 4 ? 1.9 * beat : 0.55 * beat,
        0.6,
      )
      mix(out, x, c.sr, at * beat + i * 0.012, 0.6)
    }
  for (const [at, note, length] of [
    [0, 38, 1.3],
    [1.5, 38, 0.4],
    [2, 37, 1.6],
    [4, 36, 1.3],
    [5.5, 36, 0.4],
    [6, 33, 1.4],
    [7.5, 39, 0.5],
  ] as const)
    mix(out, pluck(c, 'finger', note, 1.6, { hard: 6, stop: length * beat }), c.sr, at * beat, 0.42)
  const kick = skin(c, 0.4, 52, 1.2, 0.025, 0.1)
  const snare = takes(2, () =>
    hiss(c, 0.3, [1700, 0.6, 0.35, 0.001, 0.05, 210, 3, 0.25, 0.001, 0.03]),
  )
  const hats = takes(3, () => hiss(c, 0.1, [7500, 0.9, 0.2, 0.001, 0.016]))
  for (const at of [0, 2.65, 4, 5.65, 6.5]) mix(out, kick, c.sr, at * beat, 0.7)
  for (const [i, at] of [1, 3, 5, 7].entries())
    mix(out, snare[i % 2]!, c.sr, at * beat + 0.018, 0.8)
  for (let i = 0; i < 16; i++)
    mix(out, hats[i % 3]!, c.sr, (i / 2 + (i % 2 ? 0.12 : 0)) * beat, i % 2 ? 0.45 : 0.7)
  const x = unit(svf(out, c.sr, 'low', 4200, 0.8))
  // dust in the groove
  for (let t = 0; t < seconds - 0.1; t += 0.03 + 0.2 * c.events.next())
    mix(x, hiss(c, 0.02, [3000, 0.8, 0.02 + 0.05 * c.events.next() ** 3, 0.0003, 0.002]), c.sr, t)
  return around(c, x, seconds)
}

const modern: Sfx1Module[] = [
  piece(
    'synth-pluck',
    'Synth pluck run',
    'synpluck',
    1.9,
    'synth, pluck, modern, technology, run',
    (c, s) => {
      const out = buffer(s, c.sr)
      for (const [i, note] of [57, 64, 69, 71, 76, 69, 81].entries()) {
        const x = key(c, 'sawLead', note, 0.09, 0.9, {
          cutoff: 900,
          decay: 0.07,
          release: 0.2,
          vibratoDepth: 0,
          attack: 0.003,
        })
        mix(out, x, c.sr, i * 0.11, 0.8)
        mix(
          out,
          key(c, 'sawLead', note + 0.09, 0.09, 0.9, {
            cutoff: 900,
            decay: 0.07,
            release: 0.2,
            vibratoDepth: 0,
          }),
          c.sr,
          i * 0.11,
          0.6,
        )
      }
      return room(c, unit(echo(c, out, 0.22, 0.42)), 1.2, 0.16)
    },
  ),
  piece(
    'synth-chord',
    'Synth chord, warm',
    'synchord',
    3.5,
    'synth, pad, warm, future, calm',
    (c, s) => {
      const out = buffer(s, c.sr)
      for (const note of [41, 48, 57, 64, 67, 72])
        mix(
          out,
          key(c, 'supersaw', note, 2.2, 0.8, {
            detune: 13,
            cutoff: 12000,
            attack: 0.18,
            release: 1,
          }),
          c.sr,
          0,
          0.5,
        )
      const open = (t: number) => 350 + 1900 * ease(t, 0, 0.9) - 1500 * ease(t, 1.2, 3.2)
      return room(c, unit(svf(out, c.sr, 'low', open, 0.9)), 2, 0.24)
    },
  ),
  piece(
    'synth-arpeggio-loop',
    'Synth arpeggio',
    'synarp',
    4,
    'synth, arpeggio, technology, science, data',
    (c, s) => {
      const step = s / 32
      const out = buffer(s + 1.2, c.sr)
      const chords = [
        [57, 60, 64, 71],
        [53, 60, 64, 69],
      ]
      for (let i = 0; i < 32; i++) {
        const chord = chords[i >> 4]!
        const note = chord[[0, 1, 2, 3, 2, 1, 3, 2][i % 8]!]! + (i % 8 > 3 ? 12 : 0)
        const cutoff = 1100 + 700 * Math.sin((2 * Math.PI * i) / 32)
        const x = key(c, 'sawLead', note, 0.08, 0.85, {
          cutoff,
          decay: 0.06,
          release: 0.16,
          vibratoDepth: 0,
          attack: 0.003,
        })
        mix(out, x, c.sr, i * step, i % 4 ? 0.6 : 0.85)
      }
      for (const [bar, note] of [45, 41].entries())
        for (let i = 0; i < 4; i++)
          mix(out, key(c, 'fmBass', note, 0.36, 0.8), c.sr, (bar * 4 + i) * 4 * step, 0.7)
      return around(c, unit(echo(c, room(c, out, 0.9, 0.12), step * 3, 0.3)), s)
    },
  ),
  piece('lofi-loop', 'Lo-fi chords', 'lofi', 6, 'lo-fi, study, relax, chill, beat', lofi),
  piece(
    'jazz-ending',
    'Jazz ending',
    'jazzend',
    3.5,
    'jazz, ending, piano, trio, final',
    (c, s) => {
      const piano: Pick[] = [
        ...[53, 57, 60, 64].map((note): Pick => [0, note, 0.75, 0.16]),
        [0.22, 76, 0.7, 0.2],
        [0.44, 74, 0.75, 0.12],
        [0.55, 71, 0.75, 0.18],
        ...[53, 57, 59, 63].map((note): Pick => [0.72, note, 0.8, 0.16]),
        ...strum(1.18, [52, 57, 62, 67, 74], 0.8, 0.045),
      ]
      const out = picks(c, s, 'piano', piano, { hard: 1 })
      mix(
        out,
        picks(
          c,
          s,
          'dbpizz',
          [
            [0, 38, 0.9, 0.3],
            [0.33, 41, 0.7, 0.12],
            [0.44, 43, 0.9, 0.3],
            [0.77, 47, 0.7, 0.3],
            [1.16, 36, 1],
          ],
          { hard: 3 },
        ),
        c.sr,
        0,
        0.9,
      )
      // brushes, then a soft cymbal
      for (const [at, gain] of [
        [0, 0.2],
        [0.22, 0.12],
        [0.36, 0.1],
        [0.44, 0.2],
        [0.72, 0.2],
      ] as const)
        mix(out, hiss(c, 0.3, [5200, 0.6, 1, 0.012, 0.035]), c.sr, at, gain)
      mix(
        out,
        hiss(c, 2.2, [5400, 0.6, 0.12, 0.004, 0.5, 9500, 0.8, 0.08, 0.002, 0.35]),
        c.sr,
        1.18,
      )
      return room(c, soften(out, 1.5), 0.9, 0.14)
    },
  ),
  piece(
    'happy-ending',
    'Happy ending',
    'happyend',
    2.7,
    'happy, ending, cheerful, ukulele, final',
    (c, s) => {
      const strums = [
        ...strum(0, [67, 60, 64, 72], 0.95, 0.011, 0.13),
        ...strum(0.2, [69, 60, 65, 69], 0.8, 0.011, 0.1),
        ...strum(0.33, [69, 60, 65, 69], 0.9, 0.011, 0.18),
        ...strum(0.6, [67, 62, 65, 71], 0.95, 0.011, 0.24),
        ...strum(0.95, [67, 60, 64, 72], 1, 0.018),
      ]
      const out = picks(c, s, 'ukulele', strums, { hard: 2 })
      mix(
        out,
        picks(
          c,
          s,
          'dbpizz',
          [
            [0, 48, 1, 0.18],
            [0.33, 41, 1, 0.24],
            [0.6, 43, 1, 0.3],
            [0.95, 48, 1],
          ],
          { hard: 3 },
        ),
        c.sr,
        0,
        0.8,
      )
      for (const [i, note] of [84, 86, 88, 91, 96].entries()) {
        const x = ring(c, 1.4, [1, 1, 0.4, 2.756, 0.25, 0.12, 5.4, 0.08, 0.04], {
          hz: 440 * 2 ** ((note - 69) / 12),
        })
        mix(out, x, c.sr, [0.6, 0.68, 0.76, 0.84, 0.95][i]!, i === 4 ? 0.5 : 0.3)
      }
      return room(c, soften(out, 1.7), 0.7, 0.14)
    },
  ),
  // the last step is missing: the tune stops a semitone under home
  piece(
    'open-question',
    'Open question',
    'openques',
    3.2,
    'question, unresolved, curious, wonder, waiting',
    (c, s) => {
      const notes: Pick[] = [
        [0, 64, 0.75],
        [0.24, 67, 0.75],
        [0.48, 69, 0.8],
        [0.72, 74, 0.8],
        [1.08, 78, 0.95],
        [1.09, 55, 0.7],
        [1.1, 62, 0.6],
      ]
      const out = picks(c, s, 'piano', notes)
      unit(out)
      const pad = strings(c, s, [55, 62, 69, 73], 1.5, { ...BOW, rise: 0.25, tail: 0.5 }, 2)
      mix(
        out,
        shape(unit(pad), c.sr, (t) => ease(t, 0, 1)),
        c.sr,
        0.75,
        0.3,
      )
      return room(c, soften(out, 1.4), 1.8, 0.24)
    },
  ),
]

export const instruments: Sfx1Module[] = [
  ...guitars,
  ...keys,
  ...orchestra,
  ...winds,
  ...world,
  ...modern,
]
