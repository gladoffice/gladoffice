// SPDX-License-Identifier: Apache-2.0
/** Vehicles on the road, on rails, on water and in the air. Horns and sirens are generic: no official signal. */
import { hit, lowpass, svf, swell, mix } from '../dsp'
import type { Sfx1Module as Sfx2Sound } from '../sfx1/types'
import { line, type Mode } from './kit'
import {
  CAR,
  between,
  blare,
  clack,
  creak,
  drip,
  engine,
  press,
  punch,
  sound,
  times,
  unit,
  type Engine,
  type Peak,
} from './machines-kit'

export const vehicles: Sfx2Sound[] = [
  sound(
    'car-start',
    'vehicles',
    'Car start',
    'carstart',
    3.2,
    'engine, ignition, starter, vehicle',
    (c) => {
      // the starter drags at every compression, then the engine catches, races and settles
      const crank = (t: number) => 8.2 + 1.2 * t
      const drag = c.tone(crank)
      const gear = c.tone((t) => 520 + 60 * t + 45 * Math.sin(2 * Math.PI * 8.8 * t), [1, 0.5, 0.4])
      const starter = mix(unit(gear), c.hiss('band', 1300, 0.7), c.sr, 0, 0.7)
      const out = c.shape(
        times(
          starter,
          drag.map((v) => 0.6 + 0.4 * v),
        ),
        (t) => 0.4 * between(0.05, 1.02)(t),
      )
      const run = engine(c, line([0.9, 9], [1.05, 26], [1.4, 62], [1.75, 50], [2.5, 31]), CAR)
      mix(out, c.shape(run, line([0.93, 0], [1.05, 0.9], [1.4, 1.1], [2.4, 0.62])), c.sr)
      return c.put(out, clack(c, 380, 0.02), 0.01, 0.5)
    },
  ),
  sound(
    'car-idle-loop',
    'vehicles',
    'Car idling',
    'caridle',
    5,
    'engine, motor, vehicle, waiting',
    (c) => {
      const out = engine(c, 27, { ...CAR, rough: 0.14, soft: 210 })
      return mix(out, c.hiss('band', 700, 0.5), c.sr, 0, 0.07)
    },
  ),
  sound(
    'car-pass',
    'vehicles',
    'Car passing',
    'carpass',
    3.4,
    'drive by, road, traffic, vehicle',
    (c) =>
      c.pass(19, 5, 1.6, (s) => {
        const tyres = mix(s.hiss('band', 900, 0.7), s.hiss('low', 260), s.sr, 0, 0.5)
        return mix(tyres, engine(s, 82, CAR), s.sr, 0, 0.55)
      }),
  ),
  sound('car-horn', 'vehicles', 'Car horn', 'carhorn', 0.9, 'honk, beep, traffic, warning', (c) => {
    const body: Peak[] = [
      [1250, 3, 1],
      [2500, 3, 1.3],
      [3600, 4, 0.7],
    ]
    const start = (t: number) => 1 - 0.03 * Math.exp(-t / 0.015)
    const out = blare(c, (t) => 392 * start(t), 2600, body)
    mix(
      out,
      blare(c, (t) => 494 * start(t), 2600, body),
      c.sr,
      0,
      0.9,
    )
    return c.room(c.shape(out, line([0, 0], [0.018, 1], [0.6, 0.95], [0.64, 0])), 0.5, 0.25)
  }),
  sound(
    'car-brake-squeal',
    'vehicles',
    'Brake squeal',
    'carbrake',
    1.9,
    'tyres, skid, stop, screech',
    (c) => {
      // rubber slipping: a wavering pitch with near neighbours, over the scrubbing of the tread
      const sway = c.hiss('low', 9)
      const slip = (ratio: number, amps: number[]) =>
        c.tone(
          (t) =>
            ratio *
            (line([0, 930], [0.2, 1120], [1.1, 1020], [1.5, 760])(t) +
              22 * sway[Math.min(sway.length - 1, Math.round(t * c.sr))]!),
          amps,
        )
      const out = mix(slip(1, [1, 0.55, 0.4, 0.2]), slip(1.13, [0.6, 0.3, 0.15]), c.sr)
      const rough = c.hiss('low', 70).map((v) => 1 + 0.35 * v)
      const x = mix(unit(times(out, rough)), c.hiss('band', 1500, 0.6), c.sr, 0, 0.55)
      const end = c.shape(x, line([0, 0], [0.12, 0.8], [1, 1], [1.45, 0.8], [1.52, 0]))
      return c.room(end, 0.7, 0.4)
    },
  ),
  sound('car-door', 'vehicles', 'Car door', 'cardoor', 0.7, 'close, slam, shut, vehicle', (c) => {
    const out = c.silence()
    c.put(out, clack(c, 1150, 0.008), 0.01, 0.35)
    const panel: Mode[] = [
      [68, 1.3, 0.07],
      [112, 1, 0.055],
      [245, 1.1, 0.035],
      [187, 0.6, 0.04],
      [430, 0.8, 0.022],
      [760, 0.4, 0.014],
    ]
    c.put(out, c.strike(panel, 420, 0.9, 0.018), 0.045, 1)
    c.put(out, clack(c, 780, 0.012), 0.062, 0.4)
    return c.room(punch(out, 2), 0.35, 0.3, 1800)
  }),
  sound(
    'car-indicator-loop',
    'vehicles',
    'Car indicator',
    'indicatr',
    4,
    'turn signal, blinker, ticking, relay',
    (c) => {
      const out = unit(c.hiss('low', 420), 0.03)
      for (let k = 0; k < 6; k++) {
        const at = 0.05 + (k * 4) / 6
        c.put(out, clack(c, 1500, 0.012, 0.6), at, 0.9)
        c.put(out, clack(c, 1080, 0.016, 0.45), at + 0.34, 0.75)
      }
      return punch(out)
    },
  ),
  sound(
    'electric-car-loop',
    'vehicles',
    'Electric car',
    'ecar',
    6,
    'hum, motor, whine, quiet',
    (c) => {
      const drift = (t: number) => 1 + 0.006 * Math.sin((2 * Math.PI * t) / 6)
      const out = c.tone((t) => 172 * drift(t), [1, 0.5, 0.25, 0.1])
      mix(
        out,
        c.tone((t) => 516 * drift(t), [1, 0.2]),
        c.sr,
        0,
        0.45,
      )
      mix(
        out,
        c.tone(
          (t) => 1376 * drift(t),
          [1, 0.3],
          (t) => 0.8 + 0.2 * Math.sin(t * Math.PI),
        ),
        c.sr,
        0,
        0.22,
      )
      mix(
        out,
        c.tone((t) => 1390 * drift(t)),
        c.sr,
        0,
        0.12,
      )
      mix(out, c.hiss('band', 620, 0.5), c.sr, 0, 0.21)
      return mix(out, c.hiss('low', 140), c.sr, 0, 0.2)
    },
  ),
  sound(
    'motorbike-pass',
    'vehicles',
    'Motorbike passing',
    'motobike',
    3.2,
    'drive by, engine, speed, motorcycle',
    (c) =>
      c.pass(35, 6, 1.35, (s) => {
        // a twin fires unevenly: the odd beat at half the firing rate
        const twin: Engine = {
          pattern: [1, 0.45],
          rough: 0.12,
          soft: 1100,
          body: [
            [150, 2, 0.8],
            [340, 3, 1],
            [780, 3, 0.9],
            [1700, 2.5, 0.8],
            [2900, 2, 0.5],
          ],
          air: 0.4,
          clatter: 0.15,
        }
        const x = engine(s, 148, twin)
        return mix(x, s.hiss('band', 1100, 0.6), s.sr, 0, 0.12)
      }),
  ),
  sound(
    'bus-door',
    'vehicles',
    'Bus door',
    'busdoor',
    2.2,
    'pneumatic, hiss, open, air brake',
    (c) => {
      const air = mix(c.hiss('high', 3200), c.hiss('band', 1500, 0.8), c.sr, 0, 0.5)
      const out = c.shape(
        air,
        (t) =>
          0.8 * hit(0.012, 0.16)(Math.max(0, t - 0.02)) * between(0.02, 1.2, 0.004)(t) +
          0.35 * between(0.3, 1.25, 0.15)(t) +
          0.5 * hit(0.01, 0.13)(Math.max(0, t - 1.45)) * between(1.45, 2.2, 0.004)(t),
      )
      const slide = c.peaks(c.train(line([0.3, 20], [0.8, 46], [1.3, 24]), [1, 0.6], 0.5, 0.4), [
        [160, 4, 1],
        [520, 5, 0.6],
      ])
      mix(out, c.shape(unit(slide), between(0.3, 1.3, 0.12)), c.sr, 0, 0.35)
      const leaf: Mode[] = [
        [92, 1.2, 0.06],
        [171, 0.8, 0.05],
        [390, 0.4, 0.03],
      ]
      c.put(out, c.strike(leaf, 700, 0.8, 0.012), 1.3, 1.5)
      c.put(out, c.strike(leaf, 900, 0.8, 0.01), 1.36, 0.9)
      return c.room(out, 0.4, 0.2)
    },
  ),
  sound(
    'truck-reverse-loop',
    'vehicles',
    'Truck reversing',
    'truckrev',
    4,
    'beep, backing up, warning, lorry',
    (c) => {
      const on = (t: number) => between(0.03, 0.53, 0.008)(t % 1)
      const beep = c.tone(1210, [1, 0, 0.3, 0, 0.12], on)
      const diesel = engine(c, 22, {
        ...CAR,
        pattern: [1, 0.8, 0.9, 0.85, 0.95, 0.75],
        clatter: 0.4,
      })
      return mix(c.room(beep, 0.5, 0.2), unit(diesel), c.sr, 0, 0.13)
    },
    1.33,
  ),
  sound(
    'bicycle-bell',
    'vehicles',
    'Bicycle bell',
    'bikebell',
    1.9,
    'ring, bike, cycle, ding',
    (c) => {
      // the thumb lever spins the clappers: a run of strokes on one small dome, twice
      const out = c.silence()
      for (const [from, count] of [
        [0.01, 9],
        [0.5, 11],
      ] as const) {
        let at = from
        for (let k = 0; k < count; k++) {
          const dome: Mode[] = [
            [2240, 1, 0.3],
            [2252, 0.7, 0.34],
            [5210, 0.5, 0.12],
            [5236, 0.3, 0.14],
            [8900, 0.2, 0.05],
          ]
          c.put(out, c.strike(dome, 7000, 0.35, 0.002), at, c.rand(0.6, 1) * (1 - k * 0.03))
          at += c.rand(0.03, 0.036) + k * 0.0012
        }
      }
      return out
    },
  ),
  sound(
    'bicycle-freewheel-loop',
    'vehicles',
    'Bicycle freewheel',
    'freewhl',
    4,
    'coasting, clicking, bike, ratchet',
    (c) => {
      const pawls = c.train(
        (t) => 26 + 2 * Math.sin((2 * Math.PI * t) / 4),
        [1, 0.7, 0.85],
        0.2,
        0.05,
      )
      const hub = c.peaks(pawls, [
        [2350, 14, 1],
        [3900, 16, 0.8],
        [6100, 12, 0.5],
        [1100, 8, 0.3],
      ])
      const out = punch(hub, 4)
      return mix(out, c.hiss('band', 500, 0.5), c.sr, 0, 0.03)
    },
  ),
  sound(
    'train-pass',
    'vehicles',
    'Train passing',
    'trainpas',
    3.5,
    'railway, carriage, tracks, rumble',
    (c) => {
      // wheel and rail roar, a bogie's two axles over each joint, the gaps between the carriages
      const near = line([0, 0.12], [0.7, 0.9], [2.5, 1], [3.5, 0.1])
      const out = mix(c.hiss('band', 950, 0.7), c.hiss('low', 170), c.sr, 0, 0.9)
      mix(out, c.hiss('band', 2600, 1.2), c.sr, 0, 0.3)
      c.shape(out, (t) => 0.55 + 0.2 * Math.cos((2 * Math.PI * t) / 0.68))
      for (let k = 0; k < 6; k++)
        for (const gap of [0, 0.085, 0.24, 0.325]) {
          const rail: Mode[] = [
            [74, 1, 0.05],
            [165, 0.9, 0.04],
            [610, 0.5, 0.025],
            [1480, 0.25, 0.02],
          ]
          const at = k * 0.68 + gap + 0.03
          if (at < 3.4) c.put(out, c.strike(rail, 900, 1, 0.012), at, c.rand(1.3, 1.7))
        }
      return c.shape(
        c.filter(out, 'low', (t) => 900 + 9000 * near(t)),
        near,
      )
    },
  ),
  sound(
    'steam-train-loop',
    'vehicles',
    'Steam train',
    'steamtrn',
    4,
    'locomotive, chuff, railway, engine',
    (c) => {
      const out = unit(c.hiss('high', 3500), 0.09)
      for (let k = 0; k < 16; k++) {
        // the four beats of a wheel's turn, one of them heavier
        const force = [1, 0.72, 0.84, 0.68][k % 4]!
        const p = c.part(0.24)
        const blast = p.peaks(p.hiss('low', 2600), [
          [210, 1.5, 1.2],
          [620, 1.3, 1],
          [1500, 1, 0.5],
        ])
        c.put(out, p.shape(blast, hit(0.022, 0.05)), k / 4 + 0.02, force)
        if (k % 2 === 0) c.put(out, clack(c, 640, 0.02, 0.4), k / 4 + 0.14, 0.3)
      }
      return mix(c.room(out, 0.6, 0.35), c.hiss('low', 110), c.sr, 0, 0.12)
    },
    1.05,
  ),
  sound(
    'train-horn',
    'vehicles',
    'Train horn',
    'trainhrn',
    2.9,
    'locomotive, railway, blast, warning',
    (c) => {
      const out = c.silence()
      for (const [k, f] of [277, 349, 440, 523].entries()) {
        const start = (t: number) =>
          f * (1 - 0.05 * Math.exp(-t / 0.05) - 0.04 * Math.max(0, t - 1.75))
        const bell: Peak[] = [
          [700, 2, 1],
          [1300, 2.5, 0.9],
          [2300, 3, 0.4],
        ]
        mix(out, c.shape(blare(c, start, 1500, bell), between(k * 0.012, 1.95, 0.07)), c.sr)
      }
      mix(out, c.shape(c.hiss('band', 1800, 0.6), between(0, 1.95, 0.05)), c.sr, 0, 0.18)
      return c.room(out, 1.7, 0.6, 2200)
    },
  ),
  sound(
    'level-crossing-loop',
    'vehicles',
    'Level crossing',
    'crossing',
    4,
    'railway, bell, barrier, warning',
    (c) => {
      const out = unit(c.hiss('low', 500), 0.004)
      for (let k = 0; k < 12; k++) {
        const bell: Mode[] = [
          [742, 0.5, 0.34],
          [1236, 1, 0.22],
          [1244, 0.6, 0.24],
          [2105, 0.6, 0.12],
          [3170, 0.35, 0.07],
          [4420, 0.2, 0.04],
        ]
        c.put(out, c.strike(bell, 3600, 0.7), k / 3 + 0.02, k % 2 ? 0.86 : 1)
      }
      return c.room(out, 0.6, 0.15)
    },
    1.117,
  ),
  sound(
    'metro-door-chime',
    'vehicles',
    'Metro door chime',
    'metrodor',
    2.6,
    'subway, underground, doors closing, station',
    (c) => {
      const out = c.silence()
      for (const [k, f] of [932, 740, 932, 740, 622].entries()) {
        const p = c.part(k === 4 ? 0.8 : 0.3)
        const note = p.tone(f, [1, 0.18, 0.22, 0.05])
        c.put(out, p.shape(note, hit(0.006, k === 4 ? 0.2 : 0.11)), 0.01 + k * 0.17, 0.6)
      }
      const doors = c.shape(c.hiss('band', 480, 0.6), between(1.25, 2.02, 0.2))
      mix(out, doors, c.sr, 0, 0.09)
      const seal: Mode[] = [
        [88, 1, 0.05],
        [205, 0.7, 0.04],
        [470, 0.3, 0.02],
      ]
      c.put(out, c.strike(seal, 600, 0.6, 0.012), 2.02, 0.5)
      return c.room(out, 0.8, 0.35)
    },
  ),
  sound(
    'tram-bell',
    'vehicles',
    'Tram bell',
    'trambell',
    2.2,
    'streetcar, gong, ding ding, warning',
    (c) => {
      const out = c.silence()
      for (const [at, g] of [
        [0.01, 1],
        [0.27, 0.85],
      ] as const) {
        const gong: Mode[] = [
          [586, 0.9, 0.5],
          [590, 0.5, 0.56],
          [1172, 0.8, 0.33],
          [1790, 0.7, 0.22],
          [2630, 0.45, 0.13],
          [3720, 0.3, 0.07],
        ]
        c.put(out, c.strike(gong, 2400, 0.9, 0.004), at, g)
      }
      return c.room(out, 0.7, 0.2)
    },
  ),
  sound(
    'aeroplane-pass',
    'vehicles',
    'Aeroplane passing',
    'planepas',
    3.5,
    'airplane, jet, flyover, aircraft',
    (c) => {
      // the jet's noise arrives twice, straight and off the ground: a comb
      // that slides down as it nears and up again, heard 1.6 m above the ground
      const jet = c.pass(75, 55, 1.35, (s) => {
        const x = mix(s.hiss('low', 420), s.hiss('band', 1100, 0.6), s.sr, 0, 0.55)
        return mix(x, s.tone(2350, [1, 0.3]), s.sr, 0, 0.11)
      })
      const out = jet.slice()
      for (let i = 0; i < c.n; i++) {
        const back = i - c.sr * ((0.0093 * 55) / Math.hypot(55, 75 * (i / c.sr - 1.35)))
        if (back < 1) continue
        const j = Math.floor(back)
        out[i] = jet[i]! + 0.75 * (jet[j]! + (jet[j + 1]! - jet[j]!) * (back - j))
      }
      // jet noise is loudest behind the aircraft
      const behind = c.shape(c.hiss('low', 190), (t) => 0.75 * swell(3.6, 1.25)(t))
      return mix(unit(out), behind, c.sr, 0, 0.7)
    },
  ),
  sound(
    'aeroplane-cabin-loop',
    'ambience',
    'Aeroplane cabin',
    'cabin',
    8,
    'airplane, flight, inside, drone',
    (c) => {
      const out = mix(c.hiss('low', 230), c.hiss('band', 520, 0.5), c.sr, 0, 0.35)
      mix(out, c.hiss('band', 3000, 0.5), c.sr, 0, 0.12)
      // two engines a little apart beat slowly
      mix(out, c.tone(96.5, [1, 0.6, 0.35]), c.sr, 0, 0.27)
      return mix(out, c.tone(97, [1, 0.6, 0.35]), c.sr, 0, 0.27)
    },
  ),
  sound(
    'helicopter-loop',
    'vehicles',
    'Helicopter',
    'helicopt',
    4,
    'chopper, rotor, blades, aircraft',
    (c) => {
      const beat = c.train(11.5, [1, 0.88], 0.06)
      const slap = c.peaks(lowpass(beat, c.sr, 900), [
        [75, 1.6, 1.6],
        [160, 2, 1.2],
        [380, 2.5, 0.9],
        [820, 2, 0.5],
      ])
      const wash = lowpass(lowpass(beat, c.sr, 7), c.sr, 14)
      const out = unit(slap)
      mix(out, unit(times(wash, c.hiss('band', 600, 0.4))), c.sr, 0, 0.6)
      mix(out, c.tone(61, [1, 0.8, 0.6, 0.4, 0.3, 0.2]), c.sr, 0, 0.16)
      mix(out, c.tone(2900, [1, 0.2]), c.sr, 0, 0.035)
      return press(out, 0.5)
    },
    1.104,
  ),
  sound(
    'drone-loop',
    'vehicles',
    'Drone flying',
    'drone',
    6,
    'quadcopter, propeller, buzz, flying',
    (c) => {
      // four propellers held at slightly different speeds by the flight control
      const out = c.silence()
      for (const [k, f] of [198, 205, 213, 222].entries()) {
        const hunt = (t: number) =>
          f *
          (1 +
            0.012 * Math.sin((2 * Math.PI * (k + 2) * t) / 6 + k) +
            0.006 * Math.sin((2 * Math.PI * (11 + 3 * k) * t) / 6))
        mix(out, c.tone(hunt, [0.6, 1, 0.55, 0.7, 0.4, 0.45, 0.3, 0.3, 0.2, 0.2, 0.15, 0.12]), c.sr)
      }
      const air = unit(times(unit(out), c.hiss('band', 3200, 0.5)))
      return mix(unit(out), air, c.sr, 0, 0.3)
    },
  ),
  sound(
    'ship-horn',
    'vehicles',
    'Ship horn',
    'shiphorn',
    3.5,
    'foghorn, boat, harbour, blast',
    (c) => {
      const body: Peak[] = [
        [220, 2, 1],
        [450, 2, 0.8],
        [900, 2, 0.35],
      ]
      const press2 = (t: number) => 1 - 0.06 * Math.exp(-t / 0.09)
      const out = blare(c, (t) => 104 * press2(t), 520, body)
      mix(
        out,
        blare(c, (t) => 131.5 * press2(t), 520, body),
        c.sr,
        0,
        0.6,
      )
      mix(out, c.hiss('band', 700, 0.5), c.sr, 0, 0.07)
      return c.room(c.shape(out, line([0, 0], [0.16, 1], [2.35, 1], [2.55, 0])), 2.6, 0.6, 1200)
    },
  ),
  sound(
    'sailing-boat-loop',
    'vehicles',
    'Sailing boat',
    'sailboat',
    8,
    'creak, wood, water, sea, rope',
    (c) => {
      const heave = (t: number) => 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 4)
      const out = c.shape(
        c.hiss('band', (t) => 380 + 350 * heave(t), 0.6),
        (t) => 0.1 + 0.2 * heave(t),
      )
      mix(
        out,
        c.shape(c.hiss('low', 180), (t) => 0.1 + 0.1 * heave(t)),
        c.sr,
      )
      for (let k = 0; k < 70; k++)
        c.put(
          out,
          drip(c, c.rand(350, 1500), c.rand(0.008, 0.03)),
          (k < 40 ? 1.2 : 5.2) + c.rand(0, 1.9),
          c.rand(0.03, 0.16),
        )
      const groans: [number, number, number, number][] = [
        [0.3, 1, 34, 420],
        [2.5, 0.6, 58, 610],
        [4.4, 1.2, 28, 380],
        [6.7, 0.7, 47, 540],
      ]
      for (const [at, length, rate, base] of groans)
        c.put(
          out,
          creak(
            c,
            length,
            line([0, rate * 0.6], [length * 0.5, rate * 1.3], [length, rate * 0.7]),
            base,
          ),
          at,
          0.55,
        )
      return punch(out, 1.8)
    },
    0.44,
  ),
  sound('rowing', 'vehicles', 'Rowing', 'rowing', 3, 'oar, boat, paddle, water, splash', (c) => {
    // the oar turns in its lock, bites, pulls a gurgling hole along and drips on the way back
    const out = c.silence()
    c.put(out, clack(c, 310, 0.025, 0.5), 0.02, 0.5)
    const bite = c.shape(
      c.hiss('band', (t) => 1300 - 500 * Math.min(1, t), 0.5),
      (t) => (t < 0.16 ? 0 : 0.5 * hit(0.03, 0.12)(t - 0.16) + 0.16 * swell(1.1, 0.8)(t - 0.16)),
    )
    mix(out, bite, c.sr)
    for (let k = 0; k < 75; k++)
      c.put(
        out,
        drip(c, c.rand(280, 1100), c.rand(0.01, 0.035)),
        0.2 + 1.05 * c.rng.next() ** 1.3,
        c.rand(0.05, 0.22),
      )
    c.put(out, creak(c, 0.5, line([0, 40], [0.5, 75]), 520), 0.5, 0.14)
    c.put(out, clack(c, 260, 0.03, 0.5), 1.3, 0.55)
    for (let k = 0; k < 20; k++) {
      const u = k / 20
      c.put(
        out,
        drip(c, c.rand(900, 2600), c.rand(0.006, 0.016)),
        1.42 + 1.3 * u ** 1.3 + c.rand(0, 0.04),
        c.rand(0.12, 0.3) * (1 - 0.6 * u),
      )
    }
    return mix(out, c.hiss('band', 450, 0.5), c.sr, 0, 0.02)
  }),
  sound(
    'rocket-launch',
    'vehicles',
    'Rocket launch',
    'rocket',
    3.5,
    'space, liftoff, roar, blast off',
    (c) => {
      // the crackle of a rocket is steep one-sided shocks in its roar
      const shocks = c.hiss('low', 700, 0.6).map((v) => Math.exp(1.5 * v))
      const crackle = unit(
        press(c.peaks(svf(shocks, c.sr, 'high', 800), [[2000, 0.7, 1]], 0.4), 0.3),
      )
      const roar = mix(c.hiss('low', 95), c.hiss('band', 260, 0.5), c.sr, 0, 0.9)
      mix(roar, crackle, c.sr, 0, 1.2)
      mix(roar, c.hiss('band', 1700, 0.5), c.sr, 0, 0.22)
      const lift = line([0, 0], [0.02, 0.3], [0.3, 0.3], [1.1, 1], [2.6, 0.95], [3.5, 0.4])
      const out = c.filter(c.shape(roar, lift), 'low', line([0, 3500], [1, 12000], [3.5, 5000]))
      // the ignition: a crack and the pressure behind it
      c.put(out, unit(c.burst(1400, 0.5, 0.001, 0.035)), 0.005, 0.7)
      c.put(out, unit(c.burst(110, 0.7, 0.004, 0.09)), 0.005, 0.7)
      return press(out, 0.33)
    },
  ),
  sound(
    'police-siren-loop',
    'vehicles',
    'Police siren',
    'police',
    5,
    'emergency, wail, alarm, chase',
    (c) => {
      const wail = (t: number) => {
        const u = t / 5
        // up faster than down
        const s =
          u < 0.4
            ? 0.5 - 0.5 * Math.cos((Math.PI * u) / 0.4)
            : 0.5 + 0.5 * Math.cos((Math.PI * (u - 0.4)) / 0.6)
        return 610 * 2.2 ** s
      }
      const driver: Peak[] = [
        [1000, 1.5, 1],
        [2400, 2, 0.8],
      ]
      const out = c.peaks(c.tone(wail, [1, 0.3, 0.45, 0.15, 0.2, 0.08, 0.1]), driver, 0.4)
      return c.room(out, 0.8, 0.3)
    },
    1,
  ),
  sound(
    'ambulance-siren-loop',
    'vehicles',
    'Ambulance siren',
    'ambulanc',
    4.8,
    'emergency, two tone, alarm, rescue',
    (c) => {
      const pitch = (t: number) => {
        const u = t % 1.2
        return u < 0.6 ? 500 + 130 * Math.exp(-u / 0.006) : 630 - 130 * Math.exp(-(u - 0.6) / 0.006)
      }
      const driver: Peak[] = [
        [900, 1.5, 1],
        [1900, 2, 1],
        [3100, 3, 0.5],
      ]
      const out = c.peaks(c.tone(pitch, [1, 0.6, 0.5, 0.35, 0.25, 0.2, 0.12]), driver, 0.4)
      return c.room(out, 0.7, 0.25)
    },
    1,
  ),
]
