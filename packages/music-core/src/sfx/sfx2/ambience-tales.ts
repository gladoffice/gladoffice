// SPDX-License-Identifier: Apache-2.0
/** Tales, space and beds for reading and work (docs/spec/sound-effects.md). */
import { hit, lowpass, mix, svf, swell, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { birds } from './animals-birds'
import {
  borrow,
  dull,
  knock,
  murmur,
  note,
  place,
  scatter,
  takes,
  type Place,
} from './ambience-kit'
import { creak, drip, line, times, type Curve } from './machines-kit'
import { materials } from './materials'
import { burst, hold, struck, sweep, thump, waver } from './people-sport-kit'
import { peopleSport } from './people-sport'
import { STEEL, WOOD } from './places-kit'
import { harmonics, midi } from './stings-kit'

/** a string plucked at `pos` of its length: high harmonics fade first */
function pluck(c: Place, hz: number, tau: number, pos = 0.22): Signal {
  const modes = harmonics(9, 1.1, pos).map((g, k): [number, number, number] => [
    hz * (k + 1) * (1 + 0.0002 * k * k),
    g,
    tau / (1 + 0.45 * k),
  ])
  return struck(c.sr, modes, 0.0008)
}

/** `count` sustained notes that repeat with the loop, each swelling at its own pace */
function pad(c: Place, notes: number[], amps: number[], rms: number, turns: number): void {
  for (const n of notes) {
    const breath = c.drift(turns)
    const two = mix(c.tone(midi(n) * 0.9985, amps), c.tone(midi(n) * 1.0015, amps), c.sr)
    c.under(two, rms * Math.SQRT2, (t) => 0.25 + 0.75 * breath(t), true)
  }
}

/** a section of bowed strings on one note: several players, none quite together */
function bowed(c: Place, seconds: number, hz: number, players: number, amp: Curve): Signal {
  const out = c.part(seconds).silence()
  for (let k = 0; k < players; k++) {
    const bend = waver(c.ev, 0.0022)
    const off = c.some(0.9975, 1.0025)
    mix(
      out,
      note(c, seconds, (t) => hz * off * bend(t), harmonics(11, 0.9), amp),
      c.sr,
    )
  }
  // the bow's own noise, and the body
  mix(out, sweep(c.sr, c.ev, seconds, 3400, 0.6, amp), c.sr, 0, 0.12 * players)
  return mix(svf(out, c.sr, 'low', 3800), svf(out, c.sr, 'band', 480, 1.2), c.sr, 0, 0.6)
}

export const stage: Sfx1Module[] = [
  place(
    'orchestra-tuning-loop',
    'Orchestra tuning',
    'tuning',
    10,
    'concert, strings, oboe, hall, performance',
    1.1,
    (c) => {
      c.bed(220, 0.5, 0.012)
      c.under(dull(c, murmur(c, 4, 0.5), 1500), 0.016, undefined, true)
      // the oboe gives the A, nasal and steady; the strings take it up, then try their fifths
      const oboe = [0.5, 0.8, 1, 0.75, 0.6, 0.35, 0.3, 0.2, 0.12, 0.08]
      c.far(
        note(c, 3.6, (t) => 440 * (1 + 0.002 * Math.sin(31 * t)), oboe, hold(3.6, 0.08, 0.2)),
        0.3,
        0.24,
      )
      const swellIn = (length: number): Curve => hold(length, length * 0.35, length * 0.4)
      const entries: [number, number, number, number, number][] = [
        [1.5, 4.6, 440, 3, 0.34],
        [2.2, 4.2, 220, 2, 0.3],
        [4.2, 2.6, 293.7, 2, 0.24],
        [5.1, 2.8, 659.3, 2, 0.2],
        [5.8, 3.2, 196, 2, 0.26],
        [6.9, 2.8, 440, 3, 0.26],
        [7.2, 3, 146.8, 2, 0.28],
        [8.3, 2.7, 98, 2, 0.26],
        [8.9, 2.4, 220, 2, 0.2],
      ]
      for (const [at, length, hz, players, gain] of entries)
        c.far(bowed(c, length, hz, players, swellIn(length)), at, gain)
      // a flute runs up and down, a horn tries one note
      for (const [k, n] of [74, 76, 78, 79, 81, 83, 81, 79, 78, 76].entries())
        c.far(note(c, 0.15, midi(n), [1, 0.3, 0.08], hold(0.15, 0.02, 0.04)), 6.2 + 0.125 * k, 0.12)
      c.far(
        note(
          c,
          1.5,
          line([0, 172], [0.1, 174.6]),
          [0.7, 1, 0.8, 0.5, 0.3, 0.15],
          hold(1.5, 0.09, 0.3),
        ),
        4.4,
        0.14,
      )
      c.far(knock(c, 230, 0.03, WOOD, 0.7), 9.5, 0.18)
      return [1.9, 0.45, 0.4]
    },
  ),

  place(
    'tense-strings-loop',
    'Tense strings',
    'tenstr',
    8,
    'suspense, thriller, tremolo, danger, film',
    1.4,
    (c) => {
      // two high strings a semitone apart, trembling, over slow low pulses
      const shiver: Curve = (t) => 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * 13 * t))
      const rise = c.drift(4)
      for (const n of [76, 77]) {
        const x = c.tone(midi(n), harmonics(12, 1.25))
        c.under(
          times(
            x,
            c.hiss('low', 40).map((v) => 1 + 0.25 * v),
          ),
          0.045,
          (t) => shiver(t) * (0.45 + 0.75 * rise(t)),
          true,
        )
      }
      c.under(c.hiss('band', 4200, 0.8), 0.012, (t) => shiver(t) * (0.3 + rise(t)), true)
      c.under(c.tone(midi(40), harmonics(10, 1.2)), 0.05, (t) => 0.7 + 0.4 * rise(t), true)
      for (const [k, n] of [28, 28, 31, 27].entries()) {
        c.far(pluck(c, midi(n) * 2, 0.5, 0.3), 0.25 + 2 * k, 0.16)
        c.far(thump(c.sr, 90, 48, 0.008, 0.12), 0.25 + 2 * k, 0.1)
        c.far(pluck(c, midi(n) * 2, 0.3, 0.3), 0.75 + 2 * k, 0.09)
      }
      // the wood of the bow on the strings
      for (let k = 0; k < 7; k++)
        c.far(knock(c, 900 + 40 * k, 0.012, WOOD, 0.8), 6.7 + 0.11 * k, 0.05 + 0.025 * k)
      return [1.7, 0.4, 0.5]
    },
    'music',
  ),
]

