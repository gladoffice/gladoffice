// SPDX-License-Identifier: Apache-2.0
/** Old crafts and the tools of a camp: each sound is led by the tool's own contact. */
import { hit } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import {
  BAR,
  IRON,
  LUMP,
  PLATE,
  STEEL,
  STONE,
  WOOD,
  body,
  line,
  push,
  scene,
} from './adventure-kit'
import { ramp, struck, type Mode } from './people-sport-kit'

const TAU = 2 * Math.PI

/** the shaft and nib of a feather: light, short, no low end */
const QUILL: Mode[] = [
  [1750, 0.7, 0.0011],
  [3300, 1, 0.0008],
  [5600, 0.6, 0.0005],
]

/** a small gong whose twin modes beat slowly */
const DING: Mode[] = [
  [2210, 1, 0.42],
  [2211.4, 0.5, 0.42],
  [5080, 0.4, 0.16],
  [8900, 0.2, 0.06],
]

export const craft: Sfx1Module[] = [
  scene(
    'objects',
    'quill-writing',
    'Quill writing',
    2.7,
    'quill, feather, ink, letter, history, writing',
    1.2,
    (s) => {
      // the nib is tapped off on the ink pot
      s.blow(0.02, 0.5, body(2900, [1, 2.32, 4.25], [38, 0.003]), 0.0001)
      s.blow(0.15, 0.32, body(2940, [1, 2.32, 4.25], [38, 0.003]), 0.0001)
      let t = 0.42
      for (let word = 0; t < 2.45; word++) {
        for (let k = 0; k < 3 + (word % 3) && t < 2.5; k++) {
          const long = s.rand(0.07, 0.15)
          const speed = push(long)
          const down = k % 2 ? 1 : 0.55
          // the paper's fibres catch the nib, more of them in the middle of a stroke
          s.creak(t, 0.34 * down, long, (u) => 170 + 260 * speed(u), 0.8, QUILL, speed)
          s.air(t, 0.2 * down, long, (u) => 2700 + 1500 * speed(u), 1.1, push(long, 1))
          t += long + s.rand(0.01, 0.035)
        }
        t += s.rand(0.11, 0.2)
      }
      s.room(0.3, 0.12)
    },
  ),

  scene(
    'machines',
    'printing-press',
    'Old printing press',
    3.2,
    'press, printing, lever, workshop, book, history',
    2,
    (s) => {
      const frame = body(170, PLATE, [20, 0.02])
      s.creak(0.02, 0.32, 0.85, line([0, 13], [0.85, 34]), 0.4, frame, push(0.85))
      s.creak(
        0.35,
        0.12,
        0.5,
        line([0, 90], [0.5, 150]),
        0.3,
        body(840, BAR, [40, 0.01]),
        push(0.5),
      )
      s.thump(0.93, 1.5, 120, 62, 0.07)
      s.blow(0.93, 0.8, frame, 0.0007)
      s.puff(0.93, 0.7, 480, 0.7, 0.03)
      s.creak(1.4, 0.2, 0.5, line([0, 32], [0.5, 15]), 0.4, frame, push(0.5))
      s.blow(1.95, 0.7, body(310, BAR, WOOD), 0.0004)
      s.blow(2, 0.3, body(760, PLATE, IRON), 0.0002)
      // the damp sheet comes off the type
      s.air(2.35, 0.2, 0.45, line([0, 1900], [0.45, 4200]), 0.8, push(0.45, 0.8))
      s.grains(
        2.35,
        2.8,
        () => 0.8,
        () => 130,
        [1500, 6000],
        0.002,
      )
      s.puff(2.84, 0.35, 900, 0.6, 0.03, 0.008)
      s.room(0.6, 0.25)
    },
  ),

  scene(
    'objects',
    'typewriter-return',
    'Typewriter return',
    1.75,
    'typewriter, bell, carriage, office, retro, new line',
    1.6,
    (s) => {
      s.put(struck(s.sr, DING, 0.0002), 0.02, 0.75)
      s.blow(0.42, 0.45, body(1250, PLATE, [90, 0.004]))
      s.blow(0.5, 0.45, body(1250, PLATE, [90, 0.004]))
      // the pawl runs over the teeth of the rack
      const speed = line([0.58, 45], [0.85, 105], [1.25, 80])
      for (let t = 0.58; t < 1.25; t += 1 / speed(t))
        s.blow(t, s.rand(0.3, 0.5), body(1900, PLATE, [160, 0.004]), 0.0001, s.rand(0.97, 1.03))
      s.air(0.58, 0.12, 0.68, line([0, 900], [0.4, 1700], [0.68, 1500]), 1, push(0.68))
      s.blow(1.27, 1.2, body(390, PLATE, [40, 0.006]), 0.0003)
      s.thump(1.27, 0.8, 190, 110, 0.03)
      s.room(0.35, 0.18)
    },
  ),

  scene(
    'machines',
    'windmill-loop',
    'Windmill',
    8,
    'windmill, sails, mill, wind, farm, history',
    1.3,
    (s) => {
      const wind = s.flutter(0.4, 0.25)
      const sail = (t: number) => Math.sin(Math.PI * (t % 1)) ** 2
      s.bed(0.09, 260, 0.6, wind)
      s.bed(
        0.4,
        (t) => 280 + 420 * sail(t),
        0.9,
        (t) => sail(t) ** 2 * wind(t),
      )
      for (let k = 0; k < 24; k++)
        s.blow(
          k / 3 + s.rand(0, 0.02),
          k % 3 ? 0.13 : 0.24,
          body(230, LUMP, WOOD),
          0.0009,
          s.rand(0.96, 1.04),
        )
      for (const t of [0.55, 2.6, 4.5, 6.6])
        s.creak(
          t,
          0.11,
          0.8,
          line([0, 16], [0.4, 27], [0.8, 14]),
          0.35,
          body(s.rand(270, 340), BAR, WOOD),
          push(0.8, 1),
        )
      s.room(0.5, 0.15)
    },
    0.45,
  ),

  scene(
    'machines',
    'watermill-loop',
    'Water mill',
    8,
    'water mill, wheel, river, paddles, history, village',
    1.3,
    (s) => {
      s.bed(0.06, 900, 0.5, s.flutter(1, 0.15))
      s.bed(0.05, 3200, 0.6)
      s.bed(0.12, 85, 1, (t) => 0.7 + 0.3 * Math.cos(Math.PI * t))
      for (let k = 0; k < 20; k++) {
        const t = k * 0.4 + s.rand(0, 0.03)
        const g = s.rand(0.7, 1)
        s.puff(t, 0.55 * g, s.rand(480, 700), 0.7, 0.05, 0.012)
        s.thump(t, 0.3 * g, 150, 95, 0.035, 0.005)
        s.air(t + 0.05, 0.2 * g, 0.28, line([0, 2600], [0.28, 1500]), 0.7, push(0.28, 1))
        for (let j = 0; j < 7; j++)
          s.bubble(t + s.rand(0.04, 0.34), s.rand(0.12, 0.4), s.rand(380, 1300), 0.014)
      }
      for (const t of [1.3, 5.3])
        s.creak(
          t,
          0.13,
          1,
          line([0, 12], [0.5, 22], [1, 11]),
          0.35,
          body(190, BAR, WOOD),
          push(1, 1),
        )
      s.room(0.5, 0.15)
    },
    0.25,
  ),

  scene(
    'machines',
    'loom-loop',
    'Weaving loom',
    4.8,
    'loom, weaving, shuttle, textile, cloth, craft',
    2,
    (s) => {
      const p = () => s.rand(0.97, 1.03)
      for (let k = 0; k < 4; k++) {
        const t = k * 1.2
        s.blow(t, 0.4, body(150, LUMP, WOOD), 0.0012, p())
        for (let j = 0; j < 5; j++)
          s.blow(t + s.rand(0.05, 0.17), 0.1, body(1500, BAR, WOOD), 0.0002, s.rand(0.8, 1.3))
        // the shuttle is thrown, runs along its race and is caught
        s.blow(t + 0.3, 0.45, body(820, BAR, WOOD), 0.0003, p())
        const [from, to] = k % 2 ? [1300, 2100] : [2100, 1300]
        s.air(t + 0.3, 0.17, 0.26, line([0, from], [0.26, to]), 1.2, push(0.26))
        s.grains(
          t + 0.3,
          t + 0.55,
          () => 0.4,
          () => 90,
          [700, 2200],
          0.003,
        )
        s.blow(t + 0.56, 0.7, body(560, BAR, WOOD), 0.0003, p())
        for (const [late, g] of [
          [0.78, 1],
          [0.97, 0.7],
        ] as const) {
          s.thump(t + late, 0.7 * g, 140, 88, 0.045)
          s.blow(t + late, 0.8 * g, body(205, PLATE, WOOD), 0.0006, p())
          s.puff(t + late, 0.22 * g, 2400, 1, 0.012)
        }
      }
      s.bed(0.012, 500, 0.5)
      s.room(0.5, 0.2)
    },
    0.43,
  ),

  scene(
    'machines',
    'spinning-wheel-loop',
    'Spinning wheel',
    6,
    'spinning wheel, yarn, wool, thread, craft, fairy tale',
    1.3,
    (s) => {
      const turn = (t: number) => 0.5 + 0.5 * Math.cos(TAU * t)
      // the flyer whirs many times for one turn of the wheel
      s.bed(0.24, 620, 1.6, (t) => (0.55 + 0.45 * Math.sin(TAU * 14 * t)) * (0.7 + 0.3 * turn(t)))
      s.bed(0.07, 2300, 1, (t) => 0.6 + 0.4 * Math.sin(TAU * 14 * t + 1))
      s.tone(
        0,
        0.045,
        6,
        () => 112,
        (t) => 0.8 + 0.2 * turn(t),
        [1, 0.6, 0.4, 0.2],
      )
      for (let k = 0; k < 6; k++) {
        s.blow(k + 0.02, 0.4, body(240, LUMP, WOOD), 0.001, s.rand(0.97, 1.03))
        s.blow(k + 0.5, 0.22, body(330, LUMP, WOOD), 0.0008, s.rand(0.97, 1.03))
        s.blow(k + 0.33, 0.2, body(1150, BAR, WOOD), 0.0002, s.rand(0.97, 1.03))
        s.creak(
          k + 0.6,
          0.06,
          0.24,
          line([0, 150], [0.24, 210]),
          0.2,
          body(980, BAR, [40, 0.01]),
          push(0.24, 1),
        )
      }
      s.room(0.4, 0.15)
    },
    0.25,
  ),

  scene(
    'objects',
    'forge-bellows',
    'Forge bellows',
    3.4,
    'bellows, forge, fire, blacksmith, air, blow',
    1.4,
    (s) => {
      const flame = s.flutter(11, 0.35)
      for (const at of [0.02, 1.72]) {
        s.creak(
          at,
          0.13,
          0.5,
          line([0, 40], [0.5, 22]),
          0.5,
          body(430, LUMP, [90, 0.03]),
          push(0.5),
        )
        s.air(at, 0.55, 1.15, line([0, 420], [0.4, 640], [1.15, 380]), 1.1, push(1.15))
        s.air(at, 0.14, 1.15, 1900, 0.8, push(1.15))
        // the coals answer a moment later
        s.air(at + 0.12, 0.5, 1.45, 150, 0.8, (t) => push(1.45, 0.9)(t) * flame(at + t))
        s.grains(
          at + 0.2,
          at + 1.5,
          () => 0.55,
          () => 26,
          [1300, 5000],
          0.0025,
        )
        s.puff(at + 1.17, 0.7, 260, 0.9, 0.03, 0.003)
        s.blow(at + 1.17, 0.3, body(210, LUMP, WOOD), 0.0009)
      }
      s.air(1.24, 0.16, 0.42, 1000, 0.9, push(0.42, 1))
      s.room(0.5, 0.15)
    },
  ),

  scene(
    'objects',
    'blacksmith',
    'Blacksmith at work',
    3.3,
    'blacksmith, forge, hammer, hot iron, workshop, village',
    3,
    (s) => {
      // red-hot iron swallows the blow; between two blows the hammer taps the bare anvil
      const hot = body(340, LUMP, [75, 0.012])
      const anvil = body(1310, [1, 1.83, 2.71, 3.9, 5.3], [11, 0.0009])
      for (const [k, t] of [0.02, 0.82, 1.62, 2.42].entries()) {
        s.thump(t, 0.6, 210, 115, 0.03)
        s.blow(t, 1.3, hot, 0.0003, s.rand(0.97, 1.03))
        s.puff(t, 0.6, 1700, 0.8, 0.006)
        s.blow(t, 0.3, anvil, 0.0002)
        s.grains(
          t + 0.01,
          t + 0.12,
          () => 0.35,
          () => 120,
          [3000, 8000],
          0.002,
        )
        s.blow(t + 0.36, 0.8, anvil, 0.00008)
        if (k % 2) s.blow(t + 0.5, 0.4, anvil, 0.00008)
      }
      s.room(0.6, 0.18)
    },
  ),

  scene(
    'objects',
    'hot-iron-quench',
    'Hot iron in water',
    3,
    'quench, sizzle, steam, blacksmith, forge, water',
    1.4,
    (s) => {
      const fade = (t: number) => Math.exp(-t / 0.9)
      s.puff(0.02, 0.8, 650, 0.7, 0.05, 0.004)
      s.air(0.03, 0.75, 2.8, line([0, 3600], [0.3, 5600], [2.8, 4200]), 0.7, hit(0.07, 0.7))
      s.air(0.03, 0.4, 2, 1700, 0.8, hit(0.1, 0.4))
      s.scatter(
        0.08,
        2.8,
        (t) => 100 * fade(t),
        (t) => s.bubble(t, 0.28 * fade(t) * s.rand(0.3, 1), s.rand(220, 950), s.rand(0.01, 0.025)),
      )
      s.grains(
        0.3,
        2.9,
        (t) => 1.1 * fade(t) + 0.15,
        (t) => 130 * fade(t) + 10,
        [2500, 8000],
        0.0015,
      )
      s.room(0.5, 0.15)
    },
  ),

  scene(
    'objects',
    'stone-chisel',
    'Chisel on stone',
    2.65,
    'chisel, stone, sculptor, carving, mason, hammer',
    3,
    (s) => {
      for (const t of [0.02, 0.45, 0.87, 1.3, 1.95]) {
        const p = s.rand(0.985, 1.015)
        s.blow(t, 0.75, body(2150, BAR, [48, 0.0016]), 0.00008, p)
        s.blow(t, 1, body(760, LUMP, STONE), 0.0002, p)
        s.puff(t, 0.6, 3000, 0.8, 0.004)
        s.grains(
          t,
          t + 0.09,
          () => 0.6,
          () => 260,
          [2200, 7500],
          0.0015,
        )
        for (let k = 0; k < 4; k++)
          s.blow(
            t + s.rand(0.16, 0.42),
            s.rand(0.05, 0.18),
            body(s.rand(1500, 3400), LUMP, STONE),
            0.0001,
          )
      }
      s.room(0.7, 0.2)
    },
  ),

  scene(
    'objects',
    'wood-plane',
    'Wood plane',
    2.6,
    'plane, carpenter, shavings, wood, workshop, joiner',
    1.3,
    (s) => {
      for (const [at, long] of [
        [0.03, 0.85],
        [1.4, 1],
      ] as const) {
        const cut = (t: number) =>
          ramp(t, 0, 0.04) * (1 - ramp(t, long - 0.1, long)) * (0.8 + 0.2 * Math.sin(20 * t))
        s.blow(at, 0.3, body(290, LUMP, WOOD), 0.0008)
        // the iron lifts one long curl: a tearing hiss that climbs as the board gets shorter
        s.air(at, 0.5, long, line([0, 1500], [long, 2500]), 1.4, cut)
        s.air(at, 0.22, long, line([0, 480], [long, 620]), 2, cut)
        s.creak(at, 0.2, long, () => 330, 0.9, body(1300, BAR, [300, 0.05], 0.2), cut)
        s.grains(
          at,
          at + long,
          () => 0.45,
          () => 160,
          [2500, 7000],
          0.0018,
        )
        s.puff(at + long, 0.3, 3400, 1, 0.012, 0.003)
      }
      s.air(1.02, 0.1, 0.26, 700, 1, push(0.26, 1))
      s.room(0.4, 0.15)
    },
  ),

  scene(
    'objects',
    'axe-chops',
    'Axe on wood',
    2.75,
    'axe, chop, firewood, log, forest, split',
    3,
    (s) => {
      for (const [k, t] of [0.03, 0.83, 1.66].entries()) {
        s.thump(t, 1.3, 175, 92, 0.045)
        s.blow(t, 1.2, body(195, LUMP, [22, 0.018]), 0.0004, 1 - 0.04 * k)
        s.puff(t, 1, 1300, 0.7, 0.007)
        s.blow(t, 0.14, body(2500, BAR, [60, 0.002]), 0.0001)
        s.grains(
          t + 0.01,
          t + 0.1,
          () => 0.5,
          () => 110,
          [900, 4000],
          0.003,
        )
      }
      // the last one splits it and the halves fall
      s.puff(1.68, 0.9, 2100, 0.8, 0.012)
      s.grains(
        1.67,
        1.85,
        () => 1,
        () => 160,
        [700, 3000],
        0.005,
      )
      for (const [t, g, f] of [
        [1.98, 0.6, 330],
        [2.09, 0.45, 390],
        [2.2, 0.24, 335],
        [2.26, 0.15, 392],
      ] as const)
        s.blow(t, g, body(f, BAR, WOOD), 0.0005)
      s.echo(1500, [0.19, 0.1], [0.33, 0.06])
    },
  ),

  scene(
    'nature',
    'tree-fall',
    'Tree falls',
    3.5,
    'tree, timber, falling, forest, lumberjack, crash',
    2.2,
    (s) => {
      const trunk = body(150, LUMP, [22, 0.02])
      s.creak(
        0.02,
        0.4,
        1.9,
        line([0, 9], [1, 24], [1.9, 60]),
        0.6,
        trunk,
        line([0, 0.4], [1.2, 1], [1.7, 0.7], [1.9, 0]),
      )
      s.scatter(
        0.05,
        1.7,
        (t) => 3 + 14 * (t / 1.7) ** 2,
        (t) => {
          const g = s.rand(0.25, 0.8)
          s.puff(t, g, s.rand(1100, 2300), 0.8, 0.006)
          s.blow(t, g, body(s.rand(260, 520), LUMP, WOOD), 0.0003)
        },
      )
      s.air(
        1,
        0.55,
        1.55,
        line([0, 1500], [1.4, 2900]),
        0.6,
        (t) => ramp(t, 0, 1.3) ** 2 * (1 - ramp(t, 1.4, 1.55)),
      )
      s.thump(2.42, 2, 95, 46, 0.16, 0.004)
      s.blow(2.42, 1.4, trunk, 0.001, 0.7)
      s.puff(2.42, 1.2, 420, 0.5, 0.09, 0.004)
      s.air(2.42, 0.6, 1, line([0, 2600], [1, 3800]), 0.6, hit(0.02, 0.22))
      s.scatter(
        2.44,
        2.95,
        () => 22,
        (t) => s.puff(t, s.rand(0.1, 0.5) * Math.exp((2.44 - t) * 4), s.rand(900, 2600), 1, 0.006),
      )
      s.thump(2.68, 0.7, 80, 50, 0.08)
      s.grains(
        2.5,
        3.4,
        (t) => Math.exp((2.5 - t) * 3),
        () => 90,
        [2500, 7000],
        0.0018,
      )
      s.echo(900, [0.21, 0.2], [0.38, 0.12])
    },
  ),

  scene(
    'objects',
    'shovel-dig',
    'Shovel in earth',
    2.45,
    'shovel, spade, digging, garden, soil, treasure',
    1.8,
    (s) => {
      for (const at of [0.03, 1.95]) {
        s.air(at, 0.75, 0.2, line([0, 2500], [0.2, 1300]), 0.8, push(0.2, 0.7))
        s.grains(
          at,
          at + 0.2,
          () => 1.2,
          () => 420,
          [1000, 5500],
          0.0022,
        )
        s.blow(at + 0.01, 0.13, body(690, PLATE, [34, 0.003]), 0.0002)
        s.thump(at + 0.16, 0.6, 130, 80, 0.03)
      }
      s.air(0.62, 0.22, 0.22, 1500, 0.7, push(0.22, 1))
      s.grains(
        0.62,
        0.85,
        () => 0.6,
        () => 130,
        [900, 4000],
        0.002,
      )
      s.air(1, 0.14, 0.24, line([0, 500], [0.24, 900]), 1, push(0.24, 1.5))
      // the clods land in a heap
      s.thump(1.27, 1, 135, 78, 0.05)
      s.puff(1.27, 0.8, 520, 0.6, 0.04, 0.003)
      s.scatter(
        1.28,
        1.75,
        (t) => 70 * Math.exp((1.28 - t) * 5),
        (t) => s.puff(t, s.rand(0.1, 0.4), s.rand(350, 1300), 0.9, 0.009, 0.001),
      )
      s.grains(
        1.27,
        1.85,
        (t) => Math.exp((1.27 - t) * 4),
        () => 170,
        [1200, 5000],
        0.002,
      )
      s.room(0.25, 0.08)
    },
  ),

  scene(
    'objects',
    'pickaxe',
    'Pickaxe on rock',
    2.9,
    'pickaxe, mine, rock, mining, cave, ore',
    3,
    (s) => {
      for (const t of [0.03, 0.93, 1.83]) {
        const p = s.rand(0.98, 1.02)
        s.thump(t, 1, 190, 105, 0.03)
        s.blow(t, 0.55, body(1480, BAR, [15, 0.0012]), 0.00008, p)
        s.blow(t, 1.2, body(430, LUMP, STONE), 0.0002, p)
        s.puff(t, 0.9, 2400, 0.7, 0.006)
        s.scatter(
          t + 0.06,
          t + 0.65,
          (u) => 34 * Math.exp((t - u) * 3.5),
          (u) => s.blow(u, s.rand(0.08, 0.35), body(s.rand(700, 2400), LUMP, STONE), 0.0002),
        )
        s.grains(
          t,
          t + 0.35,
          (u) => Math.exp((t - u) * 7),
          () => 160,
          [1800, 6000],
          0.002,
        )
      }
      s.room(1.5, 0.3)
    },
  ),

  scene(
    'objects',
    'flint-spark',
    'Fire from flint',
    3.3,
    'flint, spark, campfire, survival, stone age, ignite',
    1.6,
    (s) => {
      for (const t of [0.03, 0.45, 0.8, 1.2]) {
        s.blow(t, 0.8, body(2300, LUMP, [90, 0.009]), 0.0001, s.rand(0.96, 1.04))
        s.air(t + 0.004, 0.75, 0.075, line([0, 3300], [0.075, 6400]), 1.3, push(0.075, 0.8))
        s.creak(t + 0.004, 0.3, 0.07, () => 520, 0.7, body(3100, BAR, [240, 0.004]), push(0.07))
      }
      // the tinder takes: breath, flame, then twigs
      const flame = s.flutter(9, 0.4)
      const grow = (t: number) => ramp(t, 0, 0.9) * (1 - ramp(t, 1.7, 2))
      s.air(1.32, 0.34, 1.98, line([0, 700], [0.9, 260]), 0.7, (t) => grow(t) * flame(t))
      s.air(1.32, 0.09, 1.98, 1500, 0.7, (t) => grow(t) * flame(t + 1))
      s.scatter(
        1.5,
        3.2,
        (t) => 5 + 26 * ramp(t, 1.5, 2.6),
        (t) => s.puff(t, s.rand(0, 1) ** 2 * 2.4, s.rand(1100, 3800), 1.4, s.rand(0.002, 0.005)),
      )
    },
  ),

  scene(
    'objects',
    'torch-lit',
    'Torch lit',
    2.4,
    'torch, fire, flame, dungeon, castle, ignite',
    1.5,
    (s) => {
      const flame = s.flutter(10, 0.45)
      s.thump(0.05, 0.7, 105, 62, 0.12, 0.04)
      s.air(0.02, 1.3, 0.8, line([0, 240], [0.1, 760], [0.8, 260]), 0.7, hit(0.07, 0.17))
      s.air(0.05, 0.4, 0.7, 2400, 0.7, hit(0.06, 0.1))
      const burn = (t: number) => ramp(t, 0, 0.2) * (1 - ramp(t, 1.7, 2.3)) * flame(t)
      s.air(0.08, 0.36, 2.3, 230, 0.7, burn)
      s.air(0.08, 0.14, 2.3, 1200, 0.6, burn)
      s.scatter(
        0.15,
        2.2,
        () => 16,
        (t) => s.puff(t, s.rand(0, 1) ** 2 * 1.8, s.rand(1200, 4200), 1.4, s.rand(0.002, 0.004)),
      )
      s.room(1.4, 0.22)
    },
  ),

  scene(
    'objects',
    'telescope-open',
    'Telescope pulled out',
    1.5,
    'telescope, spyglass, pirate, sailor, brass, explorer',
    1.8,
    (s) => {
      for (const [k, at] of [0.03, 0.47, 0.88].entries()) {
        const long = 0.24 - 0.03 * k
        const f = 1500 * 1.18 ** k
        s.air(at, 0.17, long, line([0, f], [long, f * 1.5]), 3, push(long, 0.7))
        s.creak(at, 0.12, long, () => 240, 0.8, body(f * 1.4, BAR, [150, 0.004]), push(long))
        s.blow(
          at + long,
          0.8,
          body(880 * 1.16 ** k, [1, 1.71, 2.83, 4.2, 6.1], [38, 0.0025]),
          0.0002,
        )
        s.puff(at + long, 0.4, 2600, 1, 0.004)
      }
      s.room(0.3, 0.12)
    },
  ),

  scene(
    'objects',
    'grindstone',
    'Blade on a grindstone',
    2.9,
    'grindstone, sharpen, knife, blade, sparks, grinder',
    1.2,
    (s) => {
      const turn = (t: number) => 0.75 + 0.25 * Math.sin(TAU * 3.1 * t)
      s.air(0, 0.2, 2.9, 170, 1, (t) => ramp(t, 0, 0.1) * (1 - ramp(t, 2.3, 2.85)) * turn(t))
      for (const [at, long] of [
        [0.15, 1],
        [1.4, 1.15],
      ] as const) {
        const press = (t: number) =>
          ramp(t, 0, 0.07) * (1 - ramp(t, long - 0.15, long)) * turn(at + t)
        // the free part of the blade gets shorter and rings higher
        const rise = line([0, 1], [long, 1.22])
        for (const [f, q, g] of [
          [2350, 14, 0.3],
          [3900, 16, 0.42],
          [6100, 14, 0.34],
        ] as const)
          s.air(at, g, long, (t) => f * rise(t), q, press)
        s.air(at, 0.26, long, 4600, 0.7, press)
        s.blow(at + long, 0.12, body(2870, BAR, STEEL), 0.0001)
      }
      s.room(0.4, 0.15)
    },
  ),
]
