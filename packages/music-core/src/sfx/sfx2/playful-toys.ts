// SPDX-License-Identifier: Apache-2.0
/** Playful sounds: toys, the nursery and the playground. */
import { hit, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { glide, hold, type Mode } from './people-sport-kit'
import {
  BAR,
  BLOCK,
  BOARD,
  SHELL,
  TAU,
  body,
  harmonics,
  line,
  midi,
  sound,
  type Stage,
} from './playful-kit'

/** a hard plastic toy brick or shell */
const plastic = (f: number, tau = 0.009) => body(f, SHELL, tau, 0.5, 0.15)
/** a small maple block */
const block = (f: number) => body(f, BLOCK, 0.017, 0.5, 0.4)
/** a toy piano's rod: held at one end, so its overtones lie far off */
const rod = (note: number): Mode[] => {
  const f = midi(note)
  // prettier-ignore
  return [[f, 1, 0.5], [f * 2.02, 0.32, 0.3], [f * 3.05, 0.16, 0.16], [f * 6.27, 0.34, 0.07]]
}
/** a comb's tooth in a small box */
const plink = (note: number) => body(midi(note), [1, 2.01, 6.27], 0.28, 0.8, 0.9)

const woodKnock = (b: Stage, at: number, v: number, f: number) => {
  b.strike(at, v, block(f), 0.0003)
  b.puff(at, 0.45 * v, 2900, 0.8, 0.0025)
}

// prettier-ignore
export const toys: Sfx1Module[] = [
  // a motor of a few watts, and two axles of each car over every joint of the track
  sound('objects', 'toy-train-loop', 'Toy train', 'toytrain', 4.8, 'toy train, railway, track, model, clickety', (b) => {
    b.sing(0, 0.1, 4.8, () => 185, (t) => 0.8 + 0.2 * Math.sin((TAU * t) / 1.2), harmonics(14, 0.6))
    b.drive(0, 0.22, b.slips(4.8, () => 62, 0.05), plastic(1350, 0.004))
    b.bed(0.1, 900, 0.8)
    for (let i = 0; i < 8; i++)
      for (const [late, v] of [[0.12, 1], [0.205, 0.8], [0.39, 0.7], [0.475, 0.6]] as const) {
        b.strike(i * 0.6 + late, 0.75 * v * b.between(0.8, 1), body(1080, SHELL, 0.011, 0.4, 0.1), 0.0003, b.between(0.97, 1.03))
        b.strike(i * 0.6 + late, 0.5 * v, BOARD, 0.001)
      }
    return b.end(0.35, 0.12, 1.8)
  }),
  // five twists of the key: the pawl clicks, the spring groans tighter each time
  sound('objects', 'wind-up-key', 'Winding up a toy', 'windup', 2.2, 'wind up, key, toy, clockwork, spring', (b) => {
    for (let turn = 0; turn < 5; turn++) {
      const at = 0.005 + turn * 0.43
      for (let i = 0; i < 8; i++) {
        const t = at + 0.27 * (i / 8) ** 0.9
        b.strike(t, b.between(0.6, 0.9), body(1750 + 90 * turn, SHELL, 0.007, 0.4, 0.1), 0.0002, b.between(0.98, 1.02))
        b.puff(t, 0.5, 4300, 0.9, 0.0015)
      }
      b.drive(at, 0.28, b.slips(0.29, () => 120 + 28 * turn, 0.2, swell(0.29)), [[420 + 40 * turn, 1, 0.009], [980, 0.7, 0.005]])
      b.strike(at + 0.3, 0.3, body(520, SHELL, 0.012), 0.0006)
    }
    return b.end(0.25, 0.12, 2.2)
  }),
  // a tin toy walks: the escapement chatters, two flat feet land in turn
  sound('objects', 'wind-up-toy-loop', 'Wind-up toy walking', 'winduwlk', 4, 'wind up, clockwork, toy, walk, tin', (b) => {
    b.drive(0, 0.42, b.slips(4, () => 30, 0.03), body(1900, SHELL, 0.005, 0.4, 0.1))
    b.drive(0, 0.14, b.slips(4, () => 210, 0.05, (t) => 0.6 + 0.4 * Math.sin(TAU * 2.5 * t)), [[830, 1, 0.003], [2650, 1, 0.0015]])
    for (let i = 0; i < 20; i++) {
      const left = i % 2
      b.strike(i / 5 + 0.08, b.between(0.7, 0.9), body(left ? 690 : 820, SHELL, 0.018, 0.5, 0.2), 0.0004)
      b.strike(i / 5 + 0.102, 0.35, body(left ? 1020 : 1180, SHELL, 0.01), 0.0003)
      b.strike(i / 5 + 0.08, 0.6, BOARD, 0.001)
    }
    return b.end(0.3, 0.12, 1.9)
  }),
  // four stiff steps of a plastic robot and its answer
  sound('objects', 'toy-robot', 'Toy robot', 'toyrobot', 2.9, 'robot, toy, walk, beep, motor', (b) => {
    for (let i = 0; i < 4; i++) {
      const at = 0.01 + i * 0.5
      const whirr = line([0, 190], [0.06, 270], [0.26, i % 2 ? 250 : 300], [0.32, 210])
      b.sing(at, 0.22, 0.34, whirr, hold(0.34, 0.02, 0.03), harmonics(18, 0.45))
      b.drive(at, 0.35, b.slips(0.34, (t) => whirr(t) / 3.1, 0.06, hold(0.34, 0.02, 0.03)), plastic(1500, 0.003))
      b.strike(at + 0.36, 1.1, plastic(i % 2 ? 390 : 440, 0.02), 0.0005)
      b.strike(at + 0.36, 0.8, BOARD, 0.001)
      b.puff(at + 0.36, 0.6, 2400, 0.8, 0.003)
    }
    for (const [at, f, s] of [[2.1, 1320, 0.09], [2.23, 1760, 0.09], [2.36, 1100, 0.2]] as const)
      b.sing(at, 0.42, s, () => f, hold(s, 0.004, 0.01), [1, 0, 0.3, 0, 0.15])
    return b.end(0.3, 0.14, 1.7)
  }),
  // a child's uneven little phrase and the two-note end
  sound('music', 'toy-piano', 'Toy piano', 'toypiano', 2.9, 'toy piano, child, plink, tune, cute', (b) => {
    for (const [at, note] of [[0, 76], [0.24, 79], [0.5, 74], [0.73, 81], [0.99, 77], [1.35, 83], [1.58, 72], [1.62, 84]] as const) {
      b.strike(at + 0.004, b.between(0.55, 0.8), rod(note), 0.0004)
      b.strike(at + 0.004, 0.5, plastic(880, 0.007), 0.0004)
      b.puff(at + 0.13, 0.12, 1200, 1, 0.006, 0.002)
    }
    return b.end(0.45, 0.16, 1.3)
  }),
  // the crank plays a slowing waltz of its own, the lid flies open
  sound('cartoon', 'jack-in-the-box', 'Jack-in-the-box', 'jackbox', 3.5, 'jack in the box, surprise, pop, toy, spring', (b) => {
    let at = 0.004
    let gap = 0.175
    for (const [i, note] of [72, 76, 79, 74, 77, 81, 79, 71, 74].entries()) {
      b.strike(at, i % 3 ? 0.36 : 0.5, plink(note), 0.0004)
      for (const part of [0, 0.5]) b.strike(at + part * gap, 0.16, body(2100, SHELL, 0.004, 0.4, 0.1), 0.0002)
      at += gap
      gap *= 1.07
    }
    at += 0.08
    b.strike(at, 1.2, block(520), 0.0004)
    b.puff(at, 1.6, 1500, 0.6, 0.008)
    b.thump(at, 0.9, 220, 110, 0.03)
    const swing = (t: number) => Math.sin(TAU * (11 * t - 1.6 * t * t))
    const coil = (t: number) => 235 * (1 + 0.5 * Math.min(1, t / 0.1)) * (1 + 0.24 * Math.exp(-t / 0.4) * swing(t))
    b.sing(at + 0.01, 0.75, 1.15, coil, (t) => hit(0.004, 0.3)(t) * hold(1.15, 0.001, 0.2)(t), harmonics(10, 0.75))
    b.strike(at + 0.21, 0.4, block(700), 0.0004)
    return b.end(0.4, 0.14, 1.7)
  }),
  // a tin humming top: pumped three times, it sings a chord, sways, and falls on its side
  sound('objects', 'spinning-top', 'Spinning top', 'spintop', 3.5, 'spinning top, hum, tin toy, whirl, spin', (b) => {
    for (const at of [0.005, 0.26, 0.5]) {
      b.drive(at, 0.5, b.slips(0.19, glide(90, 230, 0.19), 0.05, swell(0.19)), body(1300, SHELL, 0.006, 0.4, 0.1))
      b.strike(at + 0.2, 0.3, plastic(700), 0.0005)
    }
    const spin = line([0, 0.55], [0.3, 0.8], [0.7, 1], [1.7, 0.97], [2.7, 0.78])
    const loud = line([0, 0], [0.7, 0.9], [1.6, 1], [2.3, 0.6], [2.65, 0])
    for (const [f, v] of [[415, 1], [523, 0.8], [622, 0.7], [831, 0.35]] as const) {
      const sway = b.between(0, TAU)
      b.sing(0.15, 0.24 * v, 2.7, (t) => f * spin(t), (t) => loud(t) * (1 + 0.3 * Math.sin(TAU * (5.5 - 0.7 * t) * t + sway)), [1, 0.35, 0.12, 0.08])
    }
    b.air(0.15, 0.2, 2.7, (t) => 1600 * spin(t), 2, loud)
    let gap = 0.13
    for (let at = 2.72; at < 3.32; at += gap) {
      b.strike(at, 0.75 * (1 - (at - 2.72) / 0.75), body(760, SHELL, 0.03, 0.5, 0.2), 0.0003, b.between(0.96, 1.04))
      b.strike(at, 0.4, BOARD, 0.001)
      gap = Math.max(0.03, gap * 0.86)
    }
    return b.end(0.4, 0.14, 1.4)
  }),
  // glass balls on a wooden floor: bright clicks where they meet, a low roll after
  sound('objects', 'marbles', 'Marbles', 'marbles', 2.3, 'marbles, glass, roll, click, game', (b) => {
    const click = (at: number, v: number) =>
      b.strike(at, v, [[3900, 1, 0.006], [6300, 0.8, 0.004], [8900, 0.5, 0.003]], 0.0001, b.between(0.85, 1.2))
    for (const at of [0.004, 0.09, 0.21])
      b.drop(at, b.between(0.12, 0.16), 0.62, 6, (t, v) => {
        click(t, 0.5 * v)
        b.strike(t, 0.8 * v, BOARD, 0.0006, b.between(1.3, 1.7))
      })
    for (let i = 0; i < 15; i++) {
      const u = b.between(0, 1)
      click(0.35 + 1.5 * u, (0.95 - 0.6 * u) * b.between(0.3, 1))
    }
    const roll = (t: number) => hold(2.1, 0.3, 1.1)(t) * (0.7 + 0.3 * Math.sin(TAU * 13 * t))
    b.drive(0.15, 0.3, b.grit(2.1, () => 260, roll), [[330, 1, 0.006], [760, 0.7, 0.004], [1500, 0.4, 0.002]])
    return b.end(0.4, 0.14, 2)
  }),
  // six blocks, each set down with a small push; a higher tower answers lower
  sound('objects', 'blocks-stack', 'Stacking wooden blocks', 'blocks', 2.9, 'wooden blocks, stack, build, toy, tower', (b) => {
    for (let i = 0; i < 6; i++) {
      const at = 0.006 + i * 0.47 + (i ? b.between(-0.02, 0.03) : 0)
      const f = 890 - 52 * i + b.between(-30, 30)
      woodKnock(b, at, 0.9, f)
      woodKnock(b, at + b.between(0.028, 0.045), 0.4, f * 1.16)
      b.drive(at + 0.06, 0.12, b.grit(0.09, () => 1500, swell(0.09)), [[1500, 1, 0.0012], [3300, 0.8, 0.0008]])
      b.strike(at, 0.35, BOARD, 0.001)
    }
    return b.end(0.35, 0.13, 3.2)
  }),
  // the tower goes: one lean, then all of them at once, the last ones roll over
  sound('objects', 'blocks-fall', 'Wooden blocks falling', 'blocfall', 1.9, 'wooden blocks, fall, tumble, crash, toy', (b) => {
    woodKnock(b, 0.005, 0.3, 700)
    for (let i = 0; i < 34; i++) {
      const u = b.between(0, 1) ** 1.7
      const v = (1 - 0.65 * u) * b.between(0.35, 1)
      const at = 0.14 + 1.25 * u
      woodKnock(b, at, v, b.between(560, 1150))
      b.strike(at, 0.7 * v, BOARD, 0.001, b.between(0.9, 1.3))
    }
    for (const [at, v] of [[1.52, 0.4], [1.6, 0.28], [1.65, 0.18]] as const) woodKnock(b, at, v, 640)
    return b.end(0.4, 0.15, 2.2)
  }),
  // the pivot groans up, the seat meets the ground; and back
  sound('objects', 'seesaw', 'Seesaw', 'seesaw', 2.8, 'seesaw, playground, creak, up and down, child', (b) => {
    for (const [at, from, to, pitch] of [[0, 62, 128, 1], [1.35, 118, 58, 0.84]] as const) {
      const rub = line([0, from], [0.5, (from + to) / 1.7], [1, to])
      const load = (t: number) => swell(1, 0.8)(t) * (0.75 + 0.25 * Math.sin(TAU * 4 * t))
      const iron: Mode[] = [[430 * pitch, 0.8, 0.012], [870 * pitch, 1, 0.012], [1390 * pitch, 0.8, 0.008], [2450 * pitch, 0.5, 0.005]]
      b.drive(at, 0.75, b.slips(1, rub, 0.12, load), iron)
      b.thump(at + 1.06, 1.1, 120, 72, 0.04)
      b.strike(at + 1.06, 1, body(165, BAR, 0.035), 0.001)
      b.puff(at + 1.06, 0.7, 480, 0.7, 0.015)
      b.strike(at + 1.1, 0.25, body(980, SHELL, 0.02), 0.0004)
    }
    return b.end(0.35, 0.08, 1.7)
  }),
  // chains on their hooks: one squeal as the swing goes out, a lower one as it returns
  sound('objects', 'swing-loop', 'Playground swing', 'swing', 5, 'swing, playground, squeak, chain, child', (b) => {
    for (const start of [0, 2.5])
      for (const [late, from, to, v] of [[0.35, 390, 560, 1], [1.6, 480, 330, 0.8]] as const) {
        const at = start + late
        const rub = line([0, from], [0.3, to], [0.62, (from + to) / 2])
        b.drive(at, 0.75 * v, b.slips(0.62, rub, 0.035, swell(0.62, 0.8)), [[1120, 1, 0.004], [2050, 0.9, 0.003], [3300, 0.5, 0.002]])
        for (let k = 0; k < 3; k++) b.strike(at + b.between(0.5, 0.8), 0.12, body(b.between(1700, 2300), SHELL, 0.02), 0.0003)
        b.air(at - 0.95, 0.7, 0.95, 480, 0.8, swell(0.95))
      }
    b.bed(0.09, 700, 0.5)
    return b.end(0.4, 0.08, 1.4)
  }),
  // trousers on sheet steel, faster to the end, then two feet in the sand
  sound('objects', 'playground-slide', 'Playground slide', 'slide', 2.25, 'slide, playground, swish, child, sand', (b) => {
    const go = line([0, 0.15], [0.4, 0.5], [1.45, 1], [1.6, 1])
    const on = (t: number) => hold(1.62, 0.12, 0.08)(t) * go(t)
    b.air(0, 0.6, 1.62, (t) => 380 + 800 * go(t), 1.1, on)
    b.air(0, 0.18, 1.62, 3000, 0.8, on)
    b.drive(0, 0.55, b.grit(1.62, (t) => 25 + 60 * go(t), on), body(118, SHELL, 0.045, 0.4, 0.2))
    for (const at of [0.42, 0.98])
      b.drive(at, 0.6, b.slips(0.12, glide(420, 610, 0.12), 0.05, swell(0.12)), [[1300, 1, 0.003], [2400, 0.6, 0.002]])
    for (const [at, v] of [[1.7, 1], [1.76, 0.8]] as const) {
      b.thump(at, 1.1 * v, 115, 66, 0.035)
      b.puff(at, 1.5 * v, 1700, 0.5, 0.03, 0.004)
    }
    b.drive(1.75, 0.3, b.grit(0.5, (t) => 700 * Math.exp(-t / 0.12) + 5, (t) => Math.exp(-t / 0.2)), [[3300, 1, 0.0008]])
    return b.end(0.3, 0.08, 1.7)
  }),
  // a squeaky trigger, a thin jet, drops on the ground
  sound('objects', 'water-pistol', 'Water pistol', 'squirt', 1.9, 'water pistol, squirt, summer, spray, toy', (b) => {
    for (const [i, at] of [0.01, 0.5, 0.94].entries()) {
      b.strike(at, 0.55, plastic(1250, 0.006), 0.0004)
      b.drive(at, 0.18, b.slips(0.07, glide(500, 800, 0.07), 0.05, swell(0.07)), [[1700, 1, 0.002]])
      const jet = (t: number) => hold(0.24, 0.012, 0.09)(t) * (0.8 + 0.2 * Math.sin(TAU * 38 * t))
      b.air(at + 0.045, 1.5, 0.24, glide(5200, 3000, 0.24), 1.1, jet)
      b.air(at + 0.045, 0.7, 0.24, glide(1500, 1050, 0.24), 3, jet)
      b.strike(at + 0.31, 0.25, plastic(900, 0.006), 0.0004)
      for (let k = 0; k < 9; k++) {
        const t = at + 0.24 + b.between(0, i === 2 ? 0.55 : 0.22)
        b.puff(t, b.between(0.15, 0.45), b.between(1800, 4200), 1.5, 0.004)
        b.sing(t, 0.12, 0.04, glide(900, 1500, 0.04), hit(0.001, 0.008))
      }
    }
    return b.end(0.2, 0.06, 1.8)
  }),
  sound('objects', 'pillow-hit', 'Pillow hit', 'pillow', 0.8, 'pillow, fight, soft, feathers, bed', (b) => {
    b.air(0, 0.7, 0.13, glide(350, 900, 0.13), 1, swell(0.13, 1.6))
    b.thump(0.115, 0.8, 150, 78, 0.045, 0.006)
    b.puff(0.115, 3.9, 450, 0.6, 0.045, 0.005)
    b.puff(0.12, 0.8, 1500, 0.6, 0.02, 0.004)
    // the filling settles
    b.drive(0.17, 0.6, b.grit(0.5, (t) => 900 * Math.exp(-t / 0.15) + 5, (t) => Math.exp(-t / 0.18)), [[1900, 1, 0.0015], [900, 1, 0.002]])
    return b.end(0.25, 0.08, 1.6)
  }),
  // a dry finger over tight rubber: it grips and slips hundreds of times a second
  sound('objects', 'balloon-rub', 'Balloon rubbed', 'balrub', 2, 'balloon, squeak, rub, rubber, party', (b) => {
    for (const [at, s, from, mid, to] of [[0.005, 0.38, 310, 520, 430], [0.47, 0.24, 560, 700, 480], [0.8, 0.5, 280, 390, 760], [1.42, 0.45, 690, 520, 240]] as const) {
      const rub = line([0, from], [s * 0.5, mid], [s, to])
      const press = (t: number) => hold(s, 0.03, 0.05)(t) * (0.8 + 0.2 * Math.sin(TAU * 17 * t))
      b.drive(at, 0.7, b.slips(s, rub, 0.045, press), [[260, 0.4, 0.006], [840, 1, 0.003], [1900, 0.8, 0.0018], [3600, 0.4, 0.001]])
      b.air(at, 0.18, s, 2600, 1, press)
    }
    return b.end(0.3, 0.12, 1.5)
  }),
  // a taut sail in gusts: the cloth cracks in uneven runs, the line hums a little
  sound('objects', 'kite-loop', 'Kite in the wind', 'kite', 6, 'kite, wind, flutter, beach, flapping', (b) => {
    const gust = (t: number) => 0.62 + 0.25 * Math.sin((TAU * t) / 6) + 0.13 * Math.sin((TAU * t) / 2 + 1)
    b.bed(0.14, 420, 0.7, gust)
    for (let t = 0.1; t < 5.88; t += b.between(0.08, 0.19) / (0.6 + 0.6 * gust(t))) {
      const v = gust(t) ** 1.5 * b.between(0.3, 1)
      b.puff(t, 1.6 * v, b.between(380, 760), 0.9, 0.018, 0.004)
      b.puff(t + 0.004, 0.9 * v, b.between(1700, 3000), 0.8, 0.006, 0.0008)
    }
    b.sing(0, 0.035, 6, () => 196, (t) => gust(t) ** 2 * (1 + 0.5 * Math.sin((TAU * t) / 0.75)), [1, 0.5, 0.5, 0.2])
    return b.end(0.3, 0.05, 1.6)
  }),
  // the last of the glue: a wet splutter, then the bottle draws its breath
  sound('objects', 'squeeze-bottle', 'Squeeze bottle', 'squeeze', 1.6, 'squeeze, bottle, glue, ketchup, splutter', (b) => {
    const press = line([0, 0], [0.04, 0.8], [0.25, 0.5], [0.32, 1], [0.6, 0.8], [0.72, 0])
    b.drive(0, 0.7, b.slips(0.72, line([0, 38], [0.3, 62], [0.7, 27]), 0.45, press), [[380, 0.9, 0.007], [820, 1, 0.005], [1750, 0.7, 0.002]])
    b.air(0, 0.5, 0.72, 2300, 0.8, press)
    for (let i = 0; i < 12; i++)
      b.sing(b.between(0.03, 0.68), 0.22, 0.06, glide(b.between(380, 800), 1100, 0.06), hit(0.002, 0.012))
    // air goes back in through a narrow mouth; the walls spring out
    b.air(0.86, 0.9, 0.5, glide(1100, 1900, 0.5), 5, hold(0.5, 0.05, 0.2))
    b.air(0.86, 0.4, 0.5, 3600, 1, hold(0.5, 0.05, 0.2))
    b.strike(1.3, 0.5, plastic(310, 0.012), 0.001)
    return b.end(0.25, 0.08, 1.7)
  }),
  // beads in a plastic ball
  sound('objects', 'baby-rattle', 'Baby rattle', 'rattle', 1.7, 'rattle, baby, toy, shake, beads', (b) => {
    for (let i = 0; i < 7; i++)
      for (const [late, n] of [[0, 9], [0.1, 5]] as const)
        for (let k = 0; k < n; k++)
          b.strike(0.01 + i * 0.22 + late + 0.035 * b.between(0, 1) ** 2, b.between(0.2, 0.6), plastic(i % 2 ? 1180 : 1260, 0.013), 0.0002, b.between(0.985, 1.015))
    return b.end(0.25, 0.1, 2)
  }),
  // a tin drum with a snare of two wires, played by a small and serious person
  sound('music', 'toy-drum', 'Toy drum', 'toydrum', 1.95, 'toy drum, tin drum, child, march, parade', (b) => {
    for (const [at, v] of [[0, 1], [0.24, 0.6], [0.36, 0.7], [0.48, 1], [0.72, 0.9], [0.96, 0.6], [1.08, 0.7], [1.2, 0.75], [1.32, 0.8], [1.46, 1]] as const) {
      const t = at + 0.005 + b.between(0, 0.014)
      b.sing(t, 0.8 * v, 0.2, (s) => 285 * (1 + 0.2 * Math.exp(-s / 0.012)), hit(0.001, 0.035), [1, 0.2])
      b.strike(t, 0.5 * v, [[454, 1, 0.025], [610, 0.7, 0.02]], 0.0004)
      b.strike(t, 0.3 * v, body(1130, SHELL, 0.05, 0.5, 0.2), 0.0003)
      b.drive(t, 0.5 * v, b.grit(0.1, (s) => 2600 * Math.exp(-s / 0.03) + 5, (s) => Math.exp(-s / 0.035)), [[2700, 1, 0.001], [5200, 0.9, 0.0007]])
      b.puff(t, 0.6 * v, 1900, 0.8, 0.003)
    }
    return b.end(0.4, 0.14, 1.9)
  }),
  // the reed speaks, the paper tongue races out, then it curls up again
  sound('objects', 'party-blower', 'Party blower', 'blower', 1.5, 'party blower, birthday, noisemaker, unroll, fun', (b) => {
    const blow = line([0, 0], [0.05, 1], [0.72, 0.9], [0.8, 0])
    const f = (t: number) => (372 + 70 * Math.min(1, t / 0.12) - 60 * Math.max(0, t - 0.6)) * (1 + 0.018 * Math.sin(TAU * 27 * t))
    b.sing(0, 0.34, 0.82, f, blow, harmonics(22, 0.15))
    b.mouth(() => 1500, 1.1, 0.5)
    b.air(0, 0.2, 0.82, 2900, 0.8, blow)
    b.drive(0.03, 1.1, b.grit(0.26, (t) => 380 - 700 * t), [[1500, 1, 0.002], [3800, 1, 0.001]])
    b.puff(0.29, 1.4, 1200, 0.7, 0.006)
    b.drive(0.86, 0.7, b.grit(0.42, (t) => 90 + 420 * t, hold(0.42, 0.05, 0.03)), [[1250, 1, 0.002], [3100, 1, 0.001]])
    b.puff(1.28, 0.9, 900, 0.8, 0.006)
    return b.end(0.35, 0.12, 1.6)
  }),
  // a dimple of spring steel in a tin frog: in with a click, out with a duller clack
  sound('objects', 'tin-frog', 'Tin frog clicker', 'tinfrog', 1.5, 'clicker, frog, tin toy, click clack, snap', (b) => {
    for (const [at, held] of [[0.005, 0.13], [0.36, 0.13], [0.71, 0.09], [0.93, 0.09], [1.15, 0.09]] as const)
      for (const [late, f, v] of [[0, 2350, 1], [held, 1720, 0.75]] as const) {
        b.strike(at + late, v, body(f, SHELL, 0.011, 0.35, 0.1), 0.0001, b.between(0.99, 1.01))
        b.strike(at + late, 0.5 * v, [[640, 1, 0.008]], 0.0004)
        b.puff(at + late, 0.8 * v, 4600, 0.8, 0.0012, 0.0002)
      }
    return b.end(0.3, 0.13, 2.6)
  }),
  // drawn back click by click, let go, and gone over the floorboards
  sound('objects', 'pull-back-car', 'Pull-back toy car', 'toycar', 2.7, 'toy car, pull back, race, wheels, child', (b) => {
    for (let i = 0; i < 13; i++) {
      const at = 0.005 + 0.62 * (i / 13)
      b.strike(at, 0.5, plastic(1500 + 25 * i, 0.005), 0.0002)
      b.puff(at, 0.3, 4000, 1, 0.0015)
    }
    const speed = line([0, 0.25], [0.3, 1], [0.7, 0.9], [1.9, 0.45])
    const away = (t: number) => hold(1.9, 0.03, 0.7)(t) * (0.25 + 0.75 * Math.exp(-t / 0.75))
    b.drive(0.75, 0.65, b.slips(1.9, (t) => 620 * speed(t), 0.05, away), [[900, 0.6, 0.002], [1900, 1, 0.0015], [3900, 0.6, 0.001]])
    b.sing(0.75, 0.16, 1.9, (t) => 620 * speed(t), away, harmonics(6, 0.4))
    b.air(0.75, 0.55, 1.9, (t) => 350 + 500 * speed(t), 0.8, away)
    for (const at of [1.0, 1.05, 1.29, 1.34, 1.66, 1.72]) b.strike(at, 0.55 * away(at - 0.75), BOARD, 0.0008, 1.4)
    return b.end(0.35, 0.12, 1.7)
  }),
  // four plastic bricks pressed home: a scrape of the studs, then the fit
  sound('objects', 'bricks-click', 'Toy bricks clicking', 'brickclk', 1.9, 'toy bricks, plastic, click, build, snap', (b) => {
    for (const [i, at] of [0.005, 0.5, 0.95, 1.38].entries()) {
      b.strike(at, 0.35, plastic(1900 + 130 * i, 0.007), 0.0002)
      b.drive(at + 0.05, 0.25, b.slips(0.06, glide(260, 700, 0.06), 0.15, swell(0.06, 1.4)), [[2100, 1, 0.0018], [3700, 0.7, 0.001]])
      b.strike(at + 0.12, 1, plastic(1150 + 90 * i, 0.012), 0.0002)
      b.strike(at + 0.12, 0.6, [[420, 1, 0.01]], 0.0005)
      b.puff(at + 0.12, 0.8, 3600, 0.7, 0.002)
    }
    return b.end(0.25, 0.12, 3.4)
  }),
  // two hands in a full box
  sound('objects', 'bricks-box', 'Rummaging toy bricks', 'brickbox', 2.7, 'toy bricks, rummage, search, plastic, box', (b) => {
    const dig = (t: number) =>
      0.12 + swell(0.95)(t) + 0.85 * swell(0.8)(t - 0.85) + swell(0.95)(t - 1.6)
    for (let t = 0.004; t < 2.5; t += b.between(0.4, 1.6) / (24 + 75 * dig(t))) {
      const v = dig(t) * b.between(0.25, 1) ** 1.5
      b.strike(t, v, plastic(b.between(900, 2600), b.between(0.005, 0.011)), 0.0002)
      b.strike(t, 0.35 * v, [[b.between(260, 420), 1, 0.011]], 0.0008)
    }
    return b.end(0.25, 0.1, 2)
  }),
]
