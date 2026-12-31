// SPDX-License-Identifier: Apache-2.0
/** One stroke of each drum, cymbal and block, its loudest sample at 1 (percussion-kit.ts). */
import { hit, tone, type Signal } from '../dsp'
import {
  blend,
  hiss,
  place,
  plate,
  ring,
  skin,
  unit,
  type Modes,
  type Room,
} from './percussion-kit'

export const kick = (c: Room, hz = 58, length = 0.5) =>
  unit(
    blend(
      c,
      [skin(c, length, hz, 1.5, 0.018, 0.13, [1, 0.22, 0.08]), 1],
      [ring(c, length, [1.45, 0.3, 0.06, 3.4, 0.5, 0.045, 5, 0.34, 0.03], { hz }), 1],
      // the felt beater on the head
      [hiss(c, 0.12, [900, 1, 0.3, 0.0008, 0.01, 2800, 0.8, 0.36, 0.0005, 0.008]), 1],
    ),
  )

// prettier-ignore
const WIRES = [
  1100, 1, 0.09, 0.002, 0.05, 2300, 0.9, 0.17, 0.003, 0.055, 4600, 0.8, 0.23, 0.003, 0.05,
  9000, 0.8, 0.2, 0.004, 0.04, 5200, 0.7, 0.03, 0.01, 0.14,
]
export const snare = (c: Room) =>
  unit(
    blend(
      c,
      [skin(c, 0.4, 184, 0.24, 0.02, 0.05), 0.62],
      [ring(c, 0.4, [318, 0.3, 0.04, 455, 0.13, 0.03, 611, 0.1, 0.035, 967, 0.06, 0.03]), 1],
      // the wires answer the lower head a moment after the stick
      [hiss(c, 0.45, WIRES), 1, 0.001],
      [hiss(c, 0.03, [2800, 0.7, 0.4, 0.0003, 0.003]), 1],
    ),
  )

/** a rope-tight field drum: higher, with a drier crack */
export const fieldDrum = (c: Room) =>
  unit(blend(c, [snare(c), 0.7], [ring(c, 0.2, [262, 0.5, 0.03, 431, 0.3, 0.022]), 1]))

const BRUSH = [2500, 0.7, 0.24, 0.004, 0.033, 6300, 0.8, 0.2, 0.004, 0.038]
export const brushTap = (c: Room) =>
  unit(blend(c, [ring(c, 0.3, [191, 0.38, 0.04, 332, 0.2, 0.03]), 1], [hiss(c, 0.3, BRUSH), 1]))

/** both hats held together (`tau` 0.035) or apart (0.3) */
export function hat(c: Room, tau: number, length: number): Signal {
  const wash = [3800, 1.2, 0.09, 0.0008, tau, 7600, 0.9, 0.2, 0.0006, tau]
  return unit(
    blend(
      c,
      [plate(c, length, 2600, 15000, 70, (hz) => tau * (6000 / (hz + 2000)) ** 0.6), 0.55],
      [hiss(c, length, [...wash, 12500, 1, 0.18, 0.0005, tau * 0.8]), 1],
      [ring(c, 0.05, [410, 0.1, 0.01, 890, 0.08, 0.008]), 1],
    ),
  )
}

/** a thin cymbal struck on its edge: the plate's low modes ring four times as long as its hiss */
export function crash(c: Room, seconds: number, size = 1): Signal {
  const tau = (hz: number) => (0.95 * size) / (1 + (hz / 3000) ** 1.3)
  const level = { 1000: 0.05, 2000: 0.09, 4000: 0.15, 7500: 0.16, 12000: 0.13 }
  const wash = Object.entries(level).flatMap(([hz, v]) => [+hz, 1, v, 0.004, tau(+hz)])
  return unit(
    blend(
      c,
      [plate(c, seconds, 330 / size, 11000, 130, tau, 0.004), 0.75],
      [hiss(c, seconds, wash), 1],
      [hiss(c, 0.1, [380, 0.8, 0.22, 0.0008, 0.012, 6500, 0.6, 0.35, 0.0005, 0.012]), 1],
    ),
  )
}

// prettier-ignore
const RIDE_BELL: Modes = [
  523, 0.3, 0.9, 1118, 0.5, 0.8, 1742, 0.42, 0.7, 2455, 0.36, 0.55, 3270, 0.3, 0.42,
  4390, 0.2, 0.3, 5610, 0.14, 0.2,
]
export const ride = (c: Room, seconds: number, bell: number) =>
  unit(
    blend(
      c,
      [ring(c, seconds, RIDE_BELL, { split: 0.0018 }), bell],
      [plate(c, seconds, 420, 9000, 90, (hz) => 0.9 / (1 + (hz / 3500) ** 1.3), 0.003), 0.35],
      [hiss(c, 0.05, [5200, 0.7, 0.3, 0.0004, 0.005]), 1],
    ),
  )

