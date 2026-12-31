// SPDX-License-Identifier: Apache-2.0
/** Playful sounds: small everyday handling of bags, clothes and pocket things. */
import { swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { glide, hold } from './people-sport-kit'
import { BLOCK, BOARD, SHELL, TAU, body, line, sound, type Stage } from './playful-kit'

/** a small steel or brass fitting */
const fitting = (f: number, tau = 0.014) => body(f, SHELL, tau, 0.35, 0.1)

const snap = (b: Stage, at: number, v: number, f: number) => {
  b.strike(at, v, fitting(f), 0.0001)
  b.puff(at, 0.9 * v, 3800, 0.7, 0.0018, 0.0002)
}

// prettier-ignore
export const handling: Sfx1Module[] = [
  // cloth and books land together, bottle and pens a moment later, the straps last
  sound('objects', 'backpack-down', 'Backpack put down', 'backpack', 1, 'backpack, bag, drop, school, travel', (b) => {
    b.air(0, 0.4, 0.12, 900, 0.8, swell(0.12))
    b.thump(0.1, 1.4, 120, 66, 0.045, 0.004)
    b.strike(0.1, 0.9, BOARD, 0.002)
    b.puff(0.1, 2.7, 520, 0.6, 0.03, 0.003)
    for (let i = 0; i < 9; i++) b.strike(0.12 + 0.2 * b.between(0, 1) ** 1.5, b.between(0.12, 0.35), body(b.between(420, 1300), BLOCK, 0.01), 0.0005)
    b.puff(0.26, 0.9, 700, 0.7, 0.05, 0.02)
    for (const [at, v] of [[0.38, 0.3], [0.45, 0.18], [0.62, 0.15]] as const) snap(b, at, v, 1700)
    b.air(0.4, 0.35, 0.5, 1500, 0.7, swell(0.5, 0.6))
    return b.end(0.35, 0.12, 2.6)
  }),
  // catch, runner up the shaft, and the canopy goes tight like a drum
  sound('objects', 'umbrella-open', 'Umbrella opened', 'umbropen', 0.75, 'umbrella, open, rain, automatic, whoosh', (b) => {
    snap(b, 0.005, 0.7, 1900)
    b.drive(0.03, 0.4, b.slips(0.2, glide(130, 420, 0.2), 0.1, hold(0.2, 0.02, 0.02)), [[1250, 1, 0.003], [2700, 0.8, 0.002]])
    b.air(0.03, 1.5, 0.24, glide(420, 1500, 0.24), 0.8, swell(0.24, 1.7))
    b.thump(0.24, 1.5, 190, 98, 0.045, 0.002)
    b.puff(0.24, 2.6, 480, 0.6, 0.03, 0.002)
    b.puff(0.24, 1.1, 2000, 0.7, 0.012)
    b.strike(0.245, 0.4, body(610, [1, 1.7, 2.9, 4.4], 0.06, 0.6, 0.3), 0.0004)
    snap(b, 0.29, 0.5, 1500)
    // the cloth trembles once more
    for (let i = 0; i < 5; i++) b.puff(0.33 + 0.055 * i, 0.5 * 0.65 ** i, 420, 1, 0.014, 0.005)
    return b.end(0.35, 0.12, 1.9)
  }),
  // three jerks throw the water off the cloth
  sound('objects', 'umbrella-shake', 'Umbrella shaken dry', 'umbshake', 1.55, 'umbrella, shake, drops, wet, rain', (b) => {
    for (const at of [0.005, 0.4, 0.76]) {
      b.puff(at, 1.6, 420, 0.7, 0.028, 0.012)
      b.puff(at + 0.07, 2.1, 620, 0.6, 0.024, 0.005)
      b.puff(at + 0.07, 0.9, 2100, 0.7, 0.012, 0.002)
      b.strike(at + 0.075, 0.18, body(720, [1, 1.7, 2.9], 0.03), 0.0005)
      for (let i = 0; i < 20; i++) {
        const t = at + 0.12 + 0.5 * b.between(0, 1) ** 1.6
        b.puff(t, b.between(0.12, 0.5), b.between(2200, 5200), 1.6, 0.0035)
        if (i % 3 === 0) b.sing(t, 0.13, 0.04, glide(b.between(800, 1300), 1900, 0.04), (s) => Math.exp(-s / 0.008))
      }
    }
    return b.end(0.3, 0.1, 1.7)
  }),
  // leather through the frame, the pin in its hole, the frame let down
  sound('objects', 'belt-buckle', 'Belt buckle', 'buckle', 1.25, 'belt, buckle, leather, dress, metal', (b) => {
    for (const [at, v] of [[0.005, 0.7], [0.06, 0.45], [0.13, 0.3]] as const) b.strike(at, v, fitting(1420, 0.03), 0.0002, b.between(0.98, 1.03))
    const pull = hold(0.42, 0.08, 0.1)
    b.air(0.2, 0.8, 0.42, glide(800, 1300, 0.42), 1.2, pull)
    b.drive(0.2, 0.4, b.slips(0.42, line([0, 45], [0.42, 95]), 0.4, pull), [[520, 1, 0.006], [1250, 0.8, 0.003]])
    b.strike(0.68, 0.9, fitting(1880, 0.024), 0.0002)
    b.puff(0.68, 0.5, 900, 0.8, 0.008)
    b.strike(0.86, 0.8, fitting(1420, 0.04), 0.0002)
    b.strike(0.93, 0.35, fitting(1450, 0.035), 0.0002)
    b.puff(0.86, 0.8, 420, 0.8, 0.015, 0.002)
    return b.end(0.25, 0.1, 2)
  }),
  // stud and ring: two clicks a few thousandths apart, through cloth
  sound('objects', 'press-studs', 'Snap fasteners', 'presstud', 1.25, 'snap, fastener, button, jacket, press stud', (b) => {
    for (const at of [0.03, 0.36, 0.68, 0.98]) {
      const p = b.between(0.95, 1.06)
      b.puff(at - 0.025, 0.5, 620, 0.9, 0.012, 0.008)
      b.strike(at, 0.55, fitting(2700 * p, 0.004), 0.0001)
      b.strike(at + 0.0065, 1, fitting(2050 * p, 0.006), 0.0001)
      b.puff(at + 0.0065, 1.1, 3600, 0.7, 0.0016, 0.0002)
      b.strike(at + 0.007, 0.8, [[330, 1, 0.012]], 0.0008)
    }
    return b.end(0.2, 0.08, 2.8)
  }),
  // the hook meets the rail, slides, and the wood swings against its neighbour
  sound('objects', 'coat-hanger', 'Coat hanger', 'hanger', 1.6, 'coat hanger, wardrobe, closet, clothes, rail', (b) => {
    const rail = body(385, [1, 2.76, 5.4, 8.9], 0.11, 0.55, 0.2)
    b.strike(0.005, 0.7, rail, 0.0002)
    snap(b, 0.005, 0.5, 2500)
    b.drive(0.05, 0.4, b.slips(0.28, line([0, 240], [0.28, 420]), 0.25, swell(0.28)), [[1060, 1, 0.012], [2080, 1, 0.008], [3420, 0.7, 0.005]])
    for (const [at, v] of [[0.4, 0.9], [0.58, 0.55], [0.76, 0.38], [0.95, 0.24], [1.13, 0.14]] as const) {
      b.strike(at, v, body(560, BLOCK, 0.018, 0.5, 0.4), 0.0004, b.between(0.97, 1.03))
      b.strike(at, 0.18 * v, rail, 0.0004)
    }
    return b.end(0.3, 0.1, 2)
  }),
  // hard little wheels under a hollow shell; every joint of the paving knocks twice
  sound('objects', 'suitcase-wheels-loop', 'Rolling suitcase', 'suitcase', 4.8, 'suitcase, wheels, travel, airport, pavement', (b) => {
    const even = (t: number) => 1 + 0.12 * Math.sin((TAU * t) / 1.6)
    b.bed(0.26, 330, 0.8, even)
    b.bed(0.07, 1500, 0.7, even)
    b.drive(0, 0.26, b.grit(4.8, () => 420), [[210, 1, 0.009], [540, 1, 0.006], [1250, 0.8, 0.003]])
    for (let i = 0; i < 12; i++) {
      const at = i * 0.4 + 0.15 + b.between(0, 0.012)
      for (const [late, v] of [[0.005, 1], [0.075, 0.7]] as const) {
        b.strike(at + late, 0.9 * v * b.between(0.8, 1), body(232, SHELL, 0.022, 0.5, 0.2), 0.0005)
        b.puff(at + late, 0.7 * v, 2100, 0.7, 0.004)
      }
    }
    return b.end(0.35, 0.08, 1.8)
  }),
  // thumb on the button: the hasp flies up on its spring and beats the lid
  sound('objects', 'suitcase-latches', 'Suitcase latches', 'latches', 1.4, 'suitcase, latch, briefcase, open, click', (b) => {
    const lid = body(172, SHELL, 0.03, 0.5, 0.3)
    for (const [at, p] of [[0.005, 1], [0.44, 1.06]] as const) {
      snap(b, at, 0.45, 2300 * p)
      b.strike(at + 0.035, 1, fitting(1240 * p, 0.035), 0.0002)
      b.puff(at + 0.035, 0.9, 3000, 0.7, 0.003)
      b.strike(at + 0.035, 0.9, lid, 0.0006)
      b.strike(at + 0.075, 0.35, fitting(1240 * p, 0.03), 0.0002)
      b.sing(at + 0.04, 0.12, 0.2, (t) => 510 * (1 + 0.08 * Math.sin(TAU * 32 * t)), (t) => Math.exp(-t / 0.05), [1, 0.6, 0.5, 0.3])
    }
    b.drive(0.85, 0.22, b.slips(0.3, glide(85, 140, 0.3), 0.25, swell(0.3)), [[720, 1, 0.006], [1650, 0.7, 0.003]])
    return b.end(0.3, 0.12, 2.1)
  }),
  // a bunch on a wooden table: all at once, then they slide over each other
  sound('objects', 'keys-table', 'Keys on a table', 'keystabl', 0.9, 'keys, table, drop, home, jingle', (b) => {
    b.strike(0.005, 1.1, body(150, [1, 1.8, 2.7, 4.3], 0.022), 0.0006)
    b.puff(0.005, 0.9, 2300, 0.6, 0.004)
    for (let i = 0; i < 26; i++) {
      const u = b.between(0, 1) ** 2.2
      b.strike(0.006 + 0.5 * u, (0.6 - 0.45 * u) * b.between(0.4, 1), body(b.between(2100, 4300), [1, 1.51, 2.2, 2.9], 0.05, 0.6, 0.2), 0.0001)
      if (i % 3 === 0) b.strike(0.006 + 0.5 * u, 0.25, body(310, BLOCK, 0.012), 0.0005)
    }
    return b.end(0.3, 0.12, 2)
  }),
  // two crossed metal beads: they part with a tick and close with a clap of the whole frame
  sound('objects', 'handbag-clasp', 'Handbag clasp', 'clasp', 0.85, 'handbag, purse, clasp, snap, close', (b) => {
    snap(b, 0.005, 0.5, 1650)
    b.air(0.03, 0.14, 0.4, 1000, 0.8, swell(0.4))
    const at = 0.5
    b.strike(at - 0.004, 0.4, fitting(2500, 0.006), 0.0001)
    b.strike(at, 1.1, fitting(980, 0.032), 0.0002)
    b.puff(at, 1.2, 2400, 0.6, 0.0035)
    b.strike(at, 0.9, [[260, 1, 0.018]], 0.0008)
    b.puff(at, 0.9, 480, 0.7, 0.018, 0.002)
    return b.end(0.3, 0.13, 2.4)
  }),
  // the sprung hinge resists, tips over, and the padded shell claps shut
  sound('objects', 'glasses-case', 'Glasses case closed', 'glascase', 0.65, 'glasses, spectacles, case, shut, snap', (b) => {
    b.drive(0, 0.5, b.slips(0.24, line([0, 150], [0.24, 60]), 0.2, hold(0.24, 0.04, 0.02)), [[1450, 1, 0.005], [2850, 0.7, 0.003]])
    b.thump(0.26, 1.3, 330, 205, 0.022, 0.001)
    b.strike(0.26, 1, body(415, SHELL, 0.017, 0.6, 0.4), 0.0005)
    b.puff(0.26, 1.7, 1100, 0.6, 0.009)
    b.strike(0.262, 0.3, fitting(2200, 0.012), 0.0002)
    return b.end(0.3, 0.13, 2.2)
  }),
]