export const space: Sfx1Module[] = [
  place(
    'submarine-loop',
    'Submarine',
    'submarine',
    9,
    'sonar, underwater, deep sea, hull, navy',
    6.05,
    (c) => {
      c.under(
        c.tone(48, [1, 0.7, 0.5, 0.25, 0.15, 0.1]),
        0.06,
        (t) => 1 + 0.2 * Math.sin((2 * Math.PI * t * 7) / 9),
      )
      c.bed(210, 0.7, 0.035)
      // the sonar calls; its echo comes back from far off, lower and dull
      for (const at of [0.4, 4.9]) {
        c.far(note(c, 1.5, line([0, 1130], [1.5, 1105]), [1, 0.06], hit(0.006, 0.28)), at, 0.5)
        c.far(dull(c, note(c, 1.3, 1096, [1], hit(0.09, 0.26)), 1300), at + 1.75, 0.13)
      }
      // the hull takes the pressure
      c.far(creak(c, 1.3, line([0, 19], [0.6, 34], [1.3, 16]), 165), 2.9, 0.5)
      c.far(knock(c, 118, 0.13, STEEL, 0.4), 4.15, 0.55)
      c.far(creak(c, 0.8, line([0, 30], [0.8, 20]), 230), 7.4, 0.3)
      for (const at of [1.6, 3.9, 6.3, 8.5]) c.far(drip(c, c.some(720, 900), 0.02), at, 0.2)
      return [1.6, 0.5, 0.45]
    },
  ),

  place(
    'space-station-loop',
    'Space station',
    'spacestn',
    9,
    'space, astronaut, orbit, radio, sci-fi',
    6.1,
    (c) => {
      c.bed(640, 0.6, 0.03)
      c.under(c.tone(172, [1, 0.35, 0.3, 0.1, 0.1]), 0.022)
      c.under(c.tone(177, [1, 0.2]), 0.014)
      // the radio opens and closes with a tone, static between
      const radio = (x: Signal) => svf(svf(x, c.sr, 'low', 2700), c.sr, 'high', 500)
      c.far(radio(note(c, 0.22, 1530, [1, 0.1], hold(0.22, 0.004, 0.01))), 0.7, 0.26)
      c.far(
        radio(
          sweep(
            c.sr,
            c.ev,
            1.7,
            1500,
            0.6,
            (t) => hold(1.7, 0.02, 0.02)(t) * (0.7 + 0.3 * Math.sin(37 * t) * Math.sin(11 * t)),
          ),
        ),
        0.95,
        0.11,
      )
      c.far(radio(note(c, 0.22, 1475, [1, 0.1], hold(0.22, 0.004, 0.01))), 2.7, 0.26)
      // an arm outside turns; a valve lets go; the hull ticks in the sun
      const turn = line([0, 210], [0.35, 520], [1.2, 520], [1.6, 240])
      c.far(note(c, 1.6, turn, [1, 0.5, 0.6, 0.3, 0.3, 0.15], hold(1.6, 0.12, 0.2)), 3.7, 0.12)
      c.far(knock(c, 260, 0.05, STEEL, 0.6), 5.35, 0.4)
      c.far(sweep(c.sr, c.ev, 0.8, 4300, 0.7, hold(0.8, 0.01, 0.5)), 6.3, 0.22)
      for (const [at, hz] of [
        [7.5, 1240],
        [7.75, 1610],
        [8.5, 1120],
      ] as const)
        c.far(knock(c, hz, 0.03, STEEL, 0.6), at, 0.26)
      return [0.7, 0.4, 0.3]
    },
  ),

  place(
    'alien-planet-loop',
    'Alien planet',
    'alienpla',
    10,
    'space, creatures, sci-fi, strange, fantasy',
    3.05,
    (c) => {
      // the wind blows over glassy rocks: three narrow whistles in unfamiliar steps
      const gust = c.drift(6)
      for (const [hz, g] of [
        [311, 0.045],
        [437, 0.035],
        [702, 0.022],
      ] as const)
        c.under(
          c.hiss('band', (t) => hz * (0.92 + 0.16 * gust(t)), 22),
          g,
          (t) => 0.3 + 0.7 * gust(t),
          true,
        )
      c.bed(140, 0.6, 0.03)
      // a creature calls with two throats at once, another clicks its answer
      const call = (at: number, base: number, length: number, gain: number) => {
        const f: Curve = (t) =>
          base * (1 + 0.55 * swell(length)(t) + 0.05 * Math.sin(2 * Math.PI * 27 * t))
        const x = times(
          note(c, length, f, [1, 0.5, 0.25, 0.1], hold(length, 0.05, 0.15)),
          note(
            c,
            length,
            (t) => 0.37 * f(t),
            [0.7],
            () => 1,
          ).map((v) => 0.4 + v),
        )
        c.far(x, at, gain)
      }
      call(0.9, 540, 0.7, 0.4)
      call(1.75, 640, 0.45, 0.3)
      call(6.1, 500, 0.95, 0.34)
      for (const [from, count, hz] of [
        [3.2, 11, 1500],
        [7.9, 8, 1750],
      ] as const)
        for (let k = 0; k < count; k++)
          c.far(
            note(
              c,
              0.05,
              line([0, hz * (1 + 0.05 * k)], [0.05, 0.5 * hz]),
              [1, 0.4],
              hit(0.001, 0.009),
            ),
            from + 0.07 * k + 0.004 * k * k,
            0.26 * swell(count)(k + 0.5),
          )
      // mud bubbles; a vent lets off gas
      for (const at of [2.4, 4.6, 5, 9.1]) c.far(drip(c, c.some(130, 210), 0.07), at, 0.4)
      c.far(
        sweep(c.sr, c.ev, 1.4, line([0, 900], [0.3, 2100], [1.4, 1200]), 0.9, swell(1.4, 0.6)),
        4.2,
        0.16,
      )
      return [2.4, 0.5, 0.35]
    },
  ),

  place(
    'future-city-loop',
    'City of the future',
    'futcity',
    10,
    'sci-fi, hover car, neon, traffic, cyber',
    0.5,
    (c) => {
      c.under(c.tone(55, [1, 0.6, 0.45, 0.2, 0.12]), 0.05)
      c.bed(260, 0.6, 0.03)
      // hovering cars go by: a chord of motors that bends with the Doppler shift
      const hover = (at: number, speed: number, near: number, base: number, gain: number) => {
        const x = c.part(4).pass(speed, near, 2, (p) => {
          const y = p.tone(
            (t) => base * (1 + 0.01 * Math.sin(19 * t)),
            [1, 0.5, 0.35, 0.2, 0.12, 0.08],
          )
          p.put(y, p.tone(base * 1.498, [0.7, 0.3, 0.2]), 0)
          return p.put(y, p.hiss('band', 1500, 0.6), 0, 0.35)
        })
        c.far(x, at, gain)
      }
      hover(0.2, 32, 9, 185, 0.5)
      hover(4.3, 40, 12, 262, 0.34)
      hover(6.2, 27, 8, 147, 0.45)
      // a voice of light announces something: soft glassy notes, then a scanner
      for (const [k, n] of [79, 86, 83, 90].entries())
        c.far(
          struck(
            c.sr,
            [
              [midi(n), 1, 0.35],
              [midi(n) * 2.01, 0.3, 0.2],
              [midi(n) * 3.99, 0.1, 0.08],
            ],
            0.003,
          ),
          3.1 + 0.2 * k,
          0.26,
        )
      for (let k = 0; k < 10; k++)
        c.far(
          note(c, 0.035, 2100 + 260 * (k % 4), [1, 0, 0.2], hold(0.035, 0.003, 0.01)),
          8.6 + 0.07 * k,
          0.09,
        )
      // the sign over the street flickers
      const spark: Curve = (t) =>
        (t > 5.55 && t < 5.7) || (t > 5.82 && t < 5.9) || (t > 6.15 && t < 6.5) ? 1 : 0.12
      c.under(
        c.peaks(c.train(100, [1, 0.8], 0.3), [
          [2300, 2, 1],
          [4100, 2, 0.6],
        ]),
        0.03,
        spark,
      )
      return [1.9, 0.4, 0.5]
    },
  ),
]