// prettier-ignore
const TOM: Modes = [
  1.62, 0.36, 0.12, 2.2, 0.34, 0.12, 2.75, 0.4, 0.12, 3.6, 0.34, 0.1, 5.2, 0.24, 0.07,
]
export const tom = (c: Room, hz: number, length = 0.8) =>
  unit(
    blend(
      c,
      [skin(c, length, hz, 0.32, 0.055, 0.19 * (110 / hz) ** 0.4, [1, 0.1]), 1],
      [ring(c, length, TOM, { hz }), 1],
      [hiss(c, 0.2, [hz * 5, 0.9, 0.2, 0.001, 0.03, 2300, 0.7, 0.3, 0.0005, 0.009]), 1],
    ),
  )

/** several hands a few milliseconds apart, as a studio clap is layered */
export function clap(c: Room): Signal {
  const burst = (tau: number) => {
    const palms = [1150, 2.2, 0.32, 0.0006, tau, 2300, 1.6, 0.2, 0.0005, tau]
    return hiss(c, 0.3, [...palms, 5200, 0.8, 0.1, 0.0005, tau])
  }
  return unit(
    place(c, 0.34, [
      [0, burst(0.005), 0.7],
      [0.0105, burst(0.005), 0.8],
      [0.0215, burst(0.006), 0.75],
      [0.031, burst(0.045), 1],
    ]),
  )
}

// struck a hand's width from the rim: the kettle's air tunes these to 2 : 3 : 4 : 5
// prettier-ignore
const KETTLE: Modes = [
  1, 0.8, 0.85, 1.503, 0.6, 1, 1.985, 0.6, 0.8, 2.44, 0.5, 0.65, 2.94, 0.42, 0.5,
  3.46, 0.3, 0.38, 4.05, 0.24, 0.3, 5.1, 0.14, 0.2,
]
export const timpani = (c: Room, hz: number, seconds: number) =>
  unit(
    blend(
      c,
      [ring(c, seconds, KETTLE, { hz, rise: 0.004 }), 1],
      [ring(c, 0.7, [0.84, 0.7, 0.09, 1.68, 0.3, 0.06, 2.6, 0.18, 0.05], { hz }), 1],
      [hiss(c, 0.2, [420, 0.7, 0.13, 0.003, 0.02, 1300, 0.8, 0.04, 0.002, 0.01]), 1],
    ),
  )

// prettier-ignore
const BARREL: Modes = [
  1.58, 0.5, 0.2, 2.13, 0.34, 0.16, 2.9, 0.3, 0.13, 3.5, 0.18, 0.1, 4.7, 0.12, 0.07,
]
// prettier-ignore
const HIDE = [
  330, 0.8, 0.44, 0.001, 0.035, 900, 0.9, 0.32, 0.0008, 0.016, 2600, 0.8, 0.18, 0.0005, 0.006,
]
const RIM: Modes = [640, 0.4, 0.017, 980, 0.36, 0.015, 1460, 0.26, 0.013]
/** a barrel drum with thick hide: a heavy wooden stick catches the rim with the head */
export const taiko = (c: Room, hz: number, seconds: number) =>
  unit(
    blend(
      c,
      [skin(c, seconds, hz, 0.22, 0.05, 0.2, [1, 0.12]), 1],
      [ring(c, seconds, BARREL, { hz }), 1],
      [ring(c, 0.25, RIM), 1],
      [hiss(c, 0.25, HIDE), 1],
    ),
  )

// prettier-ignore
const SLACK_HEAD: Modes = [
  73, 0.6, 0.55, 98, 0.45, 0.42, 131, 0.36, 0.32, 166, 0.3, 0.26, 209, 0.26, 0.2, 262, 0.2, 0.15,
  331, 0.13, 0.11,
]
/** the orchestra's bass drum: a soft beater on a slack head of nearly a metre */
export const bassDrum = (c: Room, seconds: number) =>
  unit(
    blend(
      c,
      [skin(c, seconds, 46, 0.12, 0.12, 0.75, [1, 0.3, 0.1]), 1],
      [ring(c, seconds, SLACK_HEAD, { rise: 0.006 }), 1],
      [hiss(c, 0.6, [260, 0.6, 0.3, 0.005, 0.07, 620, 0.8, 0.12, 0.004, 0.03]), 1],
    ),
  )

// prettier-ignore
const DJEMBE_SLAP: Modes = [
  75, 0.12, 0.1, 323, 0.3, 0.05, 496, 0.7, 0.052, 636, 0.24, 0.04, 733, 0.56, 0.05,
  927, 0.5, 0.062, 1120, 0.36, 0.08, 1460, 0.2, 0.05,
]
export const djembe = (c: Room) =>
  unit(
    blend(
      c,
      [ring(c, 0.6, DJEMBE_SLAP), 1],
      [hiss(c, 0.25, [2900, 0.8, 0.5, 0.0006, 0.016, 5600, 0.8, 0.36, 0.0005, 0.012]), 1],
    ),
  )

