// SPDX-License-Identifier: Apache-2.0
/** Three bells that fit as a chord, one note of a piano, a chord of an accordion, and a dhak. */
import { buffer, lowpass, mix, shape, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { outdoors } from './animals-kit'
import { line, piece, picks, soften, type Band } from './instruments-kit'
import { midi } from './kit'
import { blend, hiss, ring, skin, unit, type Modes } from './percussion-kit'

/**
 * A village church bell from some way off: hum, prime, third, fifth, nominal and what lies above,
 * every pair beating slowly. The third is minor as in most bells, or major as some are cast.
 */
const churchBell =
  (note: number, third: number) =>
  (c: Band, seconds: number): Signal => {
    const hz = midi(note)
    // a smaller bell rings shorter
    const k = (392 / hz) ** 0.6
    // prettier-ignore
    const modes: Modes = [
      0.5, 0.5, 2.8 * k, 1, 0.85, 1.7 * k, third, 0.5, 1.5 * k, 1.5, 0.2, 0.8 * k, 2, 1, 1.05 * k,
      2.51, 0.22, 0.45 * k, 3.01, 0.45, 0.5 * k, 4.17, 0.28, 0.3 * k, 5.43, 0.15, 0.18 * k,
      6.8, 0.08, 0.11 * k,
    ]
    const bell = ring(c, seconds, modes, { hz, split: 0.0011 })
    mix(bell, hiss(c, 0.1, [2400, 0.8, 0.22, 0.0006, 0.01]), c.sr)
    return outdoors(lowpass(bell, c.sr, 3600), c.sr, c.events, 0.9, 0.3)
  }

/** each note of the chord is two reeds a few cents apart, that beat */
const accordion = (c: Band, seconds: number): Signal => {
  const out = buffer(seconds, c.sr)
  for (const [note, force] of [
    [67, 1],
    [71, 0.75],
    [74, 0.65],
  ] as const)
    for (const cents of [-6, 7]) {
      const breath = { rise: 0.045, tail: 0.09, dark: 0.7, cents }
      mix(out, line(c, seconds, 'accordion', [[0, note, 1.2, force]], breath), c.sr)
    }
  // the bellows press a little harder, then ease
  shape(out, c.sr, (t) => 0.85 + 0.15 * Math.sin((Math.PI * Math.min(t, 1.2)) / 1.2))
  // the keys go down
  return mix(unit(out), hiss(c, 0.08, [1500, 0.9, 0.05, 0.0006, 0.006]), c.sr)
}

/** the coated bass side of a big wooden barrel */
const dhak = (c: Band, seconds: number): Signal => {
  // prettier-ignore
  const head: Modes = [
    139, 0.62, 0.095, 184, 0.5, 0.08, 241, 0.42, 0.06, 316, 0.34, 0.045, 428, 0.26, 0.032,
    590, 0.17, 0.02,
  ]
  const stick = hiss(c, 0.09, [1150, 0.8, 0.3, 0.0006, 0.007, 3000, 0.8, 0.13, 0.0004, 0.003])
  const drum = blend(
    c,
    [skin(c, seconds, 84, 0.22, 0.03, 0.11, [1, 0.12]), 0.6],
    [ring(c, seconds, head, { rise: 0.0004 }), 1.9],
    // the wood on the skin is what small speakers have of it
    [stick, 6],
  )
  return soften(drum, 5)
}

/** a cane on the tight side: the crack, a high dry skin, and the cane chattering on it */
const cane = (c: Band, seconds: number): Signal => {
  // prettier-ignore
  const head: Modes = [
    405, 0.55, 0.03, 652, 0.6, 0.024, 868, 0.5, 0.02, 1190, 0.45, 0.015, 1720, 0.4, 0.011,
    2480, 0.35, 0.008,
  ]
  const crack = hiss(c, 0.1, [3600, 0.7, 0.55, 0.0003, 0.006, 6500, 0.9, 0.3, 0.0003, 0.004])
  const out = blend(c, [ring(c, seconds, head, { rise: 0.0003 }), 0.55], [crack, 1])
  for (let k = 1; k < 9; k++) {
    const at = k * 0.0056 + c.events.next() * 0.0008
    mix(out, hiss(c, 0.02, [3100, 1.1, 0.4, 0.0003, 0.0016]), c.sr, at, 0.62 * Math.exp(-k / 3.5))
  }
  return soften(out, 2.8)
}

const CHURCH = 'church, bell, tower, village, stroke'

export const lifeMusic: Sfx1Module[] = [
  // G, B and D: with a major third in the outer two, every strong partial belongs to the chord
  piece('church-bell-g4', 'Village bell, low', 3, CHURCH, churchBell(67, 1.25)),
  piece('church-bell-b4', 'Village bell, middle', 3, CHURCH, churchBell(71, 1.2)),
  piece('church-bell-d5', 'Village bell, high', 3, CHURCH, churchBell(74, 1.25)),
  piece('piano-note', 'Piano note', 1.2, 'piano, single, soft, key, tone', (c, s) =>
    unit(picks(c, s, 'piano', [[0, 72, 0.5, 0.98]])),
  ),
  piece(
    'accordion-notes',
    'Accordion chord',
    1.4,
    'accordion, chord, reeds, bellows, folk',
    accordion,
  ),
  piece('dhak-stroke', 'Dhak, open stroke', 0.8, 'dhak, drum, bengal, india, festival', dhak),
  piece('dhak-cane-stroke', 'Dhak, cane stroke', 0.25, 'dhak, drum, bengal, india, crack', cane),
]
