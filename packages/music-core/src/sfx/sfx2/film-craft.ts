// SPDX-License-Identifier: Apache-2.0
/**
 * Hand tools and crafts as films show them: close, dry, one gesture each. Friction is a train
 * of small releases through what rubs and what is rubbed; its rate follows the hand's speed.
 */
import { lowpass } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { BAR, body, glide, hold, line, push, ramp, type Mode } from './kit'
import { LUMP, PLATE, scene, type Stage } from './adventure-kit'

/** a broad resonance, for soft or held things: Hz, amplitude, Q */
const broad = (f: number, amp: number, q = 1.2): Mode => [f, amp, q / (Math.PI * f)]

/** wet, woolly or far away: all that was drawn so far loses its top */
const dull = (s: Stage, hz: number) => {
  s.out = lowpass(s.out, s.sr, hz)
}

/** a brick set down: pushed through the mortar, then tapped with the trowel's handle */
const brick = (id: string, label: string, size: number, slide: number, taps: number[]) =>
  scene('objects', id, label, 0.4, 'brick, mortar, wall, mason, build, trowel', 5, (s) => {
    const rub = push(slide, 0.6)
    const grit = [broad(1300 * size, 1), broad(2900 * size, 0.8), broad(5200, 0.4)]
    s.creak(0, 0.3, slide, () => 420, 0.9, grit, rub)
    s.air(0, 0.16, slide, 1900, 0.6, rub)
    taps.forEach((at, k) => {
      const force = k ? 0.6 : 1
      // the mortar takes the ring from the clay
      s.blow(at, 1.8 * force, body(610 * size, LUMP, [50, 0.01]), 0.0004)
      s.blow(at, 0.5 * force, body(1150, BAR, [60, 0.016]), 0.0003)
      s.thump(at, 0.7 * force, 210 * size, 120 * size, 0.018)
      s.puff(at, 0.4 * force, 1500, 0.6, 0.004)
    })
  })

/** a dry axle: a glide with a few harmonics */
const squeak = (s: Stage, at: number, gain: number, long: number, from: number, to: number) =>
  s.tone(at, gain, long, glide(from, to, long), push(long, 1), [1, 0.5, 0.3, 0.15])

