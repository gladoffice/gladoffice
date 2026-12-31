// SPDX-License-Identifier: Apache-2.0
/** Vehicles of the films: on the road, on rails, on water and in the air. */
import { hit, lowpass, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { between as draw, fork, line, ramp, type Mode } from './kit'
import {
  CAR,
  between,
  clack,
  creak,
  drip,
  engine,
  motor,
  press,
  punch,
  sound,
  times,
  unit,
} from './machines-kit'
import { DIESEL, add, cabin, chopped, puff, unsteady } from './film-machines-kit'

export const vehicles: Sfx1Module[] = [
  sound(
    'gears-grind',
    'vehicles',
    'Gears grinding',
    0.7,
    'gearbox, clutch, car, crunch, driver, metal',
    (c) => {
      // the sleeve's teeth skip over the gear's, unevenly, slower as the shaft is dragged down
      const skip = c.train(line([0, 236], [0.5, 148]), [1, 0.5, 0.8, 0.35, 0.95, 0.6], 0.6, 0.3)
      const teeth = c.peaks(skip, [
        [540, 7, 0.8],
        [980, 9, 1],
        [1630, 11, 1.1],
        [2480, 11, 1],
        [3700, 9, 0.7],
      ])
      // once a turn of the shaft they sit deeper
      const turn = c.tone(line([0, 25], [0.5, 17])).map((v) => 0.75 + 0.35 * v)
      const out = times(unit(teeth), turn)
      add(out, unit(times(c.hiss('band', 1900, 0.8), lowpass(skip, c.sr, 400))), 0.4)
      c.shape(out, line([0, 0], [0.012, 1], [0.2, 0.8], [0.26, 1], [0.5, 0.9], [0.56, 0]))
      add(out, c.shape(engine(c, 27, CAR), between(-1, 0.7, 0.1)), 0.22)
      return cabin(c, punch(out, 2.5), 3600)
    },
  ),
  sound(
    'engine-stalls',
    'vehicles',
    'Engine stalling',
    1.2,
    'car, stall, judder, clutch, learner, driver',
    (c) => {
      // three lurches on the springs, each with fewer beats of the engine in it, then a last cough
      const lurch = (t: number) =>
        0.9 + 1.4 * Math.max(0, Math.sin((2 * Math.PI * (t + 0.03)) / 0.27)) ** 0.7
      const life = line([0, 1], [0.7, 0.9], [0.86, 0])
      const run = engine(c, line([0, 27], [0.3, 19], [0.55, 14], [0.85, 9]), {
        ...CAR,
        rough: 0.25,
        soft: 480,
        clatter: 0.2,
      })
      const out = c.shape(run, (t) => lurch(t) * life(t))
      const shell: Mode[] = [
        [47, 1.3, 0.05],
        [88, 1.1, 0.045],
        [163, 0.9, 0.035],
        [310, 0.6, 0.022],
        [640, 0.35, 0.012],
      ]
      for (const [at, force] of [
        [0.012, 1.3],
        [0.29, 1.8],
        [0.56, 2],
        [0.83, 1.4],
      ] as const) {
        c.put(out, c.strike(shell, 500, 0.6, 0.012), at, force)
        c.put(out, clack(c, 1250, 0.007, 0.5), at + 0.018, force * 0.22)
      }
      const cough = puff(
        c,
        [
          [130, 2, 1],
          [330, 2, 0.9],
          [760, 2, 0.5],
        ],
        0.012,
        0.035,
      )
      c.put(out, cough, 0.93, 1.3)
      return cabin(c, press(out, 0.8), 2200)
    },
  ),
  sound(
    'starter-no-start',
    'vehicles',
    'Car not starting',
    2.1,
    'starter motor, engine, cold, frozen, winter, battery',
    (c) => {
      // stiff cold oil: the starter labours over three compressions, rests, and over two more
      const heaves = [0.02, 0.38, 0.74, 1.3, 1.66]
      const phase = (t: number) =>
        Math.min(1, (t - heaves.reduce((at, h) => (t >= h ? h : at), 0)) / 0.35)
      // slowest just before the piston passes the top
      const pace = (t: number) => 1 - 0.38 * Math.sin(Math.PI * phase(t) ** 1.6) ** 2
      const first = between(0.01, 1.1, 0.025)
      const second = between(1.29, 2.03, 0.025)
      const teeth = c.peaks(
        c.train((t) => 132 * pace(t), [1, 0.7], 0.35, 0.15),
        [
          [420, 3, 1],
          [1150, 4, 0.9],
          [2300, 4, 0.5],
        ],
      )
      const out = unit(c.tone((t) => 395 * pace(t), [1, 0.7, 0.55, 0.3, 0.2, 0.12]))
      add(out, unit(teeth), 0.9)
      add(out, c.hiss('band', 1000, 0.6), 0.25)
      c.shape(
        out,
        (t) => (first(t) + second(t)) * (0.25 + 0.5 * Math.sin(Math.PI * phase(t) ** 1.3)),
      )
      const block: Mode[] = [
        [52, 1.2, 0.05],
        [97, 1, 0.04],
        [205, 0.8, 0.03],
        [430, 0.4, 0.015],
      ]
      for (const [k, at] of heaves.entries()) {
        // the compression lets go and the charge half burns
        const cough = puff(
          c,
          [
            [150, 2, 1],
            [380, 2, 1],
            [850, 2, 0.6],
          ],
          0.015,
          0.03,
        )
        c.put(out, c.strike(block, 420, 0.5, 0.01), at + 0.24, 1.5)
        c.put(out, cough, at + 0.26, k === 1 || k === 4 ? 2.2 : 1.7)
      }
      c.put(out, clack(c, 620, 0.012), 0.008, 0.9)
      c.put(out, clack(c, 620, 0.012), 1.285, 0.8)
      return cabin(c, press(out, 0.6), 2200)
    },
  ),
  sound(
    'windscreen-wiper-sweep',
    'vehicles',
    'Windscreen wiper',
    0.75,
    'wipers, car, rain, ice, winter, rubber',
    (c) => {
      // the blade's speed follows the crank; on the icy glass the rubber sticks and slips
      const speed = (t: number) => Math.sin(Math.PI * Math.min(1, t / 0.64)) ** 0.7
      const slip = lowpass(
        c.train((t) => 28 + 34 * speed(t), [1, 0.5, 0.8], 0.5, 0.35),
        c.sr,
        90,
      )
      const drag = times(
        c.hiss('low', 5000),
        slip.map((v) => 0.15 + 2.6 * v),
      )
      const rubber = c.peaks(drag, [
        [380, 2.5, 1],
        [860, 2.5, 1],
        [1900, 2, 0.45],
      ])
      const out = c.shape(unit(rubber), speed)
      // slush pushed along
      add(
        out,
        c.shape(
          c.hiss('band', (t) => 1500 + 900 * speed(t), 0.7),
          speed,
        ),
        0.3,
      )
      const hum = motor(c, (t) => 44 + 5 * speed(t), 9, 0.4, 0.05)
      add(out, c.shape(hum, between(-1, 0.75, 0.06)), 0.22)
      const arm: Mode[] = [
        [92, 1.2, 0.03],
        [215, 1, 0.024],
        [510, 0.5, 0.012],
      ]
      c.put(out, c.strike(arm, 420, 0.5, 0.006), 0.008, 0.9)
      c.put(out, c.strike(arm, 420, 0.5, 0.006), 0.645, 0.95)
      return cabin(c, punch(out, 3), 2400)
    },
  ),
  sound(
    'car-wash-brush',
    'vehicles',
    'Car wash brush',
    1.2,
    'car wash, brush, water, clean, inside',
    (c) => {
      const g = fork(c.rng)
      const near = swell(1.18, 0.9)
      const out = c.silence()
      // wet strips slap the glass one after another as the brush turns, in running water
      for (let at = 0.02; at < 1.1; at += draw(g, 0.045, 0.075)) {
        const f = draw(g, 190, 430)
        const slap = puff(
          c,
          [
            [f, 2, 1],
            [f * 2.6, 2, 0.7],
            [f * 5.5, 1.5, 0.3],
          ],
          0.003,
          draw(g, 0.01, 0.02),
        )
        c.put(out, slap, at, draw(g, 1.4, 2.4) * (0.12 + near(at)))
      }
      const water = times(c.hiss('band', 750, 0.4), unsteady(c, 14, 0.35))
      add(
        out,
        c.shape(water, (t) => 0.05 + 0.24 * near(t)),
      )
      add(
        out,
        c.shape(c.hiss('low', 130), (t) => 0.05 + 0.25 * near(t)),
      )
      for (let k = 0; k < 40; k++) {
        const at = draw(g, 0.1, 1.1)
        const drop = drip(c, draw(g, 700, 1900), draw(g, 0.004, 0.01))
        c.put(out, drop, at, draw(g, 0.1, 0.4) * near(at))
      }
      return cabin(c, punch(out, 1.6), 1700)
    },
  ),
  sound(
    'lorry-drive-loop',
    'vehicles',
    'Lorry driving',
    4,
    'truck, diesel, engine, street, traffic',
    (c) => {
      const out = engine(c, 58, DIESEL)
      // the axle's gears and eight tyres
      add(out, c.tone(232, [1, 0.3, 0.2]), 0.12)
      add(out, times(c.hiss('band', 780, 0.6), unsteady(c, 3, 0.12)), 0.2)
      return lowpass(add(out, c.hiss('low', 170), 0.16), c.sr, 4500)
    },
  ),
  sound(
    'lorry-drives-off',
    'vehicles',
    'Lorry driving off',
    2.5,
    'truck, diesel, engine, leave, departure, van',
    (c) => {
      const fire = line(
        [0, 30],
        [0.12, 32],
        [0.95, 78],
        [1.06, 74],
        [1.24, 46],
        [1.34, 47],
        [2.5, 72],
      )
      // full load, the clutch between the gears, load again
      const load = line(
        [0, 0.6],
        [0.18, 1],
        [0.95, 1.1],
        [1.04, 0.45],
        [1.27, 0.45],
        [1.36, 1],
        [2.5, 1],
      )
      const away = (t: number) => 1 / (1 + (0.62 * t) ** 2.4)
      const out = engine(c, fire, { ...DIESEL, pattern: [1, 0.82, 0.93, 0.78] })
      add(
        out,
        c.tone((t) => 21 * fire(t), [1, 0.2]),
        0.035,
      )
      c.shape(out, load)
      add(
        out,
        c.shape(c.hiss('band', 800, 0.6), (t) => ramp(t, 0.1, 2)),
        0.22,
      )
      const gone = c.filter(out, 'low', (t) => 600 + 9000 * away(t))
      return c.room(
        c.shape(gone, (t) => away(t) * (1 - ramp(t, 2.1, 2.5))),
        0.6,
        0.18,
      )
    },
  ),
  sound(
    'forklift-drive',
    'vehicles',
    'Forklift',
    1.7,
    'electric, warehouse, truck, pallet, motor, stop',
    (c) => {
      const g = fork(c.rng)
      const pace = line([0, 0.82], [0.5, 1], [1.12, 1], [1.42, 0.04])
      const near = line([0, 0.35], [1.1, 1], [1.4, 0.9], [1.46, 0])
      const out = motor(c, (t) => 96 * pace(t) + 3, 8, 0.7, 0.1)
      // the controller's own tone under load
      add(
        out,
        c.tone((t) => 1540 * (0.35 + 0.65 * pace(t)), [1, 0.3]),
        0.16,
      )
      const wheels = c.peaks(
        c.hiss('low', 1500),
        [
          [120, 1.5, 1.2],
          [340, 1.5, 0.8],
        ],
        0.25,
      )
      add(out, c.shape(times(unit(wheels), unsteady(c, 22, 0.35)), pace), 0.75)
      c.shape(out, near)
      const steel = (f: number): Mode[] => [
        [f, 0.7, 0.03],
        [f * 2.76, 0.6, 0.022],
        [f * 5.4, 0.35, 0.012],
        [f * 1.61, 0.4, 0.02],
      ]
      for (let at = 0.015; at < 1.3; at += draw(g, 0.045, 0.11)) {
        const f = g.next() < 0.5 ? 385 : 440
        c.put(out, c.strike(steel(f), 2400, 0.7), at, draw(g, 1.6, 4) * near(at))
      }
      // stopped short: the tyres bite, the forks swing against their stop
      const chirp = c.tone(line([1.2, 880], [1.44, 640]), [1, 0.6, 0.4, 0.2])
      add(out, c.shape(chirp, between(1.24, 1.44, 0.05)), 0.3)
      c.put(out, c.strike(steel(362), 1500, 0.9, 0.006), 1.44, 4.5)
      c.put(out, c.strike(steel(410), 1800, 0.7, 0.005), 1.53, 2)
      return c.room(punch(out, 2.4), 0.9, 0.28)
    },
  ),
  sound(
    'steam-whistle',
    'vehicles',
    'Steam whistle',
    1.2,
    'locomotive, train, railway, toot, signal',
    (c) => {
      // the pitch climbs as the steam comes up and sags as it is shut off
      const steam = line(
        [0, 0],
        [0.02, 0.2],
        [0.09, 0.9],
        [0.14, 1],
        [0.78, 1],
        [0.92, 0.12],
        [1.15, 0],
      )
      const lift = (t: number) => 0.9 + 0.1 * steam(t) ** 0.5
      const sway = unsteady(c, 14, 0.006)
      const out = c.silence()
      for (const [f, g] of [
        [716, 1],
        [902, 0.8],
      ] as const) {
        const pitch = (t: number) =>
          f * lift(t) * sway[Math.min(sway.length - 1, Math.round(t * c.sr))]!
        add(out, unit(c.tone(pitch, [1, 0.3, 0.42, 0.14, 0.17, 0.06])), g)
        // the edge's own rough breath round the note
        add(
          out,
          c.hiss('band', (t) => f * lift(t), 9),
          0.45 * g,
        )
        add(
          out,
          c.hiss('band', (t) => 3 * f * lift(t), 9),
          0.16 * g,
        )
      }
      c.shape(out, (t) => steam(t) ** 1.6)
      const breath = line([0, 0], [0.012, 0.85], [0.1, 0.5], [0.76, 0.42], [0.84, 0.7], [1.1, 0])
      add(out, c.shape(c.hiss('band', 3600, 0.5), breath), 0.55)
      return c.room(lowpass(out, c.sr, 5200), 1.1, 0.3, 2200)
    },
  ),
  sound(
    'tram-pass',
    'vehicles',
    'Tram passing',
    3.5,
    'streetcar, rails, city, electric, street',
    (c) => {
      const near = (t: number) => swell(3.5, 0.95)(t) ** 0.8
      const shift = (t: number) => 1 - 0.022 * Math.tanh((t - 1.75) / 0.7)
      // motor and gears hum; steel rolls on steel, a little uneven with every turn of a wheel
      const out = unit(c.tone((t) => 104 * shift(t), [0.8, 1, 0.55, 0.5, 0.2, 0.25]))
      add(
        out,
        c.tone((t) => 588 * shift(t), [1, 0.35, 0.12]),
        0.42,
      )
      const roll = c.peaks(
        c.hiss('low', 3500),
        [
          [310, 1.6, 1],
          [820, 1.8, 1],
          [1650, 3, 0.7],
        ],
        0.15,
      )
      const wheel = c.tone(4.6, [0.22, 0.1]).map((v) => 1 + v)
      add(out, times(unit(roll), wheel), 0.95)
      add(
        out,
        c.shape(
          c.tone((t) => 2130 * shift(t)),
          near,
        ),
        0.05,
      )
      c.shape(out, (t) => 0.03 + near(t))
      return c.room(
        c.filter(out, 'low', (t) => 900 + 2300 * near(t)),
        1,
        0.4,
        1600,
      )
    },
  ),
  sound(
    'small-propeller-plane-loop',
    'vehicles',
    'Propeller plane',
    4,
    'airplane, aircraft, flying, engine, aeroplane',
    (c) => {
      // two blades and four cylinders beat together; every second beat is a little weaker
      const out = engine(c, 66, {
        pattern: [1, 0.62, 0.9, 0.58],
        rough: 0.06,
        soft: 420,
        body: [
          [66, 2, 0.8],
          [135, 2.5, 1],
          [290, 2.5, 1.3],
          [610, 2.5, 1.4],
          [1200, 2, 1],
        ],
        air: 0.25,
        clatter: 0.05,
      })
      add(out, c.tone(66, [0.6, 1, 0.9, 0.75, 0.6, 0.45, 0.35, 0.28, 0.2, 0.15, 0.1]), 0.32)
      add(out, chopped(c, 66, c.hiss('band', 1100, 0.5), 90), 0.22)
      return c.shape(
        punch(out, 2),
        (t) => 1 + 0.12 * Math.sin(Math.PI * t) + 0.06 * Math.sin(2.5 * Math.PI * t),
      )
    },
  ),
  sound(
    'narrowboat-engine-loop',
    'vehicles',
    'Narrowboat engine',
    4,
    'canal, barge, diesel, boat, slow, river',
    (c) => {
      const g = fork(c.rng)
      const beats = Array.from({ length: 12 }, (_, k) => ({
        at: k / 3 + 0.03 + draw(g, 0, 0.008),
        force: (k % 2 ? 0.82 : 1) * draw(g, 0.92, 1.05),
      }))
      const drops = Array.from({ length: 90 }, () => ({
        at: draw(g, 0, 4),
        f: draw(g, 320, 1050),
        tau: draw(g, 0.008, 0.025),
        force: draw(g, 0.03, 0.14),
      }))
      const out = c.hiss('band', 620, 0.5).map((v) => v * 0.06)
      add(
        out,
        c.shape(c.hiss('band', 1500, 0.6), (t) => 0.6 + 0.3 * Math.sin(Math.PI * t)),
        0.02,
      )
      for (const { at, force } of beats) {
        // a tall exhaust pipe over one big slow cylinder
        const pipe: Mode[] = [
          [118, 1, 0.045],
          [236, 0.85, 0.035],
          [356, 0.5, 0.024],
          [590, 0.25, 0.014],
        ]
        const p = c.part(0.4)
        const pop = p.shape(
          p.tone((t) => 150 + 70 * Math.exp(-t / 0.02), [1, 0.5, 0.25]),
          hit(0.006, 0.035),
        )
        const gas = puff(
          c,
          [
            [250, 2, 1],
            [600, 2, 0.6],
          ],
          0.008,
          0.03,
        )
        c.put(out, c.strike(pipe, 300, 0.3, 0.012), at, force)
        c.put(out, pop, at, 0.6 * force)
        c.put(out, gas, at, 0.45 * force)
        // the pushrods tick between the beats
        c.put(out, clack(c, 760, 0.01, 0.4), at + 0.17, 0.07)
      }
      for (const { at, f, tau, force } of drops) c.put(out, drip(c, f, tau), at, force)
      return c.room(punch(out, 2.2), 0.5, 0.15)
    },
    1.3,
  ),
  sound(
    'outboard-boat-loop',
    'vehicles',
    'Motorboat',
    4,
    'outboard, motor boat, lake, hire boat, water',
    (c) => {
      const g = fork(c.rng)
      const drops = Array.from({ length: 150 }, () => ({
        at: draw(g, 0, 4),
        f: draw(g, 380, 1700),
        tau: draw(g, 0.006, 0.02),
        force: draw(g, 0.1, 0.45),
      }))
      // the exhaust leaves under water: only its low beat and the cowl's hum are left
      const twin = { ...CAR, pattern: [1, 0.85], rough: 0.08, soft: 300, clatter: 0.06 }
      const out = lowpass(engine(c, 46, twin), c.sr, 900)
      add(out, c.tone(184, [1, 0.45, 0.3, 0.12]), 0.3)
      const lap = (t: number) =>
        0.75 + 0.25 * Math.sin(2 * Math.PI * t) * Math.sin((Math.PI * t) / 2)
      add(out, c.shape(times(c.hiss('band', 900, 0.5), unsteady(c, 7, 0.3)), lap), 0.36)
      add(out, c.shape(c.hiss('band', 2600, 0.7), lap), 0.12)
      for (const { at, f, tau, force } of drops) c.put(out, drip(c, f, tau), at, force)
      return out
    },
  ),
  sound(
    'cable-car-loop',
    'vehicles',
    'Cable car',
    6,
    'gondola, ropeway, mountain, ski lift, cabin',
    (c) => {
      // the rope's strands purr under the rubber-lined rollers
      const strands = lowpass(c.train(37, [1, 0.7, 0.85, 0.6], 0.15, 0.06), c.sr, 900)
      const purr = c.peaks(strands, [
        [155, 2.5, 1],
        [370, 3, 1],
        [820, 3, 0.6],
      ])
      const sway = (t: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 3)
      const out = c.shape(unit(purr), (t) => 0.75 + 0.25 * sway(t))
      add(out, c.tone(98, [0.8, 1, 0.5, 0.3, 0.15]), 0.5)
      const wind = c.hiss('band', (t) => 480 + 160 * sway(t), 0.7)
      add(
        out,
        c.shape(wind, (t) => 0.7 + 0.4 * sway(t)),
        0.22,
      )
      // the hanger gives a little at each end of the sway
      for (const [at, f] of [
        [0.35, 470],
        [1.9, 410],
        [3.4, 455],
        [4.85, 425],
      ] as const)
        c.put(out, creak(c, 0.42, line([0, 46], [0.2, 74], [0.42, 50]), f), at, 0.4)
      return punch(out, 2.2)
    },
  ),
  sound(
    'balloon-burner',
    'vehicles',
    'Balloon burner',
    0.7,
    'hot air balloon, gas, flame, fire, roar, blast',
    (c) => {
      // the flame rushes and flutters in its own draught
      const roar = c.peaks(
        c.hiss('low', 1500),
        [
          [95, 1.2, 1.2],
          [230, 1.3, 1.3],
          [560, 1.2, 0.8],
        ],
        0.3,
      )
      const out = times(unit(roar), unsteady(c, 38, 0.3))
      add(out, times(c.hiss('band', 1500, 0.5), unsteady(c, 90, 0.25)), 0.5)
      add(out, c.hiss('band', 4600, 0.6), 0.3)
      c.shape(out, line([0, 0], [0.018, 1.15], [0.08, 1], [0.54, 1], [0.6, 0.12], [0.68, 0]))
      c.put(out, clack(c, 1450, 0.008), 0.004, 1.3)
      return press(out, 0.55)
    },
  ),
]
