// SPDX-License-Identifier: Apache-2.0
/** Rooms, rides and public halls (docs/spec/sound-effects.md). */
import { hit, shape, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { homeAnimals } from './animals-home'
import {
  GLASS,
  borrow,
  dull,
  knock,
  murmur,
  note,
  passing,
  place,
  scatter,
  steps,
  takes,
} from './ambience-kit'
import { home } from './home'
import { CAR, creak, drip, engine, line } from './machines-kit'
import { machines } from './machines'
import { materials } from './materials'
import { burst, hold, ramp, struck, sweep, thump } from './people-sport-kit'
import { peopleSport } from './people-sport'
import { STEEL, STONE, WOOD } from './places-kit'

export const rooms: Sfx1Module[] = [
  place(
    'bedroom-night-loop',
    'Bedroom at night',
    'bednight',
    9,
    'night, quiet, sleep, room',
    8.85,
    (c) => {
      c.bed(130, 0.5, 0.018)
      c.bed(420, 0.5, 0.01)
      // a car goes by in the street, behind the window
      const car = c.part(5).pass(11, 16, 2.4, (p) =>
        p.peaks(p.hiss('low', 1400), [
          [95, 1.5, 1.4],
          [430, 1, 0.8],
        ]),
      )
      c.near(shape(dull(c, car, 420), c.sr, hold(5, 1.5, 1.8)), 0.6, 0.2)
      // the alarm clock beside the bed, two ticks a second
      for (let k = 0; k < 18; k++)
        c.near(knock(c, k % 2 ? 2900 : 3300, 0.004, STONE, 0.5), 0.2 + k / 2, k % 2 ? 0.24 : 0.32)
      c.near(dull(c, borrow(c, materials, 'cloth-rustle'), 4500), 5.7, 0.2)
      c.near(borrow(c, home, 'bed-creak'), 6.5, 0.16)
      c.near(dull(c, borrow(c, homeAnimals, 'dog-bark'), 600), 3.9, 0.12)
      c.near(dull(c, borrow(c, homeAnimals, 'dog-bark'), 600), 4.5, 0.09)
      return [0.35, 0.3, 0.7]
    },
  ),

  place(
    'kitchen-quiet-loop',
    'Quiet kitchen',
    'quietkit',
    8,
    'fridge, hum, dripping, home',
    1.2,
    (c) => {
      const labour = (t: number) => 1 + 0.12 * Math.sin((2 * Math.PI * t * 5) / 8)
      c.under(c.tone(50, [0.3, 1, 0.2, 0.7, 0.1, 0.4, 0.05, 0.25, 0, 0.15]), 0.035, labour)
      c.bed(700, 0.5, 0.012)
      // the bottles in the door take up the shaking for a moment
      c.under(
        c.peaks(c.train(50, [1, 0.6], 0.4, 0.2), [
          [2350, 12, 1],
          [3720, 14, 0.7],
        ]),
        0.03,
        (t) => swell(2.2)(t - 3),
      )
      for (const at of [0.7, 2.7, 4.7, 6.7]) {
        c.far(drip(c, c.some(900, 1150), 0.018), at, 0.6)
        c.far(knock(c, 1650, 0.02, STEEL, 0.4), at - 0.012, 0.35)
        c.far(drip(c, c.some(1500, 1900), 0.009), at + 0.09, 0.2)
      }
      for (let k = 0; k < 8; k++)
        c.far(knock(c, k % 2 ? 1900 : 2200, 0.005, WOOD, 0.4), 0.35 + k, 0.13)
      c.far(borrow(c, home, 'cutlery'), 5.1, 0.25)
      return [0.6, 0.3, 0.3]
    },
  ),

  place(
    'fireside-room-loop',
    'By the fireside',
    'fireside',
    8,
    'fireplace, cosy, clock, winter, home',
    6.9,
    (c) => {
      // a tall clock: the pendulum's two sides differ, and its case answers low
      for (let k = 0; k < 8; k++) {
        c.far(knock(c, k % 2 ? 640 : 820, 0.022, WOOD, 0.9), 0.3 + k, k % 2 ? 0.5 : 0.6)
        c.far(knock(c, 170, 0.05, WOOD, 0.1), 0.3 + k, 0.25)
      }
      const flame = c.drift(24)
      c.bed(170, 0.6, 0.07, (t) => 0.4 + 0.9 * flame(t))
      c.bed(900, 0.5, 0.012, flame)
      const cracks = takes(8, () =>
        burst(c.sr, c.ev, c.some(1200, 5200), 1.4, 0.0003, c.some(0.0015, 0.005)),
      )
      c.under(scatter(c, cracks, 13, 4), 0.045)
      for (const at of [1.7, 3.55, 6.1]) {
        c.near(knock(c, c.some(420, 700), 0.012, WOOD, 2.2), at, c.some(0.5, 0.8))
        c.near(burst(c.sr, c.ev, 3600, 0.8, 0.0003, 0.006), at + 0.03, 0.4)
      }
      c.far(thump(c.sr, 120, 70, 0.004, 0.07), 4.75, 0.6)
      c.near(borrow(c, materials, 'leather-creak'), 6.5, 0.2)
      return [0.5, 0.3, 0.6]
    },
  ),

  place(
    'train-carriage-loop',
    'Train carriage',
    'carriage',
    8,
    'train, railway, travel, ride, rails',
    1.4,
    (c) => {
      const sway = c.drift(12)
      c.bed(85, 0.8, 0.085, (t) => 0.7 + 0.5 * sway(t))
      c.bed(360, 0.6, 0.05, (t) => 0.7 + 0.5 * sway(t))
      c.bed(1500, 0.5, 0.01)
      // each joint in the rail is met by the four axles of two bogies
      const wheel = (at: number, gain: number) => {
        c.near(
          struck(
            c.sr,
            [
              [92, 1, 0.05],
              [185, 0.7, 0.04],
              [430, 0.4, 0.025],
            ],
            0.002,
          ),
          at,
          gain,
        )
        c.near(burst(c.sr, c.ev, 900, 0.8, 0.001, 0.014), at, 1.2 * gain)
      }
      for (let k = 0; k < 6; k++) {
        const at = 0.35 + (k * 8) / 6
        wheel(at, 0.55)
        wheel(at + 0.13, 0.5)
        wheel(at + 0.6, 0.9)
        wheel(at + 0.73, 0.8)
      }
      // the window shakes in its frame after them, the luggage rack creaks
      const shaken = (t: number) => Math.exp(-((t + 8 - 1.1) % (8 / 6)) / 0.25)
      c.under(
        c.peaks(c.train(31, [1, 0.5, 0.8], 0.5, 0.3), [
          [1750, 9, 1],
          [2900, 10, 0.8],
        ]),
        0.03,
        shaken,
      )
      c.near(creak(c, 0.7, line([0, 45], [0.7, 75]), 380), 3.4, 0.35)
      c.near(creak(c, 0.5, line([0, 80], [0.5, 50]), 440), 6.3, 0.28)
      const flange = (t: number) => 2350 + 160 * Math.sin(5 * t) + 60 * Math.sin(17 * t)
      c.near(note(c, 1.3, flange, [1, 0.3, 0.2], swell(1.3)), 4.8, 0.05)
      return undefined
    },
  ),

  place(
    'bus-ride-loop',
    'Bus ride',
    'busride',
    10,
    'bus, travel, city, traffic, engine',
    2.2,
    (c) => {
      // it brakes for a stop, opens its door and pulls away again
      const fire = (t: number) => 27 + 35 * Math.abs(Math.sin((Math.PI * (t - 4.8)) / 10)) ** 2.5
      const load = line(
        [0, 0.8],
        [2.2, 0.45],
        [3.4, 0.5],
        [6, 0.5],
        [6.4, 1.1],
        [8.2, 1.1],
        [8.5, 0.7],
        [10, 0.8],
      )
      c.under(engine(c, fire, { ...CAR, soft: 180, clatter: 0.3, rough: 0.16 }), 0.14, load)
      const roll = line([0, 1], [3.2, 0], [6.3, 0], [9, 1], [10, 1])
      c.bed(260, 0.5, 0.05, roll)
      // seats and rails shake with the engine
      c.under(
        c.peaks(c.train(33, [1, 0.4, 0.7], 0.5, 0.2), [
          [1250, 7, 1],
          [2100, 9, 0.7],
        ]),
        0.022,
      )
      for (const at of [0.9, 1.15]) c.near(knock(c, 1180, 0.22, [1, 2.76, 5.4], 0.3), at, 0.4)
      c.near(borrow(c, machines, 'bus-door'), 3.7, 0.6)
      c.near(sweep(c.sr, c.ev, 0.5, 3200, 0.7, hit(0.01, 0.1)), 3.35, 0.35)
      for (const at of [4.6, 5.05, 5.5]) c.near(thump(c.sr, 150, 90, 0.004, 0.03), at, 0.3)
      c.near(borrow(c, machines, 'bus-door'), 5.9, 0.3)
      return undefined
    },
  ),

  place(
    'car-rain-loop',
    'Car in the rain',
    'carrain',
    7.8,
    'rain, wipers, driving, windscreen',
    1.5,
    (c) => {
      c.under(c.tone(56, [1, 0.6, 0.5, 0.3, 0.2, 0.1]), 0.05)
      c.bed(180, 0.6, 0.06)
      const wet = c.drift(9)
      c.bed(2600, 0.5, 0.022, (t) => 0.7 + 0.5 * wet(t))
      const drops = takes(12, () => knock(c, c.some(280, 900), c.some(0.006, 0.018), STEEL, 1.6))
      c.under(scatter(c, drops, 70, 3), 0.055)
      // the wipers: rubber over glass, a stop at each end
      for (let k = 0; k < 6; k++) {
        const at = 0.15 + 1.3 * k
        const rub = (from: number, to: number) =>
          sweep(
            c.sr,
            c.ev,
            0.5,
            line([0, from], [0.5, to]),
            1.8,
            (t) => swell(0.5)(t) * (0.8 + 0.2 * Math.sin(210 * t)),
          )
        c.near(rub(700, 1250), at, 0.42)
        c.near(rub(1350, 750), at + 0.62, 0.42)
        c.near(
          note(c, 0.09, line([0, 980], [0.09, 760]), [1, 0.5, 0.3], swell(0.09)),
          at + 0.44,
          0.09,
        )
        c.near(thump(c.sr, 170, 95, 0.002, 0.025), at + 0.52, 0.5)
        c.near(thump(c.sr, 150, 85, 0.002, 0.03), at + 1.14, 0.6)
      }
      // another car goes by through the water
      const spray = c.part(3).pass(17, 5, 1.3, (p) =>
        p.peaks(p.hiss('high', 300), [
          [700, 0.7, 1],
          [2600, 0.6, 0.8],
        ]),
      )
      c.near(dull(c, spray, 3000), 3.1, 0.3)
      return undefined
    },
  ),

  place(
    'metro-tunnel-loop',
    'Metro tunnel',
    'metrotun',
    10,
    'subway, underground, train, city, tunnel',
    1.3,
    (c) => {
      c.bed(75, 0.8, 0.06)
      c.bed(300, 0.6, 0.04)
      // the rails sing before the train is there, the air it pushes comes next, then the wheels
      const sing = (t: number) => ramp(t, 0, 2.6) * (1 - ramp(t, 2.7, 4))
      for (const [hz, g] of [
        [2870, 0.1],
        [3390, 0.08],
        [4480, 0.06],
      ] as const)
        c.far(
          note(
            c,
            4,
            (t) => hz * (1 + 0.004 * Math.sin(23 * t)),
            [1],
            (t) => sing(t) * (0.6 + 0.4 * Math.sin(9 * t + hz)),
          ),
          0.4,
          g,
        )
      const train = c.part(6.6).pass(15, 14, 3.3, (p) => {
        const x = p.peaks(p.hiss('low', 2600), [
          [90, 1.2, 2.4],
          [330, 1, 1.4],
          [1100, 0.8, 0.8],
        ])
        p.put(x, p.tone(line([0, 610], [6.6, 560]), [1, 0.5, 0.3]), 0, 0.12)
        for (let t = 0.1; t < 6.4; t += 0.62)
          for (const late of [0, 0.12])
            p.put(
              x,
              p.strike(
                [
                  [210, 2.5, 0.04],
                  [540, 1.6, 0.03],
                ],
                1400,
                1.6,
              ),
              t + late,
              3,
            )
        return x
      })
      c.far(shape(train, c.sr, hold(6.6, 1.4, 1.6)), 1.9, 0.8)
      for (const [at, hz] of [
        [8.35, 780],
        [9.2, 990],
        [0.15, 840],
      ] as const)
        c.far(drip(c, hz, 0.02), at, 0.16)
      return [2.4, 0.6, 0.5]
    },
  ),

  place(
    'hotel-lobby-loop',
    'Hotel lobby',
    'lobby',
    10,
    'hotel, reception, travel, suitcase, bell',
    0.7,
    (c) => {
      c.bed(190, 0.5, 0.025)
      c.under(dull(c, murmur(c, 4, 0.45), 1700), 0.035, undefined, true)
      // the bell on the desk
      c.far(
        struck(
          c.sr,
          [
            [2093, 1, 0.5],
            [2094.3, 0.5, 0.45],
            [5520, 0.4, 0.16],
            [9100, 0.15, 0.05],
          ],
          0.0004,
        ),
        1.2,
        0.4,
      )
      steps(c, { from: 2.4, count: 8, pace: 0.55, hz: 260, gain: 0.45, near: passing(8) })
      c.far(borrow(c, machines, 'lift-bell'), 7.1, 0.4)
      // a suitcase on its wheels over the joints of the marble
      const roll = c.part(3)
      const wheels = roll.shape(
        roll.peaks(roll.hiss('low', 5000), [
          [320, 1.2, 1],
          [950, 1, 0.7],
        ]),
        swell(3),
      )
      c.far(wheels, 4.6, 0.12)
      for (let k = 1; k < 16; k++)
        for (const late of [0, 0.035])
          c.far(knock(c, 620, 0.006, STONE, 1), 4.6 + 0.19 * k + late, 0.28 * swell(3)(0.19 * k))
      return [1.3, 0.35, 0.4]
    },
  ),

  place('gym-loop', 'Gym', 'gym', 9.6, 'fitness, treadmill, weights, training, sport', 8.8, (c) => {
    c.under(c.tone(118.75, [1, 0.5, 0.4, 0.2, 0.15]), 0.02)
    c.bed(900, 0.5, 0.018)
    // somebody runs on a treadmill
    for (let k = 0; k < 26; k++) {
      const at = 0.1 + (k * 9.6) / 26
      c.far(thump(c.sr, 130, 72, 0.004, 0.035), at, k % 2 ? 0.42 : 0.5)
      c.far(burst(c.sr, c.ev, 750, 0.9, 0.002, 0.016), at, 0.35)
    }
    // a stack of plates is lifted and let down, then a bar is racked
    const plate = [1, 1.47, 2.09, 2.56, 3.9]
    for (const [at, g] of [
      [1.3, 0.4],
      [2.45, 0.6],
      [3.7, 0.4],
      [4.85, 0.65],
    ] as const)
      for (const [late, h] of [
        [0, 1],
        [0.028, 0.5],
        [0.07, 0.3],
      ] as const)
        c.far(knock(c, c.some(590, 640), 0.07, plate, 1.1), at + late, g * h)
    c.far(sweep(c.sr, c.ev, 0.7, 1100, 0.7, swell(0.7)), 3.0, 0.1)
    for (const [late, g] of [
      [0, 0.9],
      [0.11, 0.6],
      [0.2, 0.3],
    ] as const) {
      c.far(knock(c, 385, 0.2, STEEL, 0.9), 7.1 + late, 0.45 * g)
      c.far(thump(c.sr, 110, 55, 0.003, 0.06), 7.1 + late, 0.45 * g)
    }
    return [1.1, 0.4, 0.4]
  }),

  place(
    'workshop-loop',
    'Woodworking shop',
    'woodshop',
    9,
    'carpenter, saw, chisel, wood, craft',
    5.5,
    (c) => {
      c.bed(170, 0.5, 0.02)
      c.far(borrow(c, machines, 'hand-saw'), 0.4, 0.75)
      // a mallet on a chisel, the bench under it
      for (let k = 0; k < 5; k++) {
        const at = 3.5 + 0.42 * k
        c.far(knock(c, c.some(700, 760), 0.02, WOOD, 1), at, 0.8 - 0.08 * k)
        c.far(knock(c, 155, 0.04, WOOD, 0.2), at, 0.5)
      }
      // a plane takes off two shavings
      for (const at of [6.2, 7.3]) {
        const cut = (t: number) => ramp(t, 0, 0.06) * (1 - ramp(t, 0.5, 0.72))
        c.far(
          sweep(
            c.sr,
            c.ev,
            0.75,
            line([0, 1700], [0.7, 2900]),
            1.1,
            (t) => cut(t) * (0.75 + 0.25 * Math.sin(620 * t)),
          ),
          at,
          0.5,
        )
        c.far(thump(c.sr, 210, 150, 0.003, 0.02), at + 0.72, 0.25)
      }
      c.far(knock(c, 2650, 0.12, STEEL, 0.8), 8.4, 0.2)
      return [0.7, 0.35, 0.5]
    },
  ),

  place(
    'church-hush-loop',
    'Quiet church',
    'quietch',
    10,
    'church, organ, prayer, silence, steps',
    9.4,
    (c) => {
      c.bed(110, 0.6, 0.02)
      // the organ is practised far off: two soft chords of stopped pipes
      const pipe = [1, 0.12, 0.35, 0.05, 0.12]
      const chords: [number, number[]][] = [
        [0.2, [130.8, 196, 261.6, 329.6]],
        [5.2, [116.5, 174.6, 233.1, 349.2]],
      ]
      for (const [at, chord] of chords)
        for (const hz of chord)
          c.far(note(c, 5.6, hz * c.some(0.9985, 1.0015), pipe, hold(5.6, 0.25, 0.5)), at, 0.026)
      steps(c, {
        from: 1.4,
        count: 5,
        pace: 0.85,
        hz: 230,
        gain: 0.5,
        click: 0.8,
        near: (k) => 1 - 0.13 * k,
      })
      c.far(creak(c, 0.9, line([0, 28], [0.9, 46]), 290), 6.3, 0.4)
      c.far(knock(c, 140, 0.05, WOOD, 0.3), 7.15, 0.5)
      // a coin falls into the box
      for (const [late, g] of [
        [0, 0.3],
        [0.07, 0.2],
        [0.12, 0.12],
      ] as const)
        c.far(knock(c, 3900, 0.05, STEEL, 0.5), 8.5 + late, g)
      return [3.6, 0.7, 0.45]
    },
  ),

  place(
    'museum-loop',
    'Museum',
    'museum',
    9.6,
    'gallery, art, visitors, parquet, exhibition',
    6.55,
    (c) => {
      c.bed(150, 0.5, 0.02)
      c.bed(2100, 0.4, 0.004)
      // slow shoes on old parquet, which gives at every other step
      steps(c, {
        from: 0.5,
        count: 7,
        pace: 0.86,
        hz: 185,
        gain: 0.9,
        click: 0.6,
        near: passing(7),
      })
      for (const [k, base] of [
        [1, 340],
        [3, 280],
        [4, 420],
        [6, 310],
      ] as const)
        c.far(creak(c, 0.4, line([0, 50], [0.4, 30]), base), 0.58 + 0.86 * k, 0.5)
      c.under(dull(c, murmur(c, 2, 0.4), 1500), 0.012, undefined, true)
      for (const [late, hz] of [
        [0, 1568],
        [0.16, 2093],
      ] as const)
        c.far(note(c, 0.14, hz, [1, 0.1], hold(0.14, 0.01, 0.05)), 7.4 + late, 0.08)
      c.far(borrow(c, peopleSport, 'cough'), 8.1, 0.14)
      return [2.3, 0.5, 0.45]
    },
  ),

  place(
    'theatre-seats-loop',
    'Theatre before the show',
    'theatre',
    10,
    'audience, stage, seats, curtain, evening',
    3.75,
    (c) => {
      c.bed(200, 0.5, 0.02)
      c.under(dull(c, murmur(c, 9, 0.65), 2000), 0.075, undefined, true)
      // folding seats are pressed down, or spring up again
      for (const at of [0.9, 3.4, 4.3, 7.9]) {
        c.far(creak(c, 0.22, line([0, 90], [0.22, 60]), 620), at - 0.2, 0.18)
        c.far(knock(c, c.some(150, 190), 0.035, WOOD, 0.5), at, 0.75)
        c.far(burst(c.sr, c.ev, 500, 0.7, 0.004, 0.03), at + 0.01, 0.3)
      }
      // three notes call the audience in
      for (const [k, hz] of [523.25, 659.25, 783.99].entries())
        c.far(
          struck(
            c.sr,
            [
              [hz, 1, 0.55],
              [hz * 3.98, 0.18, 0.12],
              [hz * 1.0012, 0.4, 0.5],
            ],
            0.002,
          ),
          5.2 + 0.62 * k,
          0.22,
        )
      c.far(borrow(c, peopleSport, 'cough'), 2.1, 0.16)
      c.near(borrow(c, materials, 'paper-stack'), 8.4, 0.18)
      return [1.4, 0.4, 0.5]
    },
  ),

  place(
    'cinema-lobby-loop',
    'Cinema lobby',
    'cinelob',
    9,
    'popcorn, movies, tickets, snack, crowd',
    3.1,
    (c) => {
      c.bed(230, 0.5, 0.025)
      c.under(dull(c, murmur(c, 5, 0.6), 2300), 0.05, undefined, true)
      // the popcorn: each grain bursts and hits the lid
      const pops = takes(8, () => {
        const x = burst(c.sr, c.ev, c.some(600, 1100), 1.6, 0.0006, 0.007)
        return c.put(
          x,
          knock(c, c.some(1500, 2300), 0.012, STEEL, 0.5).slice(0, x.length),
          0.012,
          0.3,
        )
      })
      c.under(scatter(c, pops, 9, 1.2), 0.06, undefined, true)
      c.near(dull(c, borrow(c, home, 'pour-drink'), 5000), 3.2, 0.3)
      c.far(note(c, 0.12, 1046.5, [1, 0, 0.3, 0, 0.1], hold(0.12, 0.004, 0.02)), 1.6, 0.16)
      c.far(borrow(c, materials, 'paper-tear'), 1.9, 0.3)
      c.far(borrow(c, home, 'ice-glass'), 6.9, 0.3)
      return [0.9, 0.3, 0.4]
    },
  ),

  place(
    'games-arcade-loop',
    'Games arcade',
    'gamesarc',
    8,
    'arcade, coins, pinball, retro, machines',
    6.1,
    (c) => {
      c.bed(240, 0.5, 0.025)
      // three machines, each with a little run of its own, at three distances
      const run = (
        notes: number[],
        pace: number,
        from: number,
        times: number,
        gain: number,
        soft: number,
      ) => {
        for (let j = 0; j < times; j++)
          for (const [k, semi] of notes.entries()) {
            const hz = 440 * 2 ** (semi / 12)
            const x = note(
              c,
              pace * 0.8,
              hz,
              [1, 0, 0.33, 0, 0.2, 0, 0.14, 0, 0.11],
              hold(pace * 0.8, 0.002, 0.02),
            )
            c.far(soft ? dull(c, x, soft) : x, from + pace * (j * notes.length + k), gain)
          }
      }
      run([0, 7, 12, 7, 3, 10, 15, 10], 0.125, 0, 3, 0.15, 3000)
      run([-12, -5, -12, -7], 0.25, 0.06, 8, 0.12, 900)
      run([24, 22, 19, 17, 15, 12], 0.07, 4.6, 1, 0.13, 0)
      run([12, 16, 19, 24, 28], 0.09, 6.4, 1, 0.13, 0)
      // a pinball table: bumpers, bells, flippers
      for (const [at, hz] of [
        [3.3, 1480],
        [3.42, 1480],
        [3.61, 1175],
        [3.75, 1480],
        [5.5, 1175],
      ] as const) {
        c.far(knock(c, hz, 0.16, [1, 2.76, 5.4], 0.4), at, 0.45)
        c.far(knock(c, 240, 0.02, WOOD, 0.8), at, 0.4)
      }
      for (const at of [2.7, 2.95, 5.05, 5.95]) c.far(knock(c, 310, 0.016, WOOD, 1.2), at, 0.45)
      // coins fall into the tray
      for (let k = 0; k < 9; k++)
        c.far(
          knock(c, c.some(3300, 4900), 0.06, STEEL, 0.6),
          6.95 + 0.085 * k + 0.03 * c.ev.next(),
          c.some(0.2, 0.5),
        )
      return [0.8, 0.35, 0.35]
    },
  ),

  place(
    'laboratory-loop',
    'Laboratory',
    'laborat',
    8,
    'science, bubbling, flask, chemistry, research',
    1,
    (c) => {
      c.under(c.tone(233, [1, 0.3, 0.2, 0.08]), 0.016)
      c.bed(1100, 0.5, 0.016)
      // gas bubbles through a flask, faster and slower
      const boil = c.drift(7)
      const bubbles = takes(10, (k) => drip(c, 420 + 75 * k, 0.012))
      const flask = c.peaks(
        scatter(c, bubbles, 16, 1.5, (t) => 0.35 + 0.65 * boil(t)),
        [
          [620, 5, 1],
          [1850, 9, 0.5],
        ],
        0.6,
      )
      c.under(flask, 0.06)
      // the stirring rod touches the glass; an instrument reports
      for (const [at, g] of [
        [1.5, 0.5],
        [1.68, 0.35],
        [1.93, 0.45],
        [5.3, 0.4],
        [5.55, 0.3],
      ] as const)
        c.far(knock(c, c.some(2150, 2350), 0.1, GLASS, 0.3), at, g)
      for (const at of [3.4, 3.62, 3.84])
        c.far(note(c, 0.1, 1975, [1, 0.05], hold(0.1, 0.005, 0.03)), at, 0.14)
      // drops from the burette
      for (const at of [0.6, 2.6, 4.6, 6.6]) c.far(drip(c, 1450, 0.012), at, 0.3)
      c.far(borrow(c, home, 'light-switch'), 7.2, 0.25)
      return [0.6, 0.3, 0.3]
    },
  ),
]