export const tales: Sfx1Module[] = [
  place(
    'haunted-house-loop',
    'Haunted house',
    'haunted',
    10,
    'ghost, horror, creaking, halloween, scary',
    0.65,
    (c) => {
      // the wind finds a gap in the window: its whistle slides about
      const gust = c.drift(7)
      c.under(
        c.hiss('band', (t) => 380 + 330 * gust(t), 16),
        0.036,
        (t) => 0.15 + 0.85 * gust(t),
        true,
      )
      c.bed(150, 0.6, 0.016)
      // a door moves by itself, somebody walks overhead
      c.far(creak(c, 1.9, line([0, 24], [0.7, 62], [1.3, 38], [1.9, 90]), 410), 0.7, 0.75)
      for (let k = 0; k < 5; k++) {
        const at = 4.3 + 0.78 * k + (k % 2 ? 0.14 : 0)
        c.far(dull(c, thump(c.sr, 135, 72, 0.006, 0.06), 400), at, k % 2 ? 0.3 : 0.45)
        if (k === 1 || k === 3)
          c.far(creak(c, 0.35, line([0, 44], [0.35, 26]), 300), at + 0.08, 0.26)
      }
      c.far(borrow(c, materials, 'chain-rattle'), 8, 0.16)
      // far away, a music box runs down
      for (const [at, n] of [
        [2.9, 88],
        [3.2, 84],
        [3.56, 83],
        [4, 80],
        [4.6, 81],
      ] as const)
        c.far(
          struck(
            c.sr,
            [
              [midi(n), 1, 0.4],
              [midi(n) * 1.009, 0.5, 0.3],
              [midi(n) * 5.9, 0.2, 0.04],
            ],
            0.0005,
          ),
          at,
          0.12,
        )
      return [2.2, 0.55, 0.5]
    },
  ),

  place(
    'dungeon-loop',
    'Dungeon',
    'dungeon',
    9,
    'prison, chains, dripping, castle, torch',
    6.85,
    (c) => {
      c.bed(95, 0.7, 0.04)
      // drops into a puddle on stone
      for (const [at, hz] of [
        [0.5, 840],
        [2.75, 960],
        [5.0, 870],
        [7.25, 1010],
      ] as const) {
        c.far(drip(c, hz, 0.026), at, 0.6)
        c.far(drip(c, hz * 1.6, 0.01), at + 0.1, 0.2)
      }
      // a torch on the wall flutters
      const flare = c.drift(40)
      c.bed(260, 0.7, 0.035, (t) => 0.2 + flare(t))
      c.under(
        scatter(
          c,
          takes(5, () => burst(c.sr, c.ev, c.some(1500, 4200), 1.2, 0.0003, 0.003)),
          8,
          3,
        ),
        0.018,
      )
      // chains, and an iron door somewhere below
      c.far(borrow(c, materials, 'chain-rattle'), 1.1, 0.4)
      c.far(borrow(c, materials, 'chain-rattle'), 7.5, 0.2)
      c.far(creak(c, 0.9, line([0, 40], [0.9, 72]), 520), 3.4, 0.24)
      c.far(knock(c, 88, 0.3, STEEL, 0.8), 4.35, 0.75)
      c.far(knock(c, 610, 0.06, STEEL, 0.9), 4.62, 0.25)
      // a rat
      for (const at of [6, 6.16, 6.41])
        c.far(
          note(c, 0.07, line([0, 3300], [0.03, 4100], [0.07, 3500]), [1, 0.3], swell(0.07)),
          at,
          0.11,
        )
      return [2.8, 0.6, 0.35]
    },
  ),

  place(
    'medieval-tavern-loop',
    'Medieval tavern',
    'tavern',
    10,
    'inn, lute, mugs, fantasy, middle ages',
    9.85,
    (c) => {
      c.bed(210, 0.5, 0.02)
      c.under(dull(c, murmur(c, 5, 0.7), 2400), 0.075, undefined, true)
      c.far(dull(c, borrow(c, peopleSport, 'crowd-laugh'), 2600), 5.9, 0.3)
      // a lute in the corner: a short dance in the Dorian mode, two voices
      const tune = [
        62, 69, 67, 65, 64, 65, 67, 62, 60, 62, 64, 65, 67, 65, 64, 60, 62, 69, 71, 72, 71, 69, 67,
        65, 64, 62, 60, 64, 62, 62,
      ]
      // the same note sounds the same each time: one render for each
      const strings = new Map<number, Signal>()
      const string = (n: number, tau: number) => {
        const x = strings.get(n) ?? pluck(c, midi(n), tau)
        strings.set(n, x)
        return x
      }
      for (const [k, n] of tune.entries())
        if (k % 5 !== 4) c.far(string(n, 0.42), 0.1 + k / 3 + 0.012 * c.ev.next(), 0.3)
      for (const [k, n] of [50, 57, 48, 55, 50, 57, 48, 57, 50, 50].entries())
        c.far(string(n, 0.6), 0.1 + k, 0.26)
      // mugs on the table, and two that meet
      for (const [at, g] of [
        [1.5, 0.5],
        [4.15, 0.4],
        [8.6, 0.55],
      ] as const) {
        c.far(knock(c, 330, 0.022, WOOD, 0.8), at, g)
        c.far(thump(c.sr, 170, 110, 0.002, 0.03), at, 0.6 * g)
      }
      c.far(knock(c, 1350, 0.05, STEEL, 0.4), 3.05, 0.3)
      c.far(borrow(c, materials, 'chair-scrape'), 7.1, 0.2)
      return [0.8, 0.35, 0.5]
    },
  ),

  place(
    'enchanted-forest-loop',
    'Enchanted forest',
    'encforst',
    10,
    'fairy tale, magic, elves, fantasy, glitter',
    9.5,
    (c) => {
      pad(c, [57, 64, 69, 71], [1, 0.3, 0.15], 0.018, 4)
      const breeze = c.drift(6)
      c.under(
        scatter(
          c,
          takes(7, () => burst(c.sr, c.ev, c.some(2500, 6000), 1.1, 0.003, 0.01)),
          60,
          2,
          breeze,
        ),
        0.012,
      )
      // small lights come past: quick runs of tiny bells
      const scale = [81, 83, 85, 88, 90, 93, 95, 97]
      for (const [at, count, up] of [
        [0.8, 9, 1],
        [4.4, 7, -1],
        [7.6, 10, 1],
      ] as const)
        for (let k = 0; k < count; k++) {
          const n = scale[up > 0 ? k % 8 : 7 - (k % 8)]!
          c.far(
            struck(
              c.sr,
              [
                [midi(n), 1, 0.3],
                [midi(n) * 2.76, 0.25, 0.1],
              ],
              0.0008,
            ),
            at + 0.085 * k + 0.03 * c.ev.next(),
            0.3 * c.some(0.5, 1),
          )
        }
      // wings of something small, an owl, a harp's two notes
      const flutter = c.part(1.3)
      c.near(
        flutter.shape(
          flutter.hiss('band', 1900, 0.8),
          (t) => swell(1.3)(t) * Math.max(0, Math.sin(2 * Math.PI * 21 * t)) ** 2,
        ),
        2.5,
        0.16,
      )
      c.far(dull(c, borrow(c, birds, 'owl'), 1500), 5.4, 0.28)
      for (const [at, n] of [
        [3.6, 64],
        [3.85, 71],
        [6.9, 57],
        [7.15, 66],
      ] as const)
        c.far(pluck(c, midi(n), 0.9, 0.4), at, 0.26)
      return [2.8, 0.55, 0.35]
    },
  ),

  place(
    'pirate-ship-loop',
    'Deck of an old ship',
    'pirate',
    10,
    'pirate, sailing ship, sea, wood, adventure',
    0.2,
    (c) => {
      // the sea along the hull with every roll, five seconds long
      for (const [at, g] of [
        [0.4, 0.27],
        [5.4, 0.23],
      ] as const) {
        c.near(
          sweep(c.sr, c.ev, 3.6, line([0, 420], [1.6, 1500], [3.6, 600]), 0.6, swell(3.6, 0.8)),
          at,
          g,
        )
        c.near(thump(c.sr, 95, 55, 0.03, 0.16), at + 0.9, 0.7 * g)
      }
      c.bed(230, 0.5, 0.02)
      // her timbers work, one side and then the other
      c.far(creak(c, 1.5, line([0, 22], [0.8, 48], [1.5, 26]), 215), 1.7, 0.6)
      c.far(creak(c, 0.9, line([0, 52], [0.9, 30]), 330), 3.5, 0.34)
      c.far(creak(c, 1.6, line([0, 30], [0.7, 24], [1.6, 50]), 180), 6.6, 0.6)
      // two strokes on the bell; a block knocks; canvas fills
      for (const at of [4.35, 4.72])
        c.far(
          struck(
            c.sr,
            [
              [1240, 1, 0.55],
              [1241.2, 0.4, 0.5],
              [2510, 0.6, 0.3],
              [3720, 0.4, 0.16],
              [5300, 0.2, 0.08],
            ],
            0.0004,
          ),
          at,
          0.24,
        )
      for (const at of [3.05, 8.55, 8.7]) c.far(knock(c, 560, 0.02, WOOD, 0.8), at, 0.35)
      c.near(dull(c, borrow(c, materials, 'cloth-snap'), 2200), 8.9, 0.3)
      c.far(dull(c, borrow(c, birds, 'seagulls'), 2600), 5.9, 0.16)
      return [0.8, 0.15, 0.6]
    },
  ),
]