export const filmCraft: Sfx1Module[] = [
  scene(
    'objects',
    'flat-brush-stroke',
    'Flat brush stroke',
    0.35,
    'brush, ink, paint, stroke, art, print',
    1.2,
    (s) => {
      const go = push(0.34, 0.65)
      // soft hairs over small scales
      const scales = (t: number) => go(t) * (0.8 + 0.2 * Math.sin(2 * Math.PI * 34 * t))
      s.air(0, 0.7, 0.34, line([0, 1000], [0.17, 1700], [0.34, 1200]), 0.7, scales)
      s.air(0, 0.16, 0.34, 4200, 0.7, go)
      s.grains(
        0.01,
        0.31,
        () => 0.5,
        () => 150,
        [600, 1900],
        0.003,
      )
      dull(s, 2200)
    },
  ),

  scene(
    'objects',
    'wide-brush-stroke',
    'Wide brush stroke',
    0.4,
    'brush, paint, wall, decorate, bristles, swish',
    1.3,
    (s) => {
      const go = push(0.38, 0.6)
      const bristles = [broad(1500, 0.7), broad(3100, 1), broad(6000, 0.5)]
      s.puff(0.006, 0.3, 480, 0.7, 0.012, 0.003)
      // stiff bristles drag over the plaster, each on its own
      s.creak(0, 0.32, 0.38, (t) => 350 + 500 * go(t), 0.9, bristles, go)
      s.air(0, 0.75, 0.38, line([0, 1700], [0.19, 3300], [0.38, 2100]), 0.6, go)
      s.grains(
        0.02,
        0.35,
        () => 0.35,
        () => 110,
        [450, 1300],
        0.004,
      )
      dull(s, 3200)
    },
  ),

  scene(
    'objects',
    'paper-fold-crease',
    'Paper folded',
    0.35,
    'paper, fold, origami, crease, craft',
    1.6,
    (s) => {
      // the sheet bends: a few stiff crackles
      s.grains(
        0.006,
        0.09,
        () => 1.8,
        () => 330,
        [1500, 6500],
        0.0012,
      )
      s.air(0, 0.4, 0.1, 3200, 0.6, push(0.1))
      // the thumb runs along the fold and presses it flat
      const run = push(0.22, 0.55)
      const fold = [broad(2300, 0.8), broad(4300, 1), broad(7200, 0.5)]
      s.puff(0.1, 0.45, 420, 0.8, 0.012, 0.002)
      s.creak(0.105, 0.36, 0.22, (t) => 500 + 700 * run(t), 0.9, fold, run)
      s.air(0.105, 0.35, 0.22, glide(2400, 4300, 0.22), 0.8, run)
      s.air(0.105, 0.2, 0.22, 520, 0.8, run)
    },
  ),

  scene(
    'objects',
    'wood-slides',
    'Wood sliding on wood',
    0.75,
    'wood, plank, slide, board, workbench',
    1.6,
    (s) => {
      const speed = (t: number) => ramp(t, 0, 0.025) * Math.max(0, 1 - t / 0.72) ** 0.8
      const plank = [...body(290, BAR, [60, 0.02]), ...body(175, PLATE, [70, 0.02], 0.3)]
      const grain = [broad(1400, 1), broad(2700, 0.6)]
      s.creak(0, 0.5, 0.73, (t) => 70 + 330 * speed(t), 0.85, plank, speed)
      s.creak(0, 0.28, 0.73, (t) => 150 + 800 * speed(t), 0.9, grain, speed)
      s.air(0, 0.3, 0.73, (t) => 600 + 1100 * speed(t), 0.6, speed)
    },
  ),

  scene(
    'objects',
    'flip-book-loop',
    'Flip book',
    4,
    'paper, pages, flip, thumb, animation, pad',
    3,
    (s) => {
      const bend = (t: number) => (t / 0.18) ** 0.8 * ramp(0.18 - t, 0, 0.006)
      for (let k = 0; k < 16; k++) {
        const at = 0.02 + k * 0.25
        const force = s.rand(0.8, 1)
        // the edge springs off the thumb, the sheet lands, the next one is bent
        s.puff(at, 0.9 * force, s.rand(2600, 3300), 0.8, 0.005, 0.0008)
        const edge = [broad(1150, 1, 3), broad(2050, 0.7, 3)]
        s.blow(at, 0.4 * force, edge, 0.0003, s.rand(0.95, 1.05))
        s.puff(at + s.rand(0.032, 0.04), 0.4 * force, 850, 0.7, 0.014, 0.004)
        s.air(at + 0.07, 0.15 * force, 0.18, glide(1500, 2600, 0.18), 0.7, bend)
      }
      s.bed(0.006, 1800, 0.5)
    },
  ),

  scene(
    'objects',
    'bicycle-pump-stroke',
    'Bicycle pump stroke',
    0.5,
    'bicycle, pump, tyre, air, inflate, hiss',
    2.2,
    (s) => {
      // the pressure in the barrel climbs until the tyre's valve lets the air through
      const press = (t: number) =>
        ramp(t, 0, 0.02) * (0.35 + 0.65 * Math.min(1, t / 0.22)) * (1 - ramp(t, 0.25, 0.275))
      s.air(0, 0.8, 0.29, glide(1300, 4300, 0.26), 1.3, press)
      s.air(0, 0.35, 0.29, glide(420, 900, 0.26), 1.6, press)
      s.air(0, 0.2, 0.29, 7000, 0.7, press)
      s.creak(0, 0.08, 0.28, () => 130, 0.7, [broad(330, 1, 2), broad(760, 0.6, 2)], press)
      s.blow(0.282, 2.2, body(1700, PLATE, [110, 0.004]), 0.0001)
      s.blow(0.282, 1, body(520, LUMP, [90, 0.01]), 0.0004)
      s.puff(0.282, 0.7, 3500, 0.7, 0.003)
      // what is left in the hose
      s.air(0.28, 0.16, 0.2, glide(3000, 1500, 0.2), 1, (t) => Math.exp(-t / 0.05))
    },
  ),

  scene(
    'objects',
    'paint-roller-wall',
    'Paint roller',
    2.2,
    'paint, roller, wall, decorate, renovate, sticky',
    1.3,
    (s) => {
      const go = hold(2.18, 0.05, 0.3)
      const roll = (t: number) => go(t) * (0.65 + 0.35 * Math.sin(2 * Math.PI * 4.6 * t))
      // the film of paint splits into threads: those that snap one by one make it sticky
      const threads = [broad(900, 0.6), broad(1900, 1), broad(3600, 0.7)]
      s.creak(0, 0.22, 2.18, () => 620, 0.95, threads, roll)
      s.grains(0.02, 2.05, roll, () => 130, [700, 2600], 0.003)
      s.air(0, 0.2, 2.18, line([0, 1500], [1, 2100], [2.18, 1700]), 0.6, roll)
      s.air(0, 0.14, 2.18, 260, 0.8, roll)
      dull(s, 3000)
      // the axle, once a turn
      for (let k = 0; k < 9; k++) squeak(s, 0.14 + k * 0.2174, s.rand(0.07, 0.12), 0.07, 1850, 2150)
    },
  ),

  scene(
    'objects',
    'wood-chisel-mallet',
    'Chisel and mallet',
    2.2,
    'chisel, mallet, wood, carving, carpenter, knock',
    2,
    (s) => {
      for (let k = 0; k < 7; k++) {
        const at = 0.008 + k * 0.325 + (k ? s.rand(-0.012, 0.012) : 0)
        const force = s.rand(0.8, 1)
        const pitch = s.rand(0.98, 1.02)
        // beech on the handle, the blade's short ring, the work on the bench
        s.blow(at, 1.3 * force, body(690, [1, 2.1, 3.7, 5.4], [32, 0.018]), 0.0003, pitch)
        s.blow(at, 0.4 * force, body(3150, [1, 1.62, 2.4], [55, 0.002]), 0.0001, pitch)
        s.blow(at, 0.7 * force, body(235, PLATE, [50, 0.02]), 0.0008)
        s.puff(at, 0.35 * force, 2100, 0.6, 0.004)
        // fibres part and the chip comes away
        const chip = (t: number) => 1.4 * Math.exp((at - t) / 0.035)
        s.grains(at + 0.008, at + 0.07, chip, () => 260, [1100, 4200], 0.0022)
      }
    },
  ),

  scene(
    'objects',
    'tiny-screw-turned',
    'Tiny screw turned',
    0.35,
    'screw, screwdriver, phone, repair, tiny, metal',
    2,
    (s) => {
      const screw = body(3900, [1, 1.53, 2.31, 3.1], [170, 0.004], 0.2)
      const thread = [broad(4600, 1, 3), broad(7600, 0.8, 3)]
      for (const [at, force, pitch] of [
        [0.008, 1, 1],
        [0.112, 0.75, 1.03],
        [0.205, 0.85, 1.06],
      ] as const) {
        s.blow(at, force, screw, 0.00005, pitch)
        s.puff(at, 0.35, 5200, 0.8, 0.0018, 0.0004)
        s.creak(at + 0.012, 0.045, 0.075, () => 900, 0.7, thread, push(0.075))
      }
    },
  ),

  scene(
    'objects',
    'screw-undone',
    'Screw turned out',
    1.2,
    'screw, screwdriver, squeak, metal, unscrew, repair',
    1.8,
    (s) => {
      const sheet = body(760, PLATE, [70, 0.004], 0.1)
      const thread = [
        broad(1150, 0.6, 3),
        broad(2300, 1, 3),
        broad(3500, 0.8, 3),
        broad(5700, 0.4, 2),
      ]
      ;[1050, 1130, 1090, 1190].forEach((base, k) => {
        const at = 0.004 + k * 0.28
        // the thread sticks and slips fast enough to squeak, then the blade settles in the slot
        const rate = line([0, base * 0.8], [0.05, base], [0.15, base * 1.14])
        s.creak(at, 0.42, 0.15, rate, 0.12, thread, push(0.15, 0.6))
        s.creak(at, 0.12, 0.15, () => 380, 0.9, sheet, push(0.15))
        s.blow(at + 0.168, 2, body(2150, [1, 1.7, 2.6, 3.9], [120, 0.004]), 0.0001)
        s.blow(at + 0.168, 0.35, sheet, 0.0002)
        s.puff(at + 0.168, 0.3, 4200, 0.8, 0.002)
      })
    },
  ),

  scene(
    'machines',
    'molten-metal-pour',
    'Molten metal poured',
    3.5,
    'molten, metal, pour, foundry, iron, casting',
    1.3,
    (s) => {
      const flow = hold(3.48, 0.05, 0.45)
      const surge = s.flutter(3, 0.25)
      const lap = s.flutter(11, 0.35)
      const fall = (t: number) => flow(t) * surge(t) * lap(t)
      // a stream seven times as heavy as water: broad and low, with hardly a drop in it
      s.air(0, 0.95, 3.48, line([0, 190], [1, 250], [3.48, 330]), 0.7, fall)
      s.air(0, 0.4, 3.48, 620, 0.7, fall)
      s.scatter(
        0.05,
        3.1,
        () => 13,
        (t) => s.bubble(t, s.rand(0.12, 0.35), s.rand(95, 240), s.rand(0.02, 0.045)),
      )
      // gas and burning binder, and the sparks that tell it from water
      s.air(0, 0.1, 3.48, 4300, 0.6, (t) => flow(t) * surge(t))
      s.scatter(
        0.2,
        3.2,
        () => 14,
        (t) => s.puff(t, s.rand(0.5, 2.2), s.rand(3000, 6500), 1.5, 0.004),
      )
    },
  ),

  scene(
    'objects',
    'knitting-needles-loop',
    'Knitting needles',
    4,
    'knitting, needles, wool, yarn, craft, click',
    1.6,
    (s) => {
      const needle = body(1750, [1, 1.9, 3.1, 4.6], [110, 0.009], 0.2)
      for (let k = 0; k < 12; k++) {
        const at = 0.02 + k / 3 + (k ? s.rand(-0.014, 0.014) : 0)
        const force = s.rand(0.7, 1)
        // thin rods held in the hand: a light, short, high click
        s.blow(at, force, needle, 0.00008, s.rand(0.96, 1.05))
        s.puff(at, 0.25 * force, 4300, 0.8, 0.002)
        // the stitch is drawn over the point
        const long = s.rand(0.2, 0.225)
        s.air(at + 0.1, 0.14, long, glide(1300, 2100, long), 0.8, push(long, 0.6))
      }
      s.bed(0.012, 1500, 0.5)
    },
  ),

  scene(
    'objects',
    'trowel-spread',
    'Trowel stroke',
    0.6,
    'trowel, filler, plaster, tiles, spread, wall',
    1.5,
    (s) => {
      const go = hold(0.46, 0.03, 0.05)
      // sand between steel and tile
      const blade: Mode[] = [
        [980, 0.4, 0.004],
        [2150, 0.8, 0.003],
        [3900, 1, 0.002],
        [6300, 0.6, 0.0012],
      ]
      s.creak(0, 0.42, 0.46, line([0, 500], [0.3, 1100], [0.46, 900]), 0.95, blade, go)
      s.air(0, 0.35, 0.46, line([0, 1500], [0.46, 3000]), 0.6, go)
      s.air(0, 0.3, 0.46, 480, 0.8, go)
      // it leaves the wall and may ring
      const free: Mode[] = [
        [1420, 1, 0.045],
        [2610, 0.8, 0.04],
        [4370, 0.6, 0.03],
        [6900, 0.3, 0.02],
      ]
      s.blow(0.45, 0.4, free, 0.0001)
    },
  ),

  scene(
    'objects',
    'ink-roller',
    'Ink roller',
    1.4,
    'ink, roller, printing, lino, sticky, craft',
    1.3,
    (s) => {
      const go = hold(1.38, 0.03, 0.12)
      const turn = (t: number) => go(t) * (0.8 + 0.2 * Math.sin(2 * Math.PI * 7 * t))
      // a thin tacky film: finer and drier than wall paint
      const film = [broad(2500, 0.8), broad(4600, 1), broad(7600, 0.6)]
      s.creak(0, 0.18, 1.38, line([0, 1000], [0.7, 1500], [1.38, 1100]), 0.95, film, turn)
      // it lets go in single snaps
      s.grains(
        0.01,
        1.3,
        (t) => 2.2 * turn(t),
        () => 110,
        [1800, 5200],
        0.0016,
      )
      s.air(0, 0.1, 1.38, 210, 1, turn)
      s.air(0, 0.1, 1.38, 1100, 0.8, go)
      dull(s, 3500)
    },
  ),

  scene(
    'objects',
    'clay-slap',
    'Clay thrown down',
    0.45,
    'clay, pottery, slap, wet, thud, potter',
    3.5,
    (s) => {
      // a long falling tone here would be a drum
      s.thump(0.006, 0.45, 150, 98, 0.022)
      // the flat wet face shuts the air out, then the lump spreads
      s.puff(0.006, 1.7, 950, 0.6, 0.014, 0.0008)
      s.puff(0.006, 0.8, 2600, 0.6, 0.005)
      s.puff(0.008, 0.9, 260, 0.6, 0.035, 0.002)
      s.grains(
        0.02,
        0.2,
        (t) => Math.exp(-t / 0.06),
        () => 170,
        [350, 1500],
        0.005,
      )
      s.blow(0.006, 0.25, body(310, PLATE, [45, 0.008]), 0.001)
    },
  ),

  scene(
    'objects',
    'glaze-poured',
    'Glaze poured',
    1.2,
    'glaze, pour, thick, pottery, liquid, ceramic',
    1.2,
    (s) => {
      const flow = hold(1.18, 0.05, 0.4)
      const fold = s.flutter(6, 0.3)
      const run = (t: number) => flow(t) * fold(t)
      s.air(0, 0.7, 1.18, line([0, 420], [0.5, 560], [1.18, 380]), 0.8, run)
      s.air(0, 0.2, 1.18, 1500, 0.6, run)
      // thick folds close over a little air: low, soft and few
      s.scatter(
        0.03,
        0.95,
        () => 16,
        (t) => s.bubble(t, s.rand(0.1, 0.35), s.rand(210, 520), s.rand(0.014, 0.03)),
      )
      dull(s, 1300)
    },
  ),

  brick('brick-laid', 'Brick laid', 1, 0.11, [0.105]),
  brick('brick-laid-2', 'Brick laid 2', 1.07, 0.09, [0.085]),
  brick('brick-laid-3', 'Brick laid 3', 0.94, 0.1, [0.095, 0.215]),

  scene(
    'objects',
    'folding-fan-opens',
    'Folding fan opened',
    0.6,
    'fan, folding fan, bamboo, paper, open, japan',
    1.8,
    (s) => {
      const bamboo = body(1180, [1, 2.3, 3.9, 5.6], [75, 0.013], 0.3)
      for (const [at, force, pitch] of [
        [0.008, 1, 1],
        [0.095, 0.85, 1.05],
        [0.175, 0.9, 0.97],
        [0.248, 1, 1.09],
      ] as const) {
        s.blow(at, 1.7 * force, bamboo, 0.00012, pitch)
        s.puff(at, 0.6, 3200, 0.7, 0.003)
        // a pleat snaps flat after each rib
        s.grains(
          at + 0.01,
          at + 0.075,
          () => 0.8,
          () => 260,
          [1700, 6500],
          0.0014,
        )
        s.air(at + 0.005, 0.24, 0.08, 2900, 0.7, push(0.08))
      }
      s.grains(
        0.32,
        0.5,
        (t) => 0.7 * (1 - (t - 0.32) / 0.2),
        () => 130,
        [1500, 5000],
        0.0016,
      )
      s.air(0.3, 0.14, 0.24, glide(2700, 1700, 0.24), 0.7, (t) => Math.exp(-t / 0.06))
    },
  ),

  scene(
    'objects',
    'box-cutter-tape',
    'Knife through tape',
    0.9,
    'box cutter, knife, tape, parcel, unbox, slit',
    1.3,
    (s) => {
      const go = hold(0.87, 0.015, 0.04)
      const pull = s.flutter(7, 0.12)
      const cut = (t: number) => go(t) * pull(t)
      // the film tears in tiny even steps; the carton under it is the drum
      const film = [broad(2300, 0.7), broad(4400, 1), broad(7300, 0.7)]
      s.creak(0, 0.55, 0.87, (t) => 850 * pull(t), 0.75, film, cut)
      s.creak(0, 0.2, 0.87, () => 210, 0.8, [broad(330, 1, 2), broad(720, 0.8, 2)], cut)
      s.air(0, 0.4, 0.87, 5200, 0.6, cut)
    },
  ),

  scene(
    'objects',
    'tape-measure-pulled',
    'Tape measure pulled',
    1.4,
    'tape measure, ruler, steel, measure, carpenter',
    1.5,
    (s) => {
      const go = hold(1.2, 0.03, 0.05)
      const speed = line([0, 0.6], [0.25, 1], [1, 0.95], [1.2, 0.7])
      const steel: Mode[] = [
        [2700, 0.7, 0.003],
        [4850, 1, 0.003],
        [7900, 0.7, 0.002],
      ]
      // thin sprung steel over the lip of the case, and the coil inside ticking round
      s.air(0, 0.38, 1.2, (t) => 5600 * (0.75 + 0.25 * speed(t)), 1.1, go)
      s.creak(0, 0.2, 1.2, (t) => 700 * speed(t), 0.8, steel, go)
      const coil = body(2300, PLATE, [220, 0.004], 0.1)
      for (let t = 0.01; t < 1.17; t += 1 / (34 * speed(t)))
        s.blow(t, s.rand(0.8, 1), coil, 0.00008, s.rand(0.98, 1.02))
      // the lock
      s.blow(1.215, 3.6, body(1250, PLATE, [70, 0.004]), 0.0002)
      s.blow(1.215, 1.4, body(480, LUMP, [70, 0.014]), 0.0004)
      s.puff(1.215, 0.9, 3600, 0.7, 0.003)
    },
  ),

  scene(
    'objects',
    'tape-measure-snaps-back',
    'Tape measure snaps back',
    2.4,
    'tape measure, rewind, snap, steel, whip, retract',
    2,
    (s) => {
      const end = 2.12
      const run = (t: number) => 0.18 + 0.82 * Math.min(1, t / end) ** 1.8
      const go = (t: number) =>
        ramp(t, 0, 0.02) * (0.55 + 0.45 * run(t)) * (1 - ramp(t, end - 0.012, end))
      const steel: Mode[] = [
        [1900, 0.7, 0.003],
        [3600, 1, 0.003],
        [6100, 0.7, 0.002],
      ]
      s.air(0, 0.42, end, (t) => 2600 + 3600 * run(t), 0.9, go)
      s.creak(0, 0.3, end, (t) => 260 + 1300 * run(t), 0.8, steel, go)
      // the free blade slaps the table and the case, faster and faster
      const blade = body(1050, PLATE, [120, 0.004], 0.1)
      for (let t = 0.01; t < end - 0.01; t += s.rand(0.9, 1.1) / (62 * run(t)))
        s.blow(t, s.rand(0.3, 0.6) * (0.6 + 0.4 * run(t)), blade, 0.0001, s.rand(0.94, 1.06))
      // the hook stops the lot
      s.blow(end, 5, body(1480, PLATE, [40, 0.0035], 0.2), 0.0001)
      s.blow(end, 3, body(420, LUMP, [60, 0.014]), 0.0004)
      s.puff(end, 2, 3400, 0.6, 0.004)
      s.blow(end + 0.035, 0.6, body(1530, PLATE, [60, 0.0035], 0.2), 0.0001)
    },
  ),

  scene(
    'objects',
    'razor-stroke',
    'Razor stroke',
    0.5,
    'razor, shave, barber, scrape, foam, beard',
    1.4,
    (s) => {
      const go = push(0.48, 0.55)
      // hairs cut one by one: a dry crackle that sings a little in the thin blade
      const blade: Mode[] = [
        [2900, 0.6, 0.0009],
        [5100, 1, 0.0008],
        [8100, 0.7, 0.0005],
      ]
      s.creak(0, 0.55, 0.48, (t) => 250 + 550 * go(t), 0.95, blade, go)
      s.air(0, 0.22, 0.48, line([0, 4200], [0.48, 5600]), 0.8, go)
      s.air(0, 0.45, 0.48, 650, 0.6, go)
    },
  ),

  scene(
    'objects',
    'squeegee-stroke',
    'Squeegee stroke',
    3.5,
    'squeegee, window, clean, rubber, wet, wash',
    1.3,
    (s) => {
      const go = hold(3.5, 0.02, 0.03)
      const hand = s.flutter(2, 0.15)
      const wet = s.flutter(14, 0.2)
      s.air(
        0,
        0.6,
        3.5,
        (t) => 1350 * (0.9 + 0.1 * hand(t)),
        0.7,
        (t) => go(t) * hand(t),
      )
      s.air(0, 0.22, 3.5, 3600, 0.6, (t) => go(t) * wet(t))
      s.grains(
        0.01,
        3.45,
        () => 0.4,
        () => 70,
        [500, 1600],
        0.004,
      )
      // the lip catches where the water is thin
      const lip = [broad(950, 1, 3), broad(2000, 0.8, 3), broad(3100, 0.4, 3)]
      for (const [at, long, f] of [
        [0.42, 0.11, 880],
        [1.16, 0.07, 1040],
        [1.27, 0.09, 980],
        [2.05, 0.13, 830],
        [2.86, 0.08, 1010],
      ] as const)
        s.creak(at, 0.55, long, glide(f * 0.92, f * 1.12, long), 0.08, lip, push(long, 1))
      dull(s, 4000)
    },
  ),

  scene(
    'objects',
    'screw-clamp-tightened',
    'Screw clamp tightened',
    1,
    'clamp, screw, tighten, workshop, furniture, glue',
    1.7,
    (s) => {
      const thread: Mode[] = [
        [860, 0.7, 0.004],
        [2080, 1, 0.003],
        [3650, 0.8, 0.002],
        [6100, 0.4, 0.001],
      ]
      // three turns of the handle, each slower against more force
      for (const [at, long, rate] of [
        [0, 0.18, 330],
        [0.23, 0.22, 250],
        [0.5, 0.27, 175],
      ] as const) {
        s.creak(at, 0.5, long, glide(rate, rate * 0.7, long), 0.45, thread, push(long, 0.5))
        s.air(at, 0.12, long, 3300, 0.8, push(long))
      }
      // the wood gives a little
      const rail = body(390, BAR, [35, 0.018])
      s.creak(0.79, 0.65, 0.18, glide(62, 105, 0.18), 0.3, rail, push(0.18, 0.7))
    },
  ),

  scene(
    'objects',
    'chimney-brush',
    'Chimney brush',
    1.5,
    'chimney, sweep, brush, soot, brick, scrub',
    1.5,
    (s) => {
      const long = 0.19
      const go = push(long, 0.5)
      // many wires over rough brick, and the flue round them
      const wires = [broad(1700, 0.7), broad(3300, 1), broad(5600, 0.6)]
      const flue = [broad(410, 1, 5), broad(830, 0.8, 5), broad(1260, 0.4, 5)]
      for (let k = 0; k < 5; k++) {
        const at = 0.002 + k * 0.26
        const force = s.rand(0.85, 1)
        s.creak(at, 0.5 * force, long, (t) => 500 + 500 * go(t), 0.95, wires, go)
        s.creak(at, 0.28 * force, long, () => 330, 0.9, flue, go)
        s.air(at, 0.2 * force, long, 2600, 0.6, go)
      }
      dull(s, 4500)
      s.room(0.45, 0.3)
    },
  ),

  scene(
    'objects',
    'jeweller-saw',
    'Fine metal saw',
    2.2,
    'saw, jeweller, silver, metal, fine, craft',
    1.5,
    (s) => {
      const sheet: Mode[] = [
        [1750, 0.35, 0.004],
        [3300, 1, 0.004],
        [5450, 0.9, 0.003],
        [8300, 0.5, 0.002],
      ]
      const go = push(0.125, 0.6)
      for (let k = 0; k < 10; k++) {
        const at = 0.002 + k * 0.212
        const force = s.rand(0.85, 1)
        // it cuts on the way down only; the way up just touches
        s.creak(at, 0.55 * force, 0.125, (t) => 500 + 750 * go(t), 0.35, sheet, go)
        s.air(at, 0.18 * force, 0.125, 6200, 0.9, go)
        s.creak(at + 0.132, 0.09, 0.07, () => 800, 0.6, sheet, push(0.07))
      }
    },
  ),

  scene(
    'objects',
    'metal-file-strokes',
    'Metal file',
    1.5,
    'file, rasp, metal, silver, workshop, jeweller',
    1.5,
    (s) => {
      const piece = [...body(1420, [1, 1.9, 3.15, 4.4, 6], [130, 0.004], -0.1), broad(620, 0.5)]
      const go = push(0.17, 0.5)
      for (let k = 0; k < 6; k++) {
        const at = 0.002 + k * 0.243
        const force = s.rand(0.85, 1)
        // rows of teeth bite, faster as the arm gets going
        s.creak(at, 0.6 * force, 0.17, (t) => 280 + 420 * go(t), 0.6, piece, go)
        s.air(at, 0.3 * force, 0.17, glide(3200, 4600, 0.17), 0.7, go)
      }
    },
  ),
]
