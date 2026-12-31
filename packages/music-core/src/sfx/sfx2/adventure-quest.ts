// SPDX-License-Identifier: Apache-2.0
/** Ships, castles and ruins: heavy bodies, chains and ropes, in their yards, halls and caves. */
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
  type Stage,
} from './adventure-kit'
import { glide, hold, ramp } from './people-sport-kit'

const TAU = 2 * Math.PI

/** one link of a chain falls on the next */
const link = (s: Stage, at: number, gain: number, f: number) =>
  s.blow(at, gain, body(f, [1, 1.52, 2.31, 3.4, 4.9], [36, 0.002]), 0.0001, s.rand(0.82, 1.22))

/** a hoof on cobbles: the hollow of the hoof over a dull blow */
const hoof = (s: Stage, at: number, gain: number) => {
  s.blow(at, gain, body(s.rand(820, 1080), [1, 1.62, 2.4, 3.9], [70, 0.012]), 0.0002)
  s.thump(at, 0.5 * gain, 210, 130, 0.018)
  s.puff(at, 0.35 * gain, 2600, 0.8, 0.004)
}

/** gunpowder: the blast, its body and the rumble that rolls away */
const blast = (s: Stage, at: number, gain: number) => {
  s.puff(at, 1.6 * gain, 1900, 0.5, 0.012)
  s.air(at, 1.8 * gain, 1.4, line([0, 900], [0.12, 330], [1.4, 130]), 0.6, hit(0.002, 0.16))
  s.thump(at, 1.8 * gain, 120, 44, 0.2, 0.002)
  s.air(at + 0.1, 0.4 * gain, 2.9, line([0, 240], [2.9, 140]), 0.7, hit(0.15, 0.55))
}