/** white noise through one pole an octave and a half apart: 3 dB less for each octave up */
const pink = (c: Place): Signal => {
  const white = c.hiss('high', 5)
  const out = white.map((v) => v * 0.03)
  for (let hz = 20; hz < 12_000; hz *= 3)
    mix(out, lowpass(white, c.sr, hz), c.sr, 0, Math.sqrt(20 / hz))
  return out
}

export const beds: Sfx1Module[] = [
  place(
    'dream-loop',
    'Dream',
    'dream',
    10,
    'sleep, floating, soft, fantasy, memory',
    4.6,
    (c) => {
      // a chord that never settles, notes that arrive backwards
      pad(c, [53, 60, 64, 67, 71], [1, 0.25, 0.12, 0.05], 0.03, 5)
      c.under(
        c.hiss('band', (t) => 1500 + 700 * Math.sin((2 * Math.PI * t) / 5), 1.2),
        0.008,
        undefined,
        true,
      )
      for (const [at, n] of [
        [0.3, 79],
        [2.2, 83],
        [4.3, 76],
        [6, 88],
        [8.1, 81],
      ] as const) {
        const back: Curve = (t) => (t < 1 ? Math.exp((t - 1) / 0.28) : Math.exp(-(t - 1) / 0.05))
        c.far(note(c, 1.4, midi(n), [1, 0.3, 0.1, 0.06], back), at, 0.22)
        c.far(
          struck(
            c.sr,
            [
              [midi(n), 1, 0.7],
              [midi(n) * 3.98, 0.12, 0.15],
            ],
            0.006,
          ),
          at + 1,
          0.16,
        )
      }
      return [3.4, 0.7, 0.35]
    },
    'music',
  ),

  place(
    'calm-focus-loop',
    'Calm focus',
    'calmfoc',
    9.6,
    'concentration, study, meditation, relax, work',
    1.2,
    (c) => {
      // slow breaths of soft noise over an open fifth, one low bell to each
      pad(c, [45, 52, 57], [1, 0.4, 0.15, 0.05], 0.045, 3)
      const breath: Curve = (t) => 0.25 + 0.75 * Math.sin((Math.PI * t) / 4.8) ** 2
      c.bed((t) => 420 + 380 * breath(t), 0.6, 0.035, breath)
      for (const [at, n] of [
        [0.4, 57],
        [2.8, 64],
        [5.2, 59],
        [7.6, 64],
      ] as const)
        c.far(
          struck(
            c.sr,
            [
              [midi(n), 1, 1],
              [midi(n) * 2.004, 0.3, 0.6],
              [midi(n) * 2.98, 0.12, 0.3],
            ],
            0.012,
          ),
          at,
          0.16,
        )
      return [2.6, 0.5, 0.6]
    },
    'music',
  ),

  place(
    'white-noise-loop',
    'White noise',
    'whitenoi',
    8,
    'noise, static, sleep, masking, focus',
    0.35,
    (c) => {
      // three together: peaks as nature spreads them, which one even noise lacks
      for (let k = 0; k < 3; k++) c.under(c.hiss('high', 20), 1)
      return undefined
    },
  ),
  place(
    'pink-noise-loop',
    'Pink noise',
    'pinknoi',
    8,
    'noise, sleep, soft, masking, focus',
    1.1,
    (c) => {
      c.under(pink(c), 1)
      return undefined
    },
  ),
  place(
    'brown-noise-loop',
    'Brown noise',
    'brownnoi',
    8,
    'noise, sleep, deep, rumble, focus',
    1.95,
    (c) => {
      c.under(lowpass(c.hiss('high', 30), c.sr, 60), 1)
      return undefined
    },
  ),
]
