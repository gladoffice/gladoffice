// SPDX-License-Identifier: Apache-2.0
/** Machines the films need, after the vehicles of film-machines-vehicles.ts (docs/spec/sound-effects.md). */
import { hit, lowpass, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { between as draw, fork, line, ramp, type Mode } from './kit'
import { blare, clack, creak, motor, press, punch, sound, times, unit } from './machines-kit'
import { add, buckle, cabin, chopped, puff, unsteady } from './film-machines-kit'
import { vehicles } from './film-machines-vehicles'

export const filmMachines: Sfx1Module[] = [
  ...vehicles,
  sound(
    'fire-engine-horn',
    'vehicles',
    'Fire engine horn',
    0.3,
    'air horn, honk, fire truck, warning, emergency',
    (c) => {
      const out = c.silence()
      for (const [f, g] of [
        [233, 1],
        [294, 0.85],
      ] as const) {
        const pitch = (t: number) => f * (1 - 0.05 * Math.exp(-t / 0.01))
        const trumpet = blare(c, pitch, 1700, [
          [430, 1.6, 1],
          [980, 2, 1],
          [2000, 2, 0.6],
        ])
        add(out, trumpet, g)
      }
      add(out, c.hiss('band', 1700, 0.6), 0.12)
      return c.room(c.shape(out, line([0, 0], [0.012, 1], [0.2, 1], [0.225, 0])), 0.45, 0.22, 2600)
    },
  ),
  sound(
    'car-wash-dryer',
    'machines',
    'Car wash dryer',
    1.9,
    'car wash, blower, air, wind, roar, inside',
    (c) => {
      const near = swell(1.88, 0.95)
      const over = (t: number) => 0.06 + near(t)
      // the nozzles pass over the roof and the glass: brighter the nearer they are
      const air = c.hiss('low', (t) => 260 + 1500 * near(t))
      const out = times(air, unsteady(c, 24, 0.22))
      const fan = (t: number) => 236 * (1.01 - 0.02 * ramp(t, 0.5, 1.4))
      add(out, c.tone(fan, [1, 0.6, 0.3, 0.15]), 0.3)
      // the last water is driven over the windscreen in trembling beads
      const beads = times(c.hiss('band', 2100, 0.7), unsteady(c, 70, 0.5))
      add(
        out,
        c.shape(beads, (t) => near(t) ** 2),
        0.4,
      )
      return cabin(c, c.shape(out, over), 2200)
    },
  ),
  sound(
    'millstones-loop',
    'machines',
    'Millstones turning',
    6,
    'mill, grain, flour, grind, stone, miller, windmill',
    (c) => {
      const g = fork(c.rng)
      // the running stone is never quite level: once a turn it bears on the grain
      const bear = (t: number) => (0.5 + 0.5 * Math.cos(Math.PI * (t - 1))) ** 1.5
      const grains = Array.from({ length: 420 }, () => ({
        at: draw(g, 0, 6),
        f: draw(g, 1300, 4600),
        tau: draw(g, 0.0015, 0.004),
        force: draw(g, 0.2, 1) ** 2,
      }))
      // the furrows cut across each other
      const furrows = c.peaks(lowpass(c.train(19, [1, 0.7, 0.85, 0.6], 0.5, 0.8), c.sr, 260), [
        [74, 2, 1],
        [168, 3, 1],
        [350, 4, 0.7],
        [690, 4, 0.35],
      ])
      const out = c.shape(unit(furrows), (t) => 0.55 + 0.6 * bear(t))
      add(
        out,
        c.shape(times(c.hiss('low', 190), unsteady(c, 12, 0.3)), (t) => 0.5 + 0.5 * bear(t)),
        0.6,
      )
      const rub = times(c.hiss('band', 1900, 0.5), unsteady(c, 45, 0.35))
      add(
        out,
        c.shape(rub, (t) => 0.14 + bear(t)),
        0.55,
      )
      for (const { at, f, tau, force } of grains)
        c.put(out, unit(c.burst(f, 2, 0.0004, tau)), at, 0.5 * force * (0.25 + bear(at)))
      return c.room(punch(out, 2.2), 0.7, 0.25)
    },
  ),
  sound(
    'mill-steam-engine-loop',
    'machines',
    'Mill steam engine',
    6,
    'piston, factory, cotton mill, steam, industry, flywheel',
    (c) => {
      // the shafts and belts of the whole mill under it
      const out = c.tone(48, [0.7, 1, 0.8, 0.6, 0.35, 0.3, 0.15]).map((v) => v * 0.19)
      add(
        out,
        c.shape(
          c.hiss('band', 420, 0.5),
          (t) => 0.8 + 0.3 * Math.cos((2 * Math.PI * (t - 0.4)) / 1.5),
        ),
        0.13,
      )
      const rod: Mode[] = [
        [54, 1.4, 0.09],
        [93, 1.2, 0.08],
        [176, 1, 0.055],
        [322, 0.9, 0.035],
        [610, 0.6, 0.022],
      ]
      for (let k = 0; k < 4; k++) {
        const at = k * 1.5 + 0.06
        c.put(out, c.strike(rod, 420, 0.7, 0.016), at, 1.7)
        // the valve trips just before each end of the stroke
        c.put(out, clack(c, 830, 0.014, 0.5), at - 0.05, 0.16)
        c.put(out, clack(c, 760, 0.014, 0.5), at + 0.7, 0.16)
        const steam = c.part(0.7)
        const cloud = steam.shape(
          steam.hiss('band', (t) => 1500 - 700 * ramp(t, 0, 0.5), 0.5),
          hit(0.045, 0.13),
        )
        c.put(out, cloud, at + 0.75, 0.75)
        const pipe = puff(
          c,
          [
            [140, 1.6, 1],
            [330, 2, 0.7],
          ],
          0.03,
          0.07,
        )
        c.put(out, pipe, at + 0.75, 0.4)
      }
      return c.room(punch(out, 1.8), 1.3, 0.35, 2200)
    },
    1.5,
  ),
  sound(
    'robot-mower-loop',
    'machines',
    'Robot lawn mower',
    4,
    'garden, grass, electric, cutting, robot, lawn',
    (c) => {
      const g = fork(c.rng)
      const snips = Array.from({ length: 170 }, () => ({
        at: draw(g, 0, 4),
        f: draw(g, 1900, 5200),
        tau: draw(g, 0.002, 0.007),
        force: draw(g, 0.3, 1),
      }))
      // a disc with three small blades at 2,700 turns, and the geared wheels
      const out = motor(c, 45, 7, 0.5, 0.05)
      add(out, c.tone(135, [1, 0.6, 0.45, 0.2, 0.15]), 0.5)
      add(out, chopped(c, 135, c.hiss('band', 1700, 0.6), 260), 0.42)
      const wheels = c.tone((t) => 392 * (1 + 0.006 * Math.sin(Math.PI * t)), [1, 0.4, 0.25, 0.1])
      add(out, wheels, 0.2)
      for (const { at, f, tau, force } of snips)
        c.put(out, unit(c.burst(f, 1, 0.0008, tau)), at, 0.75 * force)
      return out
    },
  ),
  sound(
    'tattoo-machine-loop',
    'machines',
    'Tattoo machine',
    4,
    'buzz, needle, ink, coil, studio',
    (c) => {
      // the armature strikes the contact screw at every beat; the skin slows it a little
      const skin = (t: number) => ramp(t, 0.7, 0.85) * (1 - ramp(t, 3.1, 3.3))
      const beat = (t: number) => 126 - 11 * skin(t)
      const pulses = c.train(beat, [1, 0.88], 0.08, 0.03)
      const out = unit(
        c.peaks(
          pulses,
          [
            [360, 2, 0.7],
            [820, 4, 0.9],
            [1750, 5, 1],
            [3100, 6, 0.8],
            [4900, 5, 0.4],
          ],
          0.25,
        ),
      )
      add(out, c.tone(beat, [1, 0.8, 0.6, 0.5, 0.35, 0.3, 0.2, 0.15]), 0.6)
      // the needle bar rattles in its tube
      const loose = c.peaks(
        c.train((t) => 2 * beat(t), [1, 0.2, 0.6, 0.1, 0.8], 0.6, 0.35),
        [
          [2600, 9, 1],
          [4200, 10, 0.8],
        ],
      )
      add(
        out,
        c.shape(unit(loose), (t) => 1 - 0.35 * skin(t)),
        0.24,
      )
      return punch(
        c.shape(out, (t) => 1 - 0.12 * skin(t)),
        2.8,
      )
    },
  ),
  sound(
    'hair-clippers-loop',
    'machines',
    'Hair clippers',
    4,
    'barber, haircut, buzz, razor, trimmer, salon',
    (c) => {
      const g = fork(c.rng)
      const hairs = Array.from({ length: 260 }, () => ({
        at: draw(g, 0, 4),
        f: draw(g, 3200, 7500),
        tau: draw(g, 0.0008, 0.002),
        force: draw(g, 0.2, 1),
      }))
      // a magnet swings the blade on the mains' beat inside a plastic body
      const swing = c.tone(100, [1, 0.75, 0.6, 0.5, 0.42, 0.3, 0.26, 0.2, 0.16, 0.13, 0.1, 0.08])
      const out = add(
        unit(swing),
        unit(
          c.peaks(swing, [
            [310, 3, 1],
            [690, 4, 0.8],
          ]),
        ),
        0.6,
      )
      add(out, chopped(c, 200, c.hiss('band', 3400, 0.7), 300), 0.26)
      for (const { at, f, tau, force } of hairs)
        c.put(out, unit(c.burst(f, 1.2, 0.0003, tau)), at, 0.8 * force)
      return out
    },
  ),
  sound(
    'small-rover-motor-loop',
    'machines',
    'Small geared motor',
    4,
    'rover, robot, toy, gears, whirr, electric',
    (c) => {
      const pace = (t: number) =>
        1 + 0.008 * Math.sin(Math.PI * t) + 0.004 * Math.sin(3 * Math.PI * t)
      // three stages of small plastic gears, each slower than the one before
      const out = c.tone((t) => 710 * pace(t), [1, 0.45, 0.2, 0.1]).map((v) => v * 0.55)
      add(
        out,
        c.tone((t) => 71 * pace(t), [1, 0.7, 0.5, 0.4, 0.2]),
        0.5,
      )
      const teeth = c.peaks(
        c.train((t) => 178 * pace(t), [1, 0.75, 0.9, 0.7, 0.85], 0.18, 0.08),
        [
          [460, 3, 1],
          [1250, 5, 1],
          [2700, 6, 0.6],
        ],
      )
      add(out, unit(teeth), 0.7)
      add(out, chopped(c, 11.5, c.hiss('band', 2300, 0.6), 60), 0.13)
      return c.shape(punch(out, 2.4), (t) => 1 + 0.1 * Math.sin(2 * Math.PI * 11.5 * t))
    },
  ),
  sound(
    'freight-lift-up',
    'machines',
    'Freight lift going up',
    1.6,
    'elevator, warehouse, winch, cage, start, goods',
    (c) => {
      const g = fork(c.rng)
      const pace = (t: number) => 0.3 + 0.7 * ramp(t, 0.09, 0.75)
      const on = (t: number) => ramp(t, 0.07, 0.16) * (1 - ramp(t, 1.42, 1.6))
      // the mains hum loudest while the winch gathers way
      const out = c.shape(
        c.tone(100, [1, 0.8, 0.45, 0.4, 0.2]),
        (t) => 1.25 - 0.5 * ramp(t, 0.1, 0.8),
      )
      add(
        out,
        c.tone((t) => 318 * pace(t), [1, 0.6, 0.35, 0.2]),
        0.6,
      )
      const gears = c.peaks(
        c.train((t) => 53 * pace(t), [1, 0.7, 0.9], 0.3, 0.15),
        [
          [190, 3, 1],
          [520, 4, 0.8],
          [1200, 4, 0.4],
        ],
      )
      add(out, unit(gears), 0.6)
      add(out, times(c.hiss('low', 150), unsteady(c, 9, 0.3)), 0.35)
      c.shape(out, on)
      const relay: Mode[] = [
        [340, 0.8, 0.014],
        [910, 0.9, 0.012],
        [2150, 0.6, 0.008],
      ]
      c.put(out, c.strike(relay, 2400, 1, 0.004), 0.008, 3)
      c.put(out, c.strike(relay, 1900, 0.7, 0.004), 0.034, 1.4)
      // the cage takes the load, then its bars go on shaking
      const cage: Mode[] = [
        [84, 1.2, 0.07],
        [207, 0.8, 0.05],
        [415, 0.4, 0.04],
      ]
      c.put(out, c.strike(cage, 600, 0.7, 0.012), 0.13, 2)
      for (let at = 0.16; at < 1.45; at += draw(g, 0.05, 0.14))
        c.put(out, buckle(c, g, draw(g, 520, 900), 0.03, 0.4), at, draw(g, 0.15, 0.6))
      return c.room(punch(out, 2), 0.9, 0.3, 2400)
    },
  ),
  sound(
    'split-flap-run',
    'machines',
    'Split-flap board',
    0.8,
    'departure board, flip, station, airport, letters, flaps',
    (c) => {
      const g = fork(c.rng)
      const out = c.silence()
      const drops = [0.006, 0.086, 0.168, 0.25, 0.334, 0.422, 0.545, 0.69]
      for (const [k, at] of drops.entries()) {
        // a few letters of the row fall together, never quite; the last ones alone
        const letters = k < 6 ? 4 : 2
        for (let j = 0; j < letters; j++) {
          const f = draw(g, 880, 1240)
          const flap: Mode[] = [
            [f, 0.8, 0.007],
            [f * 1.83, 0.7, 0.005],
            [f * 3.3, 0.45, 0.003],
            [f * 0.41, 0.5, 0.009],
          ]
          const late = j ? draw(g, 0.003, 0.02) : 0
          c.put(
            out,
            c.strike(flap, 3300, 0.9, 0.0025),
            at + late,
            (j ? 0.55 : 1) * draw(g, 0.85, 1.1),
          )
        }
        // the card swishes round before it lands
        if (k > 0) {
          const p = c.part(0.045)
          c.put(out, p.shape(p.hiss('band', 2600, 0.8), swell(0.045, 1.6)), at - 0.045, 0.09)
        }
      }
      return c.room(punch(out, 3), 0.3, 0.18)
    },
  ),
  sound(
    'cans-crushed',
    'machines',
    'Cans crushed',
    1.2,
    'recycling, press, tin, metal, scrap, crunch',
    (c) => {
      const g = fork(c.rng)
      const out = c.silence()
      // the valve opens and the oil pushes
      c.put(out, clack(c, 420, 0.018), 0.006, 1.6)
      const oil = c.tone(
        line([0, 118], [0.25, 152], [0.8, 128], [1.1, 104]),
        [1, 0.8, 0.6, 0.5, 0.3, 0.25, 0.15],
      )
      add(out, c.shape(oil, line([0, 0], [0.03, 1], [0.85, 0.9], [1.1, 0])), 0.3)
      // walls snap in, many at once in the middle, then only the hard lump gives
      for (let k = 0; k < 95; k++) {
        const u = g.next()
        const at = 0.05 + 0.92 * (0.55 * u + 0.45 * u ** 2)
        const tight = at / 0.97
        const f = draw(g, 420, 1500) * (1 - 0.35 * tight)
        const can = buckle(c, g, f, draw(g, 0.012, 0.03) * (1 - 0.5 * tight), 1)
        c.put(out, can, at, draw(g, 0.5, 1) ** 2 * 3 * (0.45 + 0.55 * Math.sin(Math.PI * tight)))
      }
      // the heap as a whole sinks in jerks
      for (const [at, force] of [
        [0.09, 1.2],
        [0.27, 1.8],
        [0.42, 1.6],
        [0.61, 1.9],
        [0.83, 1.4],
      ] as const)
        c.put(
          out,
          puff(
            c,
            [
              [230, 2, 1],
              [620, 2, 0.9],
              [1500, 2, 0.8],
            ],
            0.004,
            0.028,
          ),
          at,
          force,
        )
      return c.room(punch(out, 3.2), 0.35, 0.2)
    },
  ),
  sound(
    'sheet-steel-crushed',
    'machines',
    'Sheet steel crushed',
    0.6,
    'metal, press, scrap, crush, crumple, car',
    (c) => {
      const g = fork(c.rng)
      const out = c.silence()
      const blow: Mode[] = [
        [61, 1.5, 0.05],
        [118, 1.3, 0.045],
        [214, 1.1, 0.05],
        [347, 0.8, 0.04],
        [560, 0.6, 0.03],
      ]
      c.put(out, c.strike(blow, 700, 1.2, 0.012), 0.004, 2.4)
      // the sheet folds: big slow snaps at first, small ones as the lump closes
      for (let k = 0; k < 26; k++) {
        const at = 0.006 + 0.36 * (k / 26) ** 1.15 + draw(g, 0, 0.012)
        const late = at / 0.38
        const f = draw(g, 210, 620) * (1 + 0.5 * late)
        c.put(
          out,
          buckle(c, g, f, draw(g, 0.02, 0.045), 0.8),
          at,
          draw(g, 0.6, 1.3) * 1.7 * (1 - 0.65 * late),
        )
      }
      // the folds groan against each other
      const groan = c.peaks(c.train(line([0.05, 165], [0.45, 88]), [1, 0.6, 0.8], 0.4, 0.25), [
        [390, 8, 1],
        [870, 10, 1],
        [1720, 10, 0.7],
      ])
      add(out, c.shape(unit(groan), line([0.04, 0], [0.12, 1], [0.3, 0.6], [0.5, 0])), 0.65)
      return c.room(punch(out, 3), 0.4, 0.2)
    },
  ),
  sound(
    'turntable-ladder-extends',
    'machines',
    'Fire ladder extending',
    0.9,
    'fire engine, hydraulic, rungs, metal, rescue, slide',
    (c) => {
      const g = fork(c.rng)
      const pace = line([0, 0.6], [0.18, 1], [0.75, 1], [0.9, 0.85])
      const on = line([0, 0], [0.02, 0.8], [0.1, 1], [0.76, 1], [0.88, 0])
      // the oil pump's pistons whine
      const out = unit(c.tone((t) => 285 * pace(t), [1, 0.8, 0.6, 0.45, 0.3, 0.2, 0.12]))
      add(
        out,
        c.tone((t) => 47 * pace(t), [0.6, 1, 0.5]),
        0.35,
      )
      const rollers = c.peaks(
        c.train((t) => 74 * pace(t), [1, 0.6, 0.8, 0.5], 0.4, 0.3),
        [
          [520, 5, 1],
          [1350, 7, 0.9],
          [2900, 7, 0.5],
        ],
      )
      add(out, unit(rollers), 0.55)
      c.shape(out, on)
      // a rung runs past the rollers eleven times a second
      for (let k = 0; k < 9; k++) {
        const at = 0.014 + k / 11 + draw(g, 0, 0.007)
        const rung: Mode[] = [
          [690, 0.7, 0.035],
          [1720, 0.8, 0.03],
          [3180, 0.5, 0.018],
          [4900, 0.25, 0.01],
        ]
        const force = draw(g, 1.7, 2.3) * (k > 7 ? 0.6 : 1)
        c.put(out, c.strike(rung, 2800, 0.6), at, force)
        c.put(out, c.strike(rung, 2800, 0.5), at + 0.026, force * 0.45)
      }
      return c.room(punch(out, 2.4), 0.4, 0.15)
    },
  ),
  sound(
    'hand-pump-stroke',
    'objects',
    'Hand pump stroke',
    1.1,
    'vacuum pump, laboratory, piston, air, lever, valve',
    (c) => {
      const speed = (t: number) => Math.sin(Math.PI * Math.min(1, t / 0.86)) ** 0.8
      // dry leather on brass
      const leather = times(
        c.hiss('band', (t) => 620 + 380 * speed(t), 0.8),
        unsteady(c, 48, 0.5),
      )
      const barrel = c.peaks(
        leather,
        [
          [430, 4, 1],
          [1150, 4, 0.8],
        ],
        0.5,
      )
      const out = c.shape(unit(barrel), speed)
      // air is drawn through the narrow valve
      const draught = c.hiss('band', (t) => 3000 + 900 * speed(t), 1.1)
      add(
        out,
        c.shape(draught, (t) => speed(t) ** 1.5),
        0.42,
      )
      c.put(out, creak(c, 0.3, line([0, 38], [0.3, 62]), 640), 0.03, 0.22)
      c.put(out, clack(c, 520, 0.014, 0.6), 0.008, 1.4)
      // the flap claps on its seat
      const seat: Mode[] = [
        [265, 1.1, 0.022],
        [690, 0.9, 0.018],
        [1580, 0.6, 0.012],
        [3150, 0.3, 0.008],
      ]
      c.put(out, c.strike(seat, 1700, 1, 0.005), 0.875, 3.2)
      return c.room(press(out, 0.7), 0.35, 0.2)
    },
  ),
]