export const quest: Sfx1Module[] = [
  scene(
    'vehicles',
    'anchor-chain',
    'Anchor chain',
    3.5,
    'anchor, chain, ship, harbour, sea, pirate',
    2.2,
    (s) => {
      s.blow(0.02, 0.9, body(520, PLATE, IRON), 0.0002)
      const speed = line([0.12, 7], [1, 26], [2.5, 30], [2.95, 9])
      for (let t = 0.12; t < 2.95; t += s.rand(0.75, 1.25) / speed(t)) {
        const g = s.rand(0.45, 1)
        link(s, t, 0.8 * g, 780)
        s.blow(t, 0.55 * g, body(240, PLATE, [30, 0.006]), 0.0004, s.rand(0.95, 1.05))
      }
      s.air(0.12, 0.4, 2.9, 190, 0.9, (t) => push(2.9)(t))
      s.air(0.75, 0.5, 0.9, line([0, 700], [0.9, 1700]), 0.6, hit(0.03, 0.2))
      s.thump(3, 1, 130, 74, 0.05)
      s.blow(3, 1, body(430, PLATE, IRON), 0.0003)
      s.room(0.8, 0.2)
    },
  ),

  scene(
    'vehicles',
    'sail-fill',
    'Sail fills with wind',
    2.8,
    'sail, wind, ship, canvas, sea, flapping',
    1.6,
    (s) => {
      let t = 0.03
      while (t < 1.25) {
        const g = s.rand(0.5, 1)
        s.puff(t, 1.5 * g, s.rand(300, 480), 0.8, 0.03, 0.006)
        s.puff(t + 0.004, 0.85 * g, s.rand(1300, 2100), 0.8, 0.012, 0.002)
        t += s.rand(0.08, 0.16)
      }
      // the cloth goes taut, then its ropes take the load
      s.thump(1.36, 1.5, 115, 66, 0.09, 0.006)
      s.puff(1.36, 1.5, 270, 0.7, 0.1, 0.005)
      s.puff(1.36, 0.7, 1500, 0.7, 0.02, 0.002)
      s.creak(
        1.5,
        0.2,
        0.9,
        line([0, 55], [0.9, 24]),
        0.4,
        body(420, BAR, [50, 0.02]),
        push(0.9, 1),
      )
      s.air(
        0,
        0.22,
        2.8,
        line([0, 420], [1.4, 800], [2.8, 520]),
        0.8,
        (u) => hold(2.8, 0.2, 0.7)(u) * (u > 1.36 ? 1 : 0.7),
      )
    },
  ),

  scene(
    'vehicles',
    'ship-timbers-loop',
    "Old ship's timbers",
    8,
    'ship, wood, creaking, sea, pirate, hold',
    1.3,
    (s) => {
      const swell = (t: number) => 0.5 - 0.5 * Math.cos((TAU * t) / 4)
      s.bed(
        0.16,
        (t) => 260 + 240 * swell(t),
        0.7,
        (t) => 0.35 + 0.65 * swell(t),
      )
      s.bed(0.05, 90, 0.9)
      // the hull works most while it heels over
      for (const [t, long, f, g] of [
        [0.4, 1.3, 165, 0.42],
        [1.5, 0.7, 330, 0.2],
        [2.3, 1.1, 235, 0.34],
        [3.7, 0.5, 410, 0.16],
        [4.3, 1.5, 148, 0.42],
        [5.7, 0.8, 290, 0.26],
        [6.6, 1.1, 205, 0.32],
      ] as const)
        s.creak(
          t,
          g,
          long,
          line([0, s.rand(9, 14)], [long * 0.6, s.rand(26, 44)], [long, 16]),
          0.45,
          body(f, PLATE, WOOD),
          push(long, 0.9),
        )
      for (const t of [1.1, 3.3, 6.2])
        s.blow(t, 0.35, body(130, LUMP, WOOD), 0.0014, s.rand(0.9, 1.1))
      s.room(0.7, 0.25, 0.7)
    },
    2.75,
  ),

  scene(
    'objects',
    'cannon',
    'Cannon',
    3.05,
    'cannon, gun, battle, history, pirate, shot',
    3,
    (s) => {
      blast(s, 0.02, 1)
      s.echo(1100, [0.23, 0.22], [0.41, 0.17], [0.68, 0.12], [1.02, 0.07])
      // the carriage runs back on its wheels
      s.air(0.16, 0.12, 0.45, 210, 0.9, push(0.45))
      s.blow(0.62, 0.3, body(180, LUMP, WOOD), 0.0006)
      s.room(2.4, 0.45, 0.7)
    },
  ),

  scene(
    'objects',
    'cannon-far',
    'Cannon far away',
    3.2,
    'cannon, distant, battle, war, history, boom',
    1.6,
    (s) => {
      s.thump(0.03, 1.2, 96, 58, 0.14, 0.02)
      s.air(0.02, 0.8, 1.2, line([0, 330], [1.2, 170]), 0.8, hit(0.025, 0.13))
      // the sound rolls along the hills
      for (let k = 0; k < 13; k++) {
        const t = 0.2 + 0.19 * k + s.rand(0, 0.12)
        s.air(
          t,
          0.5 * Math.exp(-t / 0.95) * s.rand(0.5, 1),
          0.7,
          s.rand(170, 330),
          0.9,
          hit(0.05, 0.11),
        )
      }
      s.room(2.6, 0.2, 0.8)
    },
  ),

  scene(
    'nature',
    'cannonball-splash',
    'Cannonball in the sea',
    2.6,
    'cannonball, splash, sea battle, pirate, water, near miss',
    1.8,
    (s) => {
      const near = (t: number) => 0.05 + 0.95 * (t / 0.72) ** 2.2
      s.air(0, 0.5, 0.72, line([0, 1500], [0.72, 760]), 9, near)
      s.air(0, 0.2, 0.72, line([0, 3000], [0.72, 1500]), 2, near)
      s.thump(0.73, 1.6, 130, 58, 0.09)
      s.puff(0.73, 1.6, 480, 0.6, 0.07)
      // the column goes up and rains back
      s.air(
        0.75,
        0.75,
        1.3,
        line([0, 1100], [0.35, 2600], [1.3, 2000]),
        0.6,
        (t) => ramp(t, 0, 0.12) * Math.exp(-t / 0.3),
      )
      s.air(1.15, 0.42, 1.4, 3200, 0.6, push(1.3, 1))
      s.scatter(
        1.05,
        2.5,
        (t) => 90 * push(1.5, 1)(t - 1.02),
        (t) => s.puff(t, s.rand(0.05, 0.4), s.rand(900, 2600), 1.1, s.rand(0.005, 0.012), 0.001),
      )
      s.echo(900, [0.3, 0.1])
    },
  ),

  scene(
    'objects',
    'catapult',
    'Catapult',
    2.35,
    'catapult, siege, castle, medieval, launch, war machine',
    2.6,
    (s) => {
      for (const t of [0.03, 0.24, 0.45]) {
        s.blow(t, 0.5, body(690, PLATE, IRON), 0.0002, s.rand(0.97, 1.03))
        s.blow(t, 0.4, body(250, LUMP, WOOD), 0.0006)
        s.creak(t + 0.03, 0.16, 0.16, () => 48, 0.4, body(300, BAR, WOOD), push(0.16))
      }
      s.blow(0.92, 0.7, body(880, PLATE, IRON), 0.0002)
      s.air(0.94, 0.75, 0.26, line([0, 260], [0.26, 950]), 1.1, (t) => (t / 0.26) ** 1.5)
      // the arm hits the cross-beam and the whole frame shakes
      s.thump(1.2, 1.8, 120, 58, 0.09)
      s.blow(1.2, 1.5, body(118, PLATE, WOOD), 0.0006)
      s.puff(1.2, 0.9, 900, 0.6, 0.012)
      for (let k = 1; k < 8; k++)
        s.blow(1.2 + 0.105 * k, 0.65 * 0.68 ** k, body(k % 2 ? 210 : 165, LUMP, WOOD), 0.0008)
      s.creak(1.24, 0.22, 0.8, () => 31, 0.15, body(260, BAR, [40, 0.02]), hit(0.01, 0.2))
      s.air(1.18, 0.35, 0.9, glide(1300, 380, 0.9), 2.2, hit(0.05, 0.22))
      s.echo(900, [0.26, 0.12])
    },
  ),

  scene(
    'objects',
    'shield-block',
    'Shield block',
    0.95,
    'shield, block, sword, knight, battle, medieval',
    2.8,
    (s) => {
      s.air(0, 0.3, 0.09, line([0, 900], [0.09, 2200]), 1.2, (t) => (t / 0.09) ** 2)
      s.thump(0.09, 1.4, 175, 92, 0.05)
      s.blow(0.09, 1.2, body(225, PLATE, [20, 0.012]), 0.0003)
      s.blow(0.09, 0.42, body(660, PLATE, [13, 0.0014]), 0.0002)
      s.blow(0.09, 0.3, body(1730, BAR, [9, 0.001]), 0.00008)
      s.puff(0.09, 0.8, 2600, 0.7, 0.006)
      s.air(0.13, 0.16, 0.24, line([0, 3000], [0.24, 4600]), 4, push(0.24, 1))
      s.room(0.9, 0.3)
    },
  ),

  scene(
    'people',
    'armour-steps',
    'Steps in armour',
    3.3,
    'armour, knight, footsteps, castle, march, metal',
    2.2,
    (s) => {
      for (let k = 0; k < 5; k++) {
        const t = 0.03 + 0.62 * k
        s.thump(t, 1, 150, 84, 0.035)
        s.puff(t, 0.6, 850, 0.7, 0.012)
        s.blow(t, 0.55, body(k % 2 ? 1020 : 940, PLATE, [42, 0.004]), 0.0002)
        // knee, hip and shoulder plates follow the step
        for (let j = 0; j < 5; j++)
          s.blow(
            t + 0.03 + 0.035 * j + s.rand(0, 0.03),
            s.rand(0.12, 0.34),
            body(s.rand(1250, 2900), PLATE, [40, 0.003]),
            0.0001,
          )
        for (let j = 0; j < 2; j++)
          s.blow(
            t + 0.33 + s.rand(0, 0.1),
            s.rand(0.06, 0.13),
            body(s.rand(1500, 2600), PLATE, [50, 0.003]),
            0.0001,
          )
        s.grains(
          t + 0.02,
          t + 0.3,
          (u) => 0.5 * Math.exp((t - u) * 8),
          () => 180,
          [4200, 9000],
          0.004,
        )
      }
      s.room(1.3, 0.25)
    },
  ),

  scene(
    'objects',
    'portcullis',
    'Portcullis falls',
    3.4,
    'portcullis, castle, gate, iron, chain, medieval',
    2.8,
    (s) => {
      s.blow(0.02, 0.8, body(610, PLATE, IRON), 0.0002)
      const speed = line([0.1, 14], [1.1, 48])
      for (let t = 0.1; t < 1.12; t += s.rand(0.7, 1.3) / speed(t)) link(s, t, 0.35 + 0.35 * t, 900)
      s.creak(0.1, 0.45, 1.03, speed, 0.7, body(300, PLATE, IRON), line([0, 0.3], [1.03, 1]))
      // the points strike the stone sill, the grid rings and settles
      for (const [t, g] of [
        [1.15, 1],
        [1.36, 0.38],
        [1.47, 0.16],
      ] as const) {
        s.thump(t, 1.7 * g, 105, 50, 0.1)
        s.blow(t, 1.1 * g, body(132, PLATE, [6, 0.0022]), 0.0003)
        s.blow(t, 0.7 * g, body(505, PLATE, [8, 0.0016]), 0.0001)
        s.puff(t, 1 * g, 1500, 0.6, 0.012)
      }
      for (let k = 0; k < 8; k++) link(s, 1.55 + 0.08 * k + s.rand(0, 0.05), 0.26 * 0.8 ** k, 900)
      s.room(2.6, 0.5)
    },
  ),

  scene(
    'objects',
    'drawbridge',
    'Drawbridge comes down',
    3.5,
    'drawbridge, castle, chain, winch, wood, medieval',
    2.6,
    (s) => {
      for (let t = 0.03; t < 2.2; t += 0.15) {
        s.blow(t, 0.5, body(560, PLATE, IRON), 0.0002, s.rand(0.97, 1.03))
        s.blow(t, 0.35, body(260, LUMP, WOOD), 0.0006, s.rand(0.97, 1.03))
        link(s, t + s.rand(0.04, 0.11), s.rand(0.15, 0.4), 1050)
      }
      s.creak(
        0.05,
        0.42,
        2.25,
        line([0, 11], [1.2, 21], [2.25, 15]),
        0.4,
        body(142, PLATE, WOOD),
        push(2.25),
      )
      s.thump(2.42, 2, 98, 46, 0.13)
      s.blow(2.42, 1.7, body(92, PLATE, [16, 0.014]), 0.0007)
      s.puff(2.42, 1, 620, 0.5, 0.04)
      for (let k = 0; k < 6; k++) link(s, 2.46 + 0.06 * k + s.rand(0, 0.04), 0.4 * 0.72 ** k, 950)
      s.blow(2.62, 0.4, body(105, PLATE, WOOD), 0.0009)
      s.echo(1100, [0.19, 0.2], [0.34, 0.12])
      s.room(1.2, 0.15)
    },
  ),

  scene(
    'objects',
    'castle-gate',
    'Castle gate closes',
    3.5,
    'castle, gate, big door, bolt, medieval, hall',
    2.6,
    (s) => {
      const hinge = line([0, 34], [0.7, 62], [1.45, 38])
      s.creak(0.02, 0.36, 1.45, hinge, 0.25, body(255, PLATE, [18, 0.006]), push(1.45))
      s.creak(0.02, 0.13, 1.45, hinge, 0.25, body(1240, BAR, [40, 0.004]), push(1.45, 1))
      s.air(0.8, 0.2, 0.75, line([0, 160], [0.75, 330]), 0.9, (t) => (t / 0.75) ** 2)
      s.thump(1.55, 2, 100, 45, 0.15)
      s.blow(1.55, 1.6, body(84, PLATE, [13, 0.013]), 0.0007)
      s.puff(1.55, 0.9, 520, 0.5, 0.03)
      for (let k = 0; k < 4; k++)
        s.blow(1.57 + 0.05 * k, 0.28 * 0.7 ** k, body(730, PLATE, IRON), 0.0002)
      // the bar drops into its iron hooks
      s.blow(2.35, 0.9, body(172, BAR, [18, 0.012]), 0.0005)
      s.blow(2.35, 0.5, body(470, PLATE, IRON), 0.0002)
      s.thump(2.35, 0.8, 140, 80, 0.05)
      s.blow(2.49, 0.35, body(180, BAR, [18, 0.012]), 0.0005)
      s.room(2.5, 0.35)
    },
  ),

  scene(
    'vehicles',
    'carriage-loop',
    'Horse and carriage',
    6,
    'horse, carriage, coach, cobbles, trot, history',
    2,
    (s) => {
      // a trot: the feet of a diagonal land almost together
      for (let k = 0; k < 16; k++) {
        const t = k * 0.375 + s.rand(0, 0.012)
        hoof(s, t, k % 2 ? 1.3 : 1.5)
        hoof(s, t + s.rand(0.018, 0.034), 0.9)
        s.grains(
          t,
          t + 0.2,
          () => 0.3,
          () => 60,
          [3800, 7500],
          0.012,
        )
      }
      const road = s.flutter(6, 0.3)
      s.bed(0.065, 150, 0.9, road)
      s.bed(0.025, 1900, 0.7, road)
      s.scatter(
        0,
        6,
        () => 13,
        (t) => s.blow(t, s.rand(0.04, 0.15), body(s.rand(220, 420), LUMP, WOOD), 0.0006),
      )
      for (const t of [1, 2.8, 4.6])
        s.creak(
          t,
          0.055,
          0.45,
          line([0, 60], [0.45, 95]),
          0.3,
          body(620, BAR, [40, 0.012]),
          push(0.45, 1),
        )
      s.room(0.7, 0.18)
    },
    0.16,
  ),

  scene(
    'objects',
    'well-bucket',
    'Bucket in a well',
    3.5,
    'well, bucket, rope, water, pulley, village',
    1.6,
    (s) => {
      // each turn of the crank squeaks once on the way round
      for (const [k, t] of [0.03, 0.45, 0.85, 1.23].entries())
        s.creak(
          t,
          0.3,
          0.3,
          line([0, 120 + 9 * k], [0.15, 190 + 9 * k], [0.3, 130]),
          0.12,
          body(1080, BAR, [26, 0.006]),
          push(0.3, 1),
        )
      s.creak(0.03, 0.13, 1.6, () => 27, 0.5, body(330, BAR, WOOD), push(1.6))
      s.thump(1.85, 0.9, 190, 118, 0.04)
      s.blow(1.85, 0.6, body(265, LUMP, WOOD), 0.0008)
      s.puff(1.85, 1.1, 620, 0.6, 0.06, 0.004)
      s.air(1.87, 0.45, 0.6, line([0, 900], [0.6, 1900]), 0.7, hit(0.03, 0.12))
      s.scatter(
        1.93,
        2.7,
        () => 22,
        (t) => s.bubble(t, 0.3 * Math.exp((1.93 - t) * 3), s.rand(260, 620), 0.022),
      )
      for (const [t, f] of [
        [2.75, 910],
        [2.98, 1180],
        [3.13, 840],
      ] as const)
        s.bubble(t, 0.16, f, 0.018)
      s.room(2.4, 0.5, 0.35)
    },
  ),

  scene(
    'objects',
    'stone-door',
    'Secret stone door',
    3.5,
    'stone door, secret, temple, tomb, cave, ruins',
    2.6,
    (s) => {
      s.blow(0.02, 0.8, body(620, LUMP, STONE), 0.0003)
      s.blow(0.12, 0.6, body(380, LUMP, STONE), 0.0004)
      const move = (t: number) => ramp(t, 0, 0.25) * (1 - ramp(t, 1.95, 2.1))
      const drag = s.flutter(5, 0.3)
      s.creak(
        0.35,
        0.75,
        2.1,
        line([0, 36], [0.6, 62], [2.1, 50]),
        0.9,
        body(96, LUMP, [70, 0.03]),
        (t) => move(t) * drag(t),
      )
      s.air(0.35, 0.34, 2.1, 520, 0.6, (t) => move(t) * drag(t))
      s.grains(
        0.35,
        2.4,
        () => 0.6,
        () => 120,
        [700, 3200],
        0.004,
      )
      s.thump(2.5, 1.9, 88, 42, 0.14)
      s.blow(2.5, 1.3, body(165, LUMP, [40, 0.012]), 0.0005)
      s.puff(2.5, 0.8, 700, 0.5, 0.03)
      s.scatter(
        2.6,
        3.3,
        () => 14,
        (t) =>
          s.blow(t, 0.25 * Math.exp((2.6 - t) * 3), body(s.rand(1100, 2600), LUMP, STONE), 0.0002),
      )
      s.room(2.6, 0.32)
    },
  ),

  scene(
    'objects',
    'dart-trap',
    'Dart trap',
    1.8,
    'trap, darts, temple, ruins, booby trap, danger',
    2.4,
    (s) => {
      s.blow(0.02, 1, body(340, LUMP, STONE), 0.0004)
      s.thump(0.02, 0.8, 150, 90, 0.03)
      s.blow(0.2, 0.6, body(1150, PLATE, IRON), 0.0002)
      for (const [k, t] of [0.38, 0.5, 0.6, 0.76, 0.86].entries()) {
        const p = s.rand(0.88, 1.12)
        s.air(t, 0.5, 0.085, line([0, 3600 * p], [0.085, 1900 * p]), 2.2, push(0.085, 0.8))
        const end = t + 0.09
        s.blow(end, 0.85, body(430 * p, BAR, WOOD), 0.0003)
        s.puff(end, 0.6, 1700, 0.9, 0.005)
        // the shaft goes on trembling
        s.tone(
          end,
          0.16,
          0.5,
          () => 245 * p,
          (u) => hit(0.004, 0.09)(u) * (1 + 0.8 * Math.sin(TAU * (31 + 2 * k) * u)),
          [1, 0.5, 0.25],
        )
      }
      s.room(1.6, 0.28)
    },
  ),

  scene(
    'nature',
    'rolling-boulder',
    'Rolling boulder',
    3.5,
    'boulder, rock, rolling, chase, temple, danger',
    2,
    (s) => {
      const near = (t: number) => 0.18 + 0.82 * ramp(t, 0, 2.5) - 0.85 * ramp(t, 2.75, 3.45)
      // its flat sides strike the ground faster and faster
      const turn = line([0, 5], [2.8, 11], [3.5, 11])
      let k = 0
      for (let t = 0.03; t < 3.4; t += s.rand(0.8, 1.2) / turn(t)) {
        const g = near(t) * (k++ % 3 ? s.rand(0.4, 0.7) : 1)
        s.thump(t, 1.2 * g, 112, 56, 0.05, 0.004)
        s.blow(t, 0.8 * g, body(s.rand(150, 210), LUMP, [40, 0.014]), 0.0006)
      }
      const rough = s.flutter(9, 0.3)
      s.air(
        0,
        0.42,
        3.5,
        (t) => 130 + 110 * near(t),
        0.8,
        (t) => near(t) * rough(t),
      )
      s.air(0, 0.13, 3.5, 1200, 0.6, (t) => near(t) ** 1.6 * rough(t))
      s.grains(
        0,
        3.4,
        (t) => 1.1 * near(t),
        () => 110,
        [900, 4200],
        0.003,
      )
      s.room(1.8, 0.2)
    },
  ),

  scene(
    'objects',
    'whip-crack',
    'Whip crack',
    1.1,
    'whip, crack, circus, cowboy, adventure, snap',
    3.4,
    (s) => {
      s.air(0, 0.13, 0.34, line([0, 420], [0.2, 900], [0.34, 3200]), 1.4, (t) => (t / 0.34) ** 1.6)
      // the tip breaks the speed of sound: a sharp double front, then the yard answers
      s.puff(0.345, 2.6, 2900, 0.5, 0.0035, 0.0002)
      s.puff(0.3475, 1.8, 1500, 0.5, 0.007, 0.0002)
      s.thump(0.345, 0.7, 420, 210, 0.008, 0.0004)
      s.echo(3200, [0.043, 0.3], [0.093, 0.26], [0.17, 0.18], [0.29, 0.1])
      s.room(0.9, 0.22)
    },
  ),

  scene(
    'objects',
    'grappling-hook',
    'Grappling hook',
    2.8,
    'grappling hook, rope, climb, throw, pirate, castle',
    2,
    (s) => {
      for (const [t, g] of [
        [0, 0.6],
        [0.32, 0.8],
        [0.61, 1],
      ] as const)
        s.air(t, 0.5 * g, 0.28, (u) => 380 + 620 * push(0.28, 2)(u), 1.6, push(0.28, 1.6))
      s.air(0.9, 0.42, 0.5, glide(1100, 520, 0.5), 1.8, hit(0.05, 0.16))
      const iron = body(870, [1, 1.47, 2.6, 3.9, 5.8], [12, 0.0014])
      s.blow(1.42, 1, iron, 0.0001)
      s.puff(1.42, 0.5, 2600, 0.8, 0.005)
      s.blow(1.55, 0.4, iron, 0.0001, 1.03)
      // it is pulled along the wall until it bites
      s.creak(1.62, 0.24, 0.26, () => 170, 0.8, body(1300, BAR, [60, 0.004]), push(0.26))
      s.blow(1.9, 0.75, iron, 0.0001, 0.97)
      s.blow(1.9, 0.6, body(520, LUMP, STONE), 0.0002)
      s.creak(
        1.98,
        0.34,
        0.72,
        line([0, 58], [0.72, 24]),
        0.4,
        body(390, BAR, [50, 0.02]),
        push(0.72, 0.8),
      )
      s.echo(1500, [0.16, 0.14])
    },
  ),

  scene(
    'music',
    'battle-horn',
    'Battle horn',
    3.5,
    'horn, battle, signal, viking, army, call',
    1.5,
    (s) => {
      // a cow horn: lips at about 150 Hz, brighter the harder it is blown
      const blow = (t: number) =>
        ramp(t, 0, 0.16) * (0.82 + 0.18 * ramp(t, 0.9, 1.9)) * (1 - ramp(t, 2.35, 2.62))
      const shake = s.flutter(6, 0.012)
      const f = (t: number) =>
        (146 + 3 * ramp(t, 0.9, 1.9) - 26 * Math.exp(-t / 0.05) - 12 * ramp(t, 2.35, 2.62)) *
        shake(t)
      const low = Array.from(
        { length: 9 },
        (_, k) => [1, 0.95, 0.85, 0.7, 0.45, 0.3, 0.18, 0.1, 0.06][k]!,
      )
      const high = Array.from({ length: 26 }, (_, k) => (k < 4 ? 0 : 0.8 * 0.86 ** (k - 4)))
      s.tone(0.02, 0.5, 2.65, f, blow, low)
      s.tone(0.02, 0.3, 2.65, f, (t) => blow(t) ** 3, high)
      s.air(0.02, 0.09, 2.65, 900, 0.8, blow)
      s.echo(1300, [0.31, 0.2], [0.57, 0.13])
      s.room(2, 0.18, 0.6)
    },
  ),
]