const CONGA: Modes = [0.49, 0.24, 0.1, 1.52, 0.2, 0.06, 2.1, 0.2, 0.05, 2.9, 0.1, 0.035]
export const conga = (c: Room, hz: number, tau = 0.11) =>
  unit(
    blend(
      c,
      [skin(c, 0.7, hz, 0.05, 0.02, tau, [1, 0.06]), 1],
      [ring(c, 0.7, CONGA, { hz }), 1],
      [hiss(c, 0.12, [1500, 0.8, 0.16, 0.001, 0.008, 3600, 0.9, 0.07, 0.0006, 0.005]), 1],
    ),
  )

// prettier-ignore
const BONGO: Record<'low' | 'high', Modes> = {
  low: [0.81, 0.6, 0.02, 1, 1, 0.026, 1.59, 0.2, 0.05, 2.21, 0.05, 0.05],
  // the small head speaks through its upper modes
  high: [1.68, 0.3, 0.013, 1.97, 0.4, 0.015, 2.5, 1, 0.03, 3.71, 0.22, 0.018, 4.24, 0.14, 0.025],
}
export const bongo = (c: Room, head: 'low' | 'high') =>
  unit(
    blend(
      c,
      [ring(c, 0.35, BONGO[head], { hz: 345 }), 1],
      [hiss(c, 0.08, [head === 'high' ? 2760 : 1725, 0.8, 0.2, 0.0005, 0.006]), 1],
    ),
  )

// the loaded head's overtones are nearly harmonic; a finger on the rim damps the lowest
// prettier-ignore
const TABLA: Record<'na' | 'dha', Modes> = {
  na: [305, 0.06, 0.1, 540, 0.05, 0.3, 810, 1, 0.07, 1080, 0.25, 0.045, 1350, 0.5, 0.03, 1620, 0.18, 0.025],
  dha: [305, 0.8, 0.09, 545, 0.17, 0.12, 817, 0.7, 0.09, 1097, 0.5, 0.075, 1389, 0.3, 0.06, 1656, 0.5, 0.04],
}
/** the high drum's ring (`na`), or both drums at once (`dha`), the low one bent by the heel */
export function tabla(c: Room, stroke: 'na' | 'dha'): Signal {
  const high = blend(
    c,
    [ring(c, 1.2, TABLA[stroke]), 0.55],
    [hiss(c, 0.12, [3800, 0.8, 0.14, 0.0005, 0.008]), 1],
  )
  if (stroke === 'na') return unit(high)
  const heel = (t: number) => 92 * (1 + 0.5 * (1 - Math.exp(-t / 0.13)))
  const low = tone(high.length, c.sr, heel, hit(0.002, 0.26), [1, 0.34, 0.2])
  return unit(blend(c, [high, 1], [low, 0.9], [hiss(c, 0.2, [620, 0.8, 0.1, 0.001, 0.014]), 1]))
}

export const cajonBass = (c: Room) =>
  unit(
    blend(
      c,
      [skin(c, 0.5, 88, 0.3, 0.02, 0.075, [1, 0.2]), 1],
      [ring(c, 0.4, [228, 0.3, 0.03, 395, 0.16, 0.022]), 1],
      [hiss(c, 0.17, [1500, 0.7, 0.1, 0.0008, 0.012]), 1],
    ),
  )
// prettier-ignore
const PANEL: Modes = [
  234, 0.4, 0.028, 346, 0.36, 0.025, 566, 0.3, 0.018, 737, 0.24, 0.016, 1240, 0.2, 0.012,
]
export const cajonSlap = (c: Room) =>
  unit(
    blend(
      c,
      [ring(c, 0.4, PANEL), 1],
      // guitar strings lie against the thin front panel
      [hiss(c, 0.4, [2600, 0.8, 0.22, 0.001, 0.035, 5600, 0.8, 0.22, 0.001, 0.03]), 1],
    ),
  )

/** a short hard body: a few modes that are gone at once, and the tick of the contact */
export const block = (c: Room, modes: Modes, tick = 0.12, tickHz = 5000, hz = 1) =>
  unit(
    blend(
      c,
      [ring(c, 0.4, modes, { hz }), 1],
      [hiss(c, 0.03, [tickHz, 0.8, tick, 0.0003, 0.002]), 1],
    ),
  )

export const WOOD_BLOCK: Modes = [
  905, 1, 0.028, 1360, 0.5, 0.017, 1950, 0.3, 0.01, 3120, 0.1, 0.006,
]
const COWBELL: Modes = [
  587, 0.7, 0.08, 845, 1, 0.07, 1410, 0.3, 0.05, 2190, 0.3, 0.035, 3560, 0.2, 0.025,
]
export const cowbell = (c: Room) => block(c, COWBELL, 0.15)
