// SPDX-License-Identifier: Apache-2.0
/** Tools and machines, after the vehicles of machines-vehicles.ts (docs/spec/sound-effects.md). */
import { hit, lowpass, swell, mix, type Signal } from '../dsp'
import type { Sfx1Module as Sfx2Sound } from '../sfx1/types'
import { line, type Mode } from './kit'
import {
  between,
  clack,
  creak,
  engine,
  motor,
  press,
  punch,
  sound,
  times,
  unit,
  type Engine,
} from './machines-kit'
import { vehicles } from './machines-vehicles'

export const machines: Sfx2Sound[] = [
  ...vehicles,
  sound(
    'electric-drill',
    'machines',
    'Electric drill',
    'drill',
    2.6,
    'power tool, bore, hole, workshop',
    (c) => {
      // up to speed, down under load in the wood, up again, off
      const turn = line(
        [0, 25],
        [0.22, 330],
        [0.55, 345],
        [0.75, 255],
        [1.7, 240],
        [1.85, 330],
        [2.05, 335],
        [2.55, 60],
      )
      const out = c.shape(
        motor(c, turn, 7, 0.9, 0.35),
        line([0, 0.2], [0.2, 0.7], [0.7, 0.75], [2.05, 0.7], [2.55, 0]),
      )
      const chips = unit(
        times(
          c.hiss('band', 1500, 0.6),
          lowpass(
            c.train((t) => turn(t) / 6, [1, 0.7], 0.5, 0.2),
            c.sr,
            200,
          ),
        ),
      )
      return punch(mix(out, c.shape(chips, between(0.62, 1.76, 0.08)), c.sr, 0, 0.6), 3)
    },
  ),
  sound('hand-saw', 'objects', 'Hand saw', 'handsaw', 2.6, 'wood, cut, carpenter, tool', (c) => {
    const out = c.silence()
    for (let k = 0; k < 6; k++) {
      const push = k % 2 === 0
      const length = push ? 0.4 : 0.34
      const p = c.part(length)
      const speed = swell(length, 0.85)
      // the teeth pass faster in the middle of a stroke
      const teeth = p.train((t) => 60 + (push ? 420 : 340) * speed(t), [1, 0.8], 0.6, 0.4)
      const bite = unit(times(lowpass(teeth, c.sr, 500), p.hiss('band', push ? 2100 : 2900, 0.5)))
      const board = p.peaks(
        bite,
        [
          [420, 4, 1.1],
          [980, 4, 0.9],
          [2200, 3, 0.7],
        ],
        0.5,
      )
      c.put(
        out,
        p.shape(board, (t) => speed(t) ** 0.7),
        0.01 + k * 0.42,
        push ? 1 : 0.5,
      )
    }
    return c.room(punch(out, 3), 0.3, 0.2)
  }),
  sound(
    'circular-saw',
    'machines',
    'Circular saw',
    'circsaw',
    3.3,
    'power tool, wood, cut, blade',
    (c) => {
      const turn = line(
        [0, 8],
        [0.45, 76],
        [0.8, 80],
        [1, 62],
        [2, 60],
        [2.12, 78],
        [2.3, 80],
        [3.3, 22],
      )
      const teeth = c.tone((t) => 24 * turn(t), [1, 0.5, 0.35, 0.15])
      const out = mix(
        unit(teeth),
        unit(c.tone((t) => 4 * turn(t), [1, 0.7, 0.5, 0.3, 0.2])),
        c.sr,
        0,
        0.7,
      )
      mix(
        out,
        c.hiss('band', (t) => 40 * turn(t), 0.5),
        c.sr,
        0,
        0.35,
      )
      c.shape(out, line([0, 0.1], [0.45, 0.55], [2.3, 0.5], [3.2, 0.06]))
      const cut = c.peaks(
        times(
          c.hiss('low', 7000),
          teeth.map((v) => 1 + 0.8 * v),
        ),
        [
          [1450, 1.5, 1],
          [3300, 1.5, 1],
          [520, 2, 0.6],
        ],
      )
      return mix(out, c.shape(unit(cut), between(0.86, 2.06, 0.08)), c.sr, 0, 0.9)
    },
  ),
  sound('sandpaper', 'objects', 'Sandpaper', 'sandpapr', 2.2, 'sanding, scrape, rub, wood', (c) => {
    const out = c.silence()
    for (let k = 0; k < 7; k++) {
      const p = c.part(0.26)
      const away = k % 2 === 0
      const grit = p.hiss('low', 900).map((v) => 0.75 + 0.5 * Math.abs(v))
      const x = mix(
        p.hiss('band', (t) => (away ? 4200 : 5200) + 1500 * swell(0.26)(t), 0.6),
        p.hiss('band', 900, 0.8),
        c.sr,
        0,
        0.2,
      )
      c.put(out, p.shape(times(x, grit), swell(0.26, 0.9)), 0.01 + k * 0.3, away ? 1 : 0.7)
    }
    return lowpass(mix(out, c.hiss('band', 3000, 0.5), c.sr, 0, 0.004), c.sr, 3500)
  }),
  sound('ratchet', 'objects', 'Ratchet', 'ratchet', 1.5, 'wrench, click, socket, tool', (c) => {
    const out = c.silence()
    for (const from of [0.01, 0.82]) {
      let at = from
      for (let k = 0; k < 17; k++) {
        const pawl: Mode[] = [
          [1980, 0.5, 0.006],
          [3340, 0.6, 0.008],
          [5720, 0.4, 0.005],
          [860, 0.3, 0.006],
        ]
        c.put(out, c.strike(pawl, 4200, 0.6, 0.002), at, c.rand(0.75, 1))
        at += 0.044 - 0.014 * Math.sin((Math.PI * k) / 17) + c.rand(0, 0.003)
      }
    }
    return c.room(punch(out), 0.3, 0.2)
  }),
  sound(
    'spanner-drop',
    'objects',
    'Spanner drop',
    'spanner',
    1.4,
    'wrench, metal, fall, clang',
    (c) => {
      // a free steel bar's modes: 1, 2.76, 5.40, 8.93; each bounce sooner and softer
      const out = c.silence()
      let at = 0.01
      let gap = 0.27
      let force = 1
      for (let k = 0; k < 9; k++) {
        const end = k % 2 ? 1.03 : 1
        const bar: Mode[] = [
          [1090 * end, 0.5, 0.16],
          [3004 * end, 0.8, 0.12],
          [5890 * end, 0.5, 0.07],
          [9730 * end, 0.25, 0.03],
          [1730, 0.35, 0.09],
        ]
        c.put(out, c.strike(bar, 2600, 0.9, 0.004), at, force)
        c.put(out, c.burst(240, 1.2, 0.001, 0.012), at, force * 1.2)
        at += gap
        gap *= c.rand(0.58, 0.72)
        force *= 0.72
      }
      return c.room(out, 0.7, 0.3)
    },
  ),
  sound(
    'lawn-mower-loop',
    'machines',
    'Lawn mower',
    'mower',
    4,
    'garden, grass, engine, cutting',
    (c) => {
      // one cylinder at 3,000 turns: every other turn fires, and the blade beats twice a turn
      const one: Engine = {
        pattern: [1],
        rough: 0.12,
        soft: 420,
        body: [
          [105, 2, 0.8],
          [260, 2.5, 1],
          [640, 3, 0.9],
          [1450, 2, 0.5],
        ],
        air: 0.5,
        clatter: 0.25,
      }
      const out = engine(c, 25, one)
      mix(out, c.tone(100, [0.6, 1, 0.7, 0.5, 0.3, 0.2]), c.sr, 0, 0.32)
      return mix(out, c.hiss('band', 1300, 0.4), c.sr, 0, 0.16)
    },
  ),
  sound(
    'chainsaw',
    'machines',
    'Chainsaw',
    'chainsaw',
    3.4,
    'wood, forest, engine, cut tree',
    (c) => {
      const two: Engine = {
        pattern: [1],
        rough: 0.2,
        soft: 1100,
        body: [
          [210, 2, 0.7],
          [560, 3, 1],
          [1250, 3, 1],
          [2700, 2, 0.6],
        ],
        air: 0.45,
        clatter: 0.2,
      }
      const fire = line(
        [0, 48],
        [0.35, 48],
        [0.6, 172],
        [0.95, 178],
        [1.15, 138],
        [2.3, 132],
        [2.45, 170],
        [2.65, 165],
        [3.05, 52],
      )
      const out = c.shape(
        engine(c, fire, two),
        line([0, 0.5], [0.35, 0.5], [0.6, 1], [2.65, 1], [3.05, 0.45]),
      )
      const chips = c.shape(c.hiss('band', 2300, 0.6), between(1, 2.35, 0.12))
      return mix(out, chips, c.sr, 0, 0.3)
    },
  ),
  sound(
    'sewing-machine-loop',
    'machines',
    'Sewing machine',
    'sewing',
    4,
    'stitch, fabric, tailor, needle',
    (c) => {
      const out = motor(c, 105, 9, 0.35, 0.15).map((v) => v * 0.05)
      for (let k = 0; k < 44; k++) {
        const at = (k * 4) / 44 + 0.005
        c.put(
          out,
          c.strike(
            [
              [410, 0.7, 0.012],
              [980, 0.4, 0.009],
              [2300, 0.2, 0.005],
            ],
            1700,
            0.8,
            0.005,
          ),
          at,
          c.rand(0.8, 1),
        )
        c.put(out, clack(c, 1350, 0.007, 0.6), at + 0.043, c.rand(0.4, 0.52))
      }
      return c.room(punch(out), 0.25, 0.2)
    },
    1.01,
  ),
  sound('printer', 'machines', 'Printer', 'printer', 3.4, 'inkjet, print, paper, office', (c) => {
    // the sheet is drawn in, then the carriage runs to and fro with a feed step between
    const feed = c.shape(
      motor(c, line([0.05, 60], [0.2, 130], [0.6, 130], [0.7, 50]), 6, 0.8, 0.3),
      between(0.05, 0.7, 0.05),
    )
    const out = mix(c.silence(), feed, c.sr, 0, 0.35)
    mix(out, c.shape(c.hiss('band', 2600, 0.6), swell(0.75)), c.sr, 0, 0.3)
    c.put(out, clack(c, 520, 0.018), 0.02, 0.9)
    c.put(out, clack(c, 430, 0.02), 0.72, 0.8)
    for (let k = 0; k < 5; k++) {
      const p = c.part(0.4)
      const run = line([0, 120], [0.07, 640], [0.32, 640], [0.4, 120])
      const slide = mix(
        unit(p.tone((t) => run(t) * (k % 2 ? 1.06 : 1), [1, 0.5, 0.3, 0.2])),
        p.hiss('band', 1900, 0.6),
        c.sr,
        0,
        0.8,
      )
      const at = 0.85 + k * 0.5
      c.put(out, p.shape(slide, between(0, 0.4, 0.06)), at, 0.34)
      c.put(out, clack(c, 700, 0.01), at + 0.39, 0.5)
      const step = c.part(0.07)
      c.put(
        out,
        step.shape(step.tone(310, [1, 0.6, 0.5, 0.3]), between(0, 0.07, 0.01)),
        at + 0.415,
        0.35,
      )
    }
    return c.room(out, 0.3, 0.15)
  }),
  sound(
    'photocopier',
    'machines',
    'Photocopier',
    'copier',
    3.5,
    'copy, scan, office, paper',
    (c) => {
      // the lamp's carriage glides across and races back over the drum's hum, then the sheet
      const out = c.shape(
        mix(c.tone(100, [0.5, 1, 0.4, 0.3]), c.hiss('band', 420, 0.5), c.sr, 0, 1),
        line([0, 0], [0.25, 0.2], [3.2, 0.2], [3.5, 0]),
      )
      const scan = line(
        [0.3, 90],
        [0.5, 238],
        [1.45, 238],
        [1.55, 90],
        [1.7, 420],
        [2.05, 420],
        [2.15, 120],
      )
      const glide = c.tone(scan, [1, 0.45, 0.5, 0.2, 0.2])
      mix(
        out,
        c.shape(glide, (t) => between(0.3, 1.56, 0.08)(t) + 0.8 * between(1.58, 2.16, 0.05)(t)),
        c.sr,
        0,
        0.3,
      )
      c.put(out, clack(c, 340, 0.025), 0.28, 0.7)
      c.put(out, clack(c, 300, 0.03), 2.16, 0.9)
      const rollers = c.peaks(c.train(38, [1, 0.6], 0.4, 0.2), [
        [600, 4, 1],
        [1700, 4, 0.8],
      ])
      mix(out, c.shape(unit(rollers), between(2.3, 2.95, 0.05)), c.sr, 0, 0.16)
      mix(
        out,
        c.shape(c.hiss('band', 3300, 0.6), (t) => (t < 2.3 ? 0 : swell(0.75, 1.3)(t - 2.3))),
        c.sr,
        0,
        0.42,
      )
      c.put(out, c.burst(700, 0.7, 0.002, 0.02), 3, 1)
      return c.room(out, 0.3, 0.15)
    },
  ),
  sound(
    'dot-matrix-printer',
    'machines',
    'Dot matrix printer',
    'dotmatrx',
    3,
    'retro, print, old computer, needles',
    (c) => {
      const out = c.silence()
      for (let row = 0; row < 3; row++) {
        const from = 0.01 + row * 0.98
        const p = c.part(0.74)
        // the pins strike column by column; words are runs of letters, spaces are gaps
        const word: number[] = []
        while (word.length < 80) {
          const letters = 2 + Math.floor(c.rand(0, 7))
          for (let k = 0; k < letters; k++) word.push(c.rand(0.6, 1))
          word.push(0.03)
        }
        const pins = p.train(960, [1, 0.8, 0.45, 0.9, 0.7, 0.3], 0.5, 0.05)
        const text = p.shape(pins, (t) => word[Math.floor(t * 80)]!)
        const head = p.peaks(text, [
          [1050, 3, 0.7],
          [2300, 4, 1],
          [3900, 3, 0.8],
          [330, 3, 0.4],
        ])
        c.put(out, unit(head), from, 0.8)
        c.put(
          out,
          p.shape(p.tone(row % 2 ? 260 : 245, [1, 0.6, 0.4]), between(0, 0.74, 0.04)),
          from,
          0.16,
        )
        const step = c.part(0.12)
        c.put(
          out,
          step.shape(step.tone(175, [1, 0.8, 0.7, 0.5, 0.3]), between(0, 0.12, 0.01)),
          from + 0.79,
          0.4,
        )
        c.put(out, clack(c, 480, 0.015), from + 0.75, 0.9)
      }
      return c.room(punch(out, 2), 0.25, 0.15)
    },
  ),
  sound(
    'printer-3d-loop',
    'machines',
    '3D printer',
    'threedpr',
    8,
    'stepper motor, maker, prototype, print',
    (c) => {
      // every move is a straight line at its own speed, so the two steppers play short steady notes
      const speeds = [0, 392, 610, 455, 610, 298, 720, 392, 540, 655, 298, 455, 720, 540, 0]
      const x = (t: number) => Math.max(40, speeds[1 + (Math.floor(t * 1.625) % 13)]!)
      const y = (t: number) => Math.max(40, speeds[13 - (Math.floor(t * 1.625) % 13)]! * 0.62)
      const ease = (t: number) => {
        const u = (t * 1.625) % 1
        return Math.min(1, u / 0.08, (1 - u) / 0.08)
      }
      const out = c.tone(x, [1, 0.35, 0.45, 0.15, 0.2], ease)
      mix(out, c.tone(y, [1, 0.3, 0.5, 0.15, 0.2], ease), c.sr, 0, 0.8)
      const body = c.peaks(
        out,
        [
          [480, 2, 0.8],
          [1300, 2, 0.6],
        ],
        0.4,
      )
      mix(body, c.hiss('band', 900, 0.4), c.sr, 0, 0.22)
      return mix(body, c.tone(118, [0.5, 1, 0.4]), c.sr, 0, 0.08)
    },
  ),
  sound(
    'cash-machine',
    'machines',
    'Cash machine',
    'cashmach',
    3.3,
    'atm, banknotes, money, withdraw',
    (c) => {
      const out = c.silence()
      const p = c.part(1.7)
      c.put(
        out,
        p.shape(
          motor(p, line([0, 40], [0.15, 92], [1.6, 92], [1.7, 40]), 8, 0.5, 0.3),
          between(0, 1.7, 0.08),
        ),
        0.1,
        0.16,
      )
      // notes counted past a wheel: a paper slap each
      for (let k = 0; k < 24; k++) {
        const at = 0.22 + k * 0.06 + c.rand(0, 0.004)
        c.put(out, c.burst(2500, 0.6, 0.002, 0.011), at, c.rand(1.3, 1.7))
        c.put(out, c.burst(650, 1, 0.001, 0.008), at + 0.008, 0.9)
      }
      c.put(out, clack(c, 360, 0.025), 0.05, 0.8)
      c.put(out, clack(c, 290, 0.03), 1.86, 1)
      const q = c.part(0.5)
      c.put(
        out,
        q.shape(motor(q, line([0, 70], [0.5, 150]), 5, 0.8, 0.2), between(0, 0.5, 0.05)),
        1.98,
        0.2,
      )
      c.put(out, q.shape(q.hiss('band', 3000, 0.6), swell(0.5, 1.4)), 2.02, 0.4)
      for (const k of [0, 1, 2]) {
        const b = c.part(0.1)
        c.put(
          out,
          b.shape(b.tone(1870, [1, 0, 0.15]), between(0, 0.1, 0.006)),
          2.62 + k * 0.2,
          0.42,
        )
      }
      return c.room(out, 0.4, 0.2)
    },
  ),
  sound(
    'vending-machine',
    'machines',
    'Vending machine',
    'vending',
    2.7,
    'snack, drink, can, drop',
    (c) => {
      const out = c
        .shape(c.tone(100, [0.4, 1, 0.3, 0.3]), between(0, 2.7, 0.1))
        .map((v) => v * 0.035)
      const p = c.part(1.3)
      const spiral = motor(p, line([0, 30], [0.1, 58], [1.2, 55], [1.3, 25]), 11, 0.8, 0.25)
      c.put(out, p.shape(spiral, between(0, 1.3, 0.06)), 0.12, 0.2)
      c.put(out, clack(c, 620, 0.012), 0.02, 0.6)
      const can = (g: number): Signal =>
        c
          .strike(
            [
              [118, 1, 0.05],
              [236, 0.8, 0.045],
              [640, 0.6, 0.04],
              [1490, 0.4, 0.03],
              [2670, 0.25, 0.02],
            ],
            900,
            1,
            0.012,
          )
          .map((v) => v * g)
      for (const [at, g] of [
        [1.5, 0.8],
        [1.68, 1.6],
        [1.79, 0.8],
        [1.93, 0.5],
        [2.02, 0.3],
      ] as const)
        c.put(out, can(g), at)
      const flap = c.strike(
        [
          [205, 0.8, 0.05],
          [530, 0.5, 0.04],
        ],
        700,
        0.7,
        0.01,
      )
      c.put(c.put(out, flap, 2.2, 0.35), flap, 2.31, 0.2)
      return c.room(punch(out), 0.35, 0.3)
    },
  ),
  sound(
    'conveyor-loop',
    'machines',
    'Conveyor belt',
    'conveyor',
    6,
    'factory, warehouse, rollers, industry',
    (c) => {
      const rollers = c.peaks(c.train(17, [1, 0.6, 0.8, 0.5, 0.9, 0.7], 0.12, 0.05), [
        [140, 3, 1],
        [390, 5, 0.8],
        [1050, 6, 1],
      ])
      const out = unit(rollers, 0.5)
      mix(out, motor(c, 49, 14, 0.5, 0.03), c.sr, 0, 0.5)
      mix(out, c.hiss('band', 480, 0.5), c.sr, 0, 0.1)
      // the belt's joint comes round, and one dry roller squeaks
      for (let k = 0; k < 4; k++) {
        c.put(
          out,
          c.strike(
            [
              [96, 1, 0.05],
              [260, 0.7, 0.04],
            ],
            1200,
            0.9,
            0.012,
          ),
          0.3 + k * 1.5,
          2.4,
        )
        c.put(out, clack(c, 900, 0.012), 0.38 + k * 1.5, 1)
        const p = c.part(0.18)
        c.put(
          out,
          p.shape(
            p.tone((t) => 1750 + 260 * swell(0.18)(t), [1, 0.3, 0.2]),
            swell(0.18),
          ),
          0.95 + k * 1.5,
          0.12,
        )
      }
      return c.room(punch(out, 3), 0.8, 0.3)
    },
    1.01,
  ),
  sound(
    'lift-bell',
    'machines',
    'Lift bell',
    'liftbell',
    2,
    'elevator, ding, arrival, floor',
    (c) => {
      // a bar over a tuned tube: nearly one pure note, its overtone at four times the pitch
      const bar: Mode[] = [
        [1108, 1, 0.42],
        [1109.4, 0.4, 0.5],
        [4432, 0.22, 0.09],
        [2216, 0.08, 0.2],
        [10200, 0.06, 0.02],
      ]
      return c.room(c.put(c.silence(), c.strike(bar, 1800, 0.12), 0.005), 1.1, 0.35)
    },
  ),
  sound(
    'power-tool-stop',
    'machines',
    'Power tool stop',
    'toolstop',
    2.4,
    'spin down, switch off, motor, workshop',
    (c) => {
      const turn = (t: number) => (t < 0.35 ? 390 : 18 + 372 * Math.exp(-(t - 0.35) / 0.55))
      const x = motor(c, turn, 9, 0.8, 0.3)
      const out = c.shape(
        c.filter(x, 'low', (t) => 25 * turn(t) + 500),
        (t) => (turn(t) / 390) ** 0.8 * between(0, 2.4, 0.04)(t),
      )
      c.put(out, clack(c, 850, 0.01), 0.34, 1.4)
      return c.put(out, clack(c, 300, 0.02, 0.5), 2.12, 0.16)
    },
  ),
  sound(
    'welding-loop',
    'machines',
    'Welding',
    'welding',
    5,
    'arc, sparks, crackle, workshop',
    (c) => {
      // the arc shorts about ninety times a second, never evenly, and spits
      const arc = lowpass(c.train(90, [1, 0.7, 0.9], 0.7, 0.8), c.sr, 900)
      const out = unit(times(arc, c.hiss('band', 2600, 0.5)))
      mix(
        out,
        unit(
          c.peaks(arc, [
            [1100, 2, 1],
            [2600, 2, 0.8],
            [300, 2, 0.5],
          ]),
        ),
        c.sr,
        0,
        0.55,
      )
      mix(out, c.hiss('band', 3800, 0.6), c.sr, 0, 0.3)
      mix(out, c.tone(100, [0.4, 1, 0.3, 0.5]), c.sr, 0, 0.14)
      for (let k = 0; k < 60; k++)
        c.put(
          out,
          c.burst(c.rand(2500, 7000), 1.2, 0.0004, c.rand(0.002, 0.006)),
          c.rand(0, 5),
          c.rand(1, 4),
        )
      const breath = c.hiss('low', 5).map((v) => Math.max(0.35, 1 + 0.25 * v))
      return press(times(out, breath), 0.4)
    },
  ),
  sound(
    'air-compressor',
    'machines',
    'Air compressor',
    'compress',
    3.3,
    'pump, pressure, workshop, garage',
    (c) => {
      const turn = line([0, 10], [0.25, 24], [2.2, 23], [2.6, 5])
      const pump = c.peaks(lowpass(c.train(turn, [1, 0.75], 0.12, 0.04), c.sr, 1200), [
        [90, 2, 1.2],
        [230, 3, 1],
        [560, 3, 0.8],
        [1500, 3, 0.5],
      ])
      const out = unit(pump, 0.6)
      mix(
        out,
        unit(times(lowpass(c.train(turn, [0.8, 1]), c.sr, 60), c.hiss('band', 1500, 0.5))),
        c.sr,
        0,
        0.3,
      )
      mix(
        out,
        motor(c, (t) => 2 * turn(t), 12, 0.3, 0.1),
        c.sr,
        0,
        0.13,
      )
      c.shape(out, line([0, 0.3], [0.25, 1], [2.2, 1], [2.6, 0]))
      // the unloader valve lets the line empty
      const valve = c.shape(c.hiss('high', 2800), (t) =>
        t < 2.32 ? 0 : hit(0.006, 0.22)(t - 2.32),
      )
      mix(out, valve, c.sr, 0, 0.9)
      return punch(c.put(out, clack(c, 540, 0.015), 2.3, 0.7), 3)
    },
  ),
  sound('stapler', 'objects', 'Stapler', 'stapler', 0.45, 'staple, office, paper, click', (c) => {
    const out = c.silence()
    c.put(out, c.burst(1500, 0.7, 0.012, 0.012), 0.004, 0.4)
    c.put(
      out,
      c.strike(
        [
          [260, 0.9, 0.018],
          [720, 0.6, 0.014],
          [1850, 0.4, 0.01],
          [3300, 0.3, 0.008],
        ],
        3000,
        1.2,
        0.005,
      ),
      0.05,
      1,
    )
    c.put(out, clack(c, 1300, 0.01), 0.068, 0.5)
    c.put(
      out,
      c.strike(
        [
          [540, 0.4, 0.015],
          [2450, 0.4, 0.03],
          [4100, 0.25, 0.022],
        ],
        2600,
        0.5,
      ),
      0.21,
      0.5,
    )
    return c.room(punch(out, 3), 0.25, 0.2)
  }),
  sound(
    'hole-punch',
    'objects',
    'Hole punch',
    'holepnch',
    0.7,
    'paper, office, press, perforate',
    (c) => {
      const out = c.silence()
      // the lever, the fibres giving way, the stop, and the spring back
      c.put(out, creak(c, 0.14, line([0, 90], [0.14, 190]), 760), 0.005, 0.12)
      for (let k = 0; k < 12; k++)
        c.put(
          out,
          c.burst(c.rand(1800, 4200), 1, 0.0005, 0.004),
          0.13 + k * 0.004,
          c.rand(0.6, 1.3),
        )
      c.put(
        out,
        c.strike(
          [
            [150, 1.2, 0.03],
            [335, 0.8, 0.022],
            [890, 0.4, 0.012],
          ],
          1100,
          1,
          0.007,
        ),
        0.18,
        1,
      )
      c.put(
        out,
        c.strike(
          [
            [410, 0.6, 0.02],
            [1240, 0.5, 0.022],
            [2900, 0.2, 0.015],
          ],
          1600,
          0.6,
        ),
        0.42,
        0.6,
      )
      return c.room(punch(out, 3), 0.25, 0.2)
    },
  ),
  sound(
    'keyboard-loud-loop',
    'interface',
    'Loud keyboard',
    'keysloud',
    6,
    'mechanical, typing, computer, clicky',
    (c) => {
      // the keys are drawn before any noise, so every sample rate has the same typing
      const keys: { at: number; wide: boolean; f: number; g: number; up: number }[] = []
      let at = 0.02
      while (at < 5.85) {
        const wide = c.rng.next() < 0.14
        const f = wide ? c.rand(480, 600) : c.rand(950, 1300)
        const g = c.rand(0.7, 1)
        keys.push({ at, wide, f, g, up: c.rand(0.075, 0.1) })
        at += wide ? c.rand(0.2, 0.36) : c.rand(0.085, 0.17)
      }
      const out = unit(c.hiss('low', 700), 0.03)
      for (const { at, wide, f, g, up } of keys) {
        // the switch's click leaf, the key at the bottom, then its return
        c.put(out, c.burst(5200, 1.5, 0.0004, 0.0025), at, g * 1.3)
        c.put(out, clack(c, f, wide ? 0.018 : 0.011), at + 0.012, g)
        c.put(out, clack(c, f * 1.35, 0.007, 0.5), at + up, g * 0.45)
      }
      return c.room(punch(out), 0.25, 0.15)
    },
    0.42,
  ),
  sound(
    'mouse-click',
    'interface',
    'Mouse click',
    'mouseclk',
    0.18,
    'computer, button, press, ui',
    (c) => {
      const out = c.silence()
      c.put(
        out,
        c.strike(
          [
            [1720, 0.5, 0.004],
            [3650, 0.5, 0.003],
            [640, 0.3, 0.006],
          ],
          4300,
          0.9,
          0.0018,
        ),
        0.004,
        1,
      )
      return punch(
        c.put(
          out,
          c.strike(
            [
              [2150, 0.5, 0.0035],
              [4500, 0.4, 0.0025],
            ],
            5200,
            0.7,
            0.0015,
          ),
          0.095,
          0.6,
        ),
        4,
      )
    },
  ),
  sound(
    'mouse-wheel',
    'interface',
    'Mouse wheel',
    'mousewhl',
    0.75,
    'scroll, computer, notch, ui',
    (c) => {
      const out = c.silence()
      let at = 0.006
      for (let k = 0; k < 11; k++) {
        c.put(
          out,
          c.strike(
            [
              [880, 0.6, 0.006],
              [2100, 0.6, 0.004],
              [4300, 0.3, 0.002],
            ],
            2400,
            0.4,
            0.002,
          ),
          at,
          0.75 + 0.25 * Math.sin((Math.PI * k) / 10),
        )
        at += 0.045 + 0.0055 * Math.abs(k - 4) + c.rand(0, 0.006)
      }
      return mix(out, c.hiss('band', 1500, 0.6), c.sr, 0, 0.006)
    },
  ),
]
