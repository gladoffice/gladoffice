// SPDX-License-Identifier: Apache-2.0
/** Country, coast, park and street (docs/spec/sound-effects.md). */
import { hit, svf, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { birds } from './animals-birds'
import { homeAnimals } from './animals-home'
import { wildAnimals } from './animals-wild'
import {
  GLASS,
  borrow,
  dull,
  knock,
  note,
  passing,
  place,
  scatter,
  steps,
  takes,
  type Place,
} from './ambience-kit'
import { CAR, creak, drip, engine, line, type Curve } from './machines-kit'
import { machines } from './machines'
import { burst, hold, ramp, struck, sweep, thump } from './people-sport-kit'
import { STEEL, WOOD } from './places-kit'

/** wind: a wide band whose pitch and strength rise together */
function wind(c: Place, hz: number, rms: number, turns: number, still = 0.2): Curve {
  const gust = c.drift(turns)
  c.bed(
    (t) => hz * (0.7 + 0.8 * gust(t)),
    0.8,
    rms,
    (t) => still + (1 - still) * gust(t) ** 1.6,
  )
  return gust
}

/** dry leaves or grass: many small brushes, more of them in a gust */
function leaves(c: Place, rms: number, density: Curve, low = 2600, high = 7000): void {
  const brush = takes(9, () =>
    burst(c.sr, c.ev, c.some(low, high), 1.1, 0.002, c.some(0.004, 0.014)),
  )
  c.under(scatter(c, brush, 130, 2.2, density), rms)
}

/** running water some way off: a soft band and the larger bubbles in it */
function brook(c: Place, rms: number, rate = 26): void {
  c.bed(850, 0.5, rms * 0.6)
  c.under(
    scatter(
      c,
      takes(12, (k) => drip(c, 380 + 95 * k, 0.011)),
      rate,
      1.6,
    ),
    rms,
  )
}

/** a thin bell of metal or glass in the wind */
const tube = (c: Place, hz: number) =>
  struck(
    c.sr,
    [
      [hz, 1, 0.8],
      [hz * 1.0008, 0.4, 0.7],
      [hz * 2.76, 0.4, 0.3],
      [hz * 5.4, 0.12, 0.1],
    ],
    0.0008,
  )

/** the open air's few late echoes */
const FIELD = [0.9, 0.12, 0.7] as [number, number, number]

export const outdoors: Sfx1Module[] = [
  place(
    'farmyard-loop',
    'Farmyard',
    'farmyard',
    10,
    'farm, hens, cow, rooster, countryside',
    9.6,
    (c) => {
      wind(c, 420, 0.035, 7, 0.4)
      c.far(borrow(c, homeAnimals, 'hen-cluck'), 0.5, 0.45)
      c.far(borrow(c, homeAnimals, 'hen-cluck'), 2.1, 0.3)
      c.far(borrow(c, homeAnimals, 'hen-cluck'), 5.6, 0.4)
      c.far(dull(c, borrow(c, homeAnimals, 'cow-moo'), 1300), 3.2, 0.26)
      c.far(dull(c, borrow(c, homeAnimals, 'rooster'), 2600), 6.6, 0.28)
      c.far(dull(c, borrow(c, homeAnimals, 'sheep'), 1600), 1.9, 0.16)
      // straw underfoot, then a bucket is set down and its handle falls
      for (const at of [4.4, 5]) c.near(sweep(c.sr, c.ev, 0.3, 3800, 0.7, swell(0.3)), at, 0.1)
      c.far(knock(c, 430, 0.09, STEEL, 0.8), 5.35, 0.4)
      c.far(knock(c, 1220, 0.05, STEEL, 0.8), 5.52, 0.25)
      return FIELD
    },
  ),

  place(
    'tractor-field-loop',
    'Tractor in the field',
    'tractor',
    8,
    'farm, field, harvest, engine, countryside',
    2.25,
    (c) => {
      // two big cylinders at low speed, and the chimney's flap
      const fire: Curve = (t) => 17 + 1.5 * Math.sin((2 * Math.PI * t) / 4)
      const labour = c.drift(5)
      c.under(
        engine(c, fire, { ...CAR, pattern: [1, 0.7], soft: 140, clatter: 0.35, rough: 0.2 }),
        0.12,
        (t) => 0.75 + 0.4 * labour(t),
      )
      c.under(
        c.peaks(c.train(fire, [1, 0.5], 0.4, 0.15), [
          [1450, 6, 1],
          [2600, 8, 0.6],
        ]),
        0.02,
      )
      c.bed(700, 0.5, 0.02)
      // the plough meets stones, its frame rattles
      for (const [at, hz] of [
        [1.2, 520],
        [3.05, 640],
        [3.3, 470],
        [6.4, 560],
      ] as const)
        c.far(knock(c, hz, 0.06, STEEL, 0.9), at, 0.4)
      c.under(
        scatter(
          c,
          takes(6, () => thump(c.sr, c.some(150, 220), 90, 0.006, 0.03)),
          9,
          1.5,
        ),
        0.04,
      )
      c.far(dull(c, borrow(c, birds, 'seagulls'), 3000), 4.2, 0.2)
      return FIELD
    },
  ),

  place(
    'far-beach-loop',
    'Beach from the dunes',
    'farbeach',
    10,
    'sea, surf, gulls, holiday, coast',
    0.55,
    (c) => {
      // three waves break along the shore, each a rumble that opens into hiss
      for (const [at, g] of [
        [0.6, 0.5],
        [4.1, 0.38],
        [7.2, 0.46],
      ] as const) {
        const fall = c.part(4.4)
        const low = fall.shape(
          dull(c, fall.hiss('low', 700), 320),
          (t) => ramp(t, 0, 0.9) * Math.exp(-Math.max(0, t - 0.9) / 0.8),
        )
        const wash = fall.shape(
          dull(c, fall.hiss('band', 1500, 0.5), 2400),
          (t) => ramp(t, 0.6, 1.5) * Math.exp(-Math.max(0, t - 1.5) / 0.9),
        )
        c.near(low, at, g)
        c.near(wash, at, 0.55 * g)
      }
      c.bed(300, 0.5, 0.025)
      const gust = wind(c, 700, 0.02, 9)
      leaves(c, 0.022, (t) => 0.15 + 0.8 * gust(t), 3500, 8500)
      c.far(borrow(c, birds, 'seagulls'), 2.4, 0.32)
      c.far(dull(c, borrow(c, birds, 'seagulls'), 1800), 6.8, 0.14)
      // a halyard taps its flagpole
      for (const at of [1.3, 1.72, 2.05, 5.9, 6.3, 9.2])
        c.far(knock(c, 1310, 0.1, STEEL, 0.5), at, c.some(0.08, 0.2))
      return FIELD
    },
  ),

  place(
    'desert-night-loop',
    'Desert night',
    'desnight',
    10,
    'desert, night, crickets, wolf, stars',
    9.85,
    (c) => {
      wind(c, 260, 0.05, 5)
      // one slow cricket near, one far: the air is cold
      const chirp = (hz: number, at: number, gain: number) => {
        for (let j = 0; j < 4; j++)
          c.near(
            note(c, 0.03, hz * (1 - 0.006 * j), [1, 0.05], swell(0.03)),
            at + 0.046 * j,
            gain * (0.6 + 0.13 * j),
          )
      }
      for (let k = 0; k < 8; k++) chirp(3650, 0.3 + 1.25 * k + 0.06 * c.ev.next(), 0.26)
      for (let k = 0; k < 7; k++) chirp(3910, 0.9 + (10 / 7) * k + 0.05 * c.ev.next(), 0.09)
      c.far(dull(c, borrow(c, wildAnimals, 'wolf-howl'), 1500), 3.1, 0.16)
      c.far(dull(c, borrow(c, wildAnimals, 'wolf-howl'), 800), 6.4, 0.13)
      // a little sand runs down
      c.near(
        borrow(c, wildAnimals, 'snake-hiss').map((v, i, x) => v * swell(x.length)(i)),
        7.4,
        0.07,
      )
      return [2.2, 0.35, 0.7]
    },
  ),

  place(
    'snow-silence-loop',
    'Snowy forest',
    'snowfor',
    10,
    'winter, snow, silence, wind, cold',
    1.75,
    (c) => {
      const gust = wind(c, 520, 0.05, 6, 0.12)
      // a narrow whistle at the strongest moment
      c.under(
        c.hiss('band', (t) => 900 + 260 * gust(t), 14),
        0.018,
        (t) => gust(t) ** 3,
      )
      // snow slides off a branch, falls and lands soft; the branch springs back
      for (const [at, g] of [
        [2.2, 0.35],
        [7.4, 0.25],
      ] as const) {
        c.near(
          sweep(c.sr, c.ev, 0.5, line([0, 2600], [0.5, 1500]), 0.7, swell(0.5, 1.6)),
          at - 0.45,
          0.22 * g,
        )
        c.near(dull(c, sweep(c.sr, c.ev, 0.5, 240, 0.6, hit(0.012, 0.07)), 500), at, g)
        c.near(burst(c.sr, c.ev, 1800, 0.6, 0.01, 0.05), at + 0.02, 0.16 * g)
      }
      // frost cracks in the trunks
      for (const [at, hz] of [
        [0.9, 1250],
        [4.7, 860],
        [5.1, 1420],
        [9, 1080],
      ] as const)
        c.far(knock(c, hz, 0.018, WOOD, 1), at, 0.4)
      c.far(creak(c, 0.8, line([0, 26], [0.8, 40]), 460), 3.6, 0.2)
      c.far(dull(c, borrow(c, birds, 'crow'), 1500), 5.6, 0.2)
      return [1.4, 0.25, 0.8]
    },
  ),

  place(
    'alpine-pasture-loop',
    'Alpine pasture',
    'alpine',
    9,
    'mountain, cowbells, stream, meadow, hiking',
    1.65,
    (c) => {
      brook(c, 0.03)
      wind(c, 500, 0.014, 6)
      // riveted sheet-iron bells: a short dull clank, two strokes to each move of the head
      const herd: [number, number, number, number[]][] = [
        [330, 0.55, 2.25, [0.2, 0.46]],
        [415, 0.4, 1.8, [0.9, 1.1]],
        [540, 0.24, 1.5, [0.5, 0.78]],
        [262, 0.3, 3, [1.7, 2.1]],
      ]
      for (const [hz, gain, pace, moves] of herd)
        for (let at = 0; at < 9 - 0.01; at += pace)
          for (const late of moves) {
            if (c.ev.next() < 0.15) continue
            const x = struck(
              c.sr,
              [
                [hz, 0.5, 0.16],
                [hz * 2.13, 1, 0.13],
                [hz * 3.27, 0.7, 0.08],
                [hz * 4.71, 0.5, 0.06],
                [hz * 6.9, 0.3, 0.03],
              ],
              0.0004,
            )
            c.far(x, (at + late + c.some(0, 0.09)) % 9, gain * c.some(0.45, 1))
          }
      // a marmot gives its warning
      for (const [at, g] of [
        [5.3, 0.14],
        [5.72, 0.12],
        [6.2, 0.1],
      ] as const)
        c.far(
          note(
            c,
            0.13,
            line([0, 2500], [0.03, 2950], [0.13, 2450]),
            [1, 0.12],
            hold(0.13, 0.01, 0.05),
          ),
          at,
          g,
        )
      c.near(borrow(c, wildAnimals, 'mosquito').slice(0, c.sr), 7.6, 0.02)
      return [1.6, 0.16, 0.6]
    },
  ),

  place(
    'porch-rain-loop',
    'Rain on the porch',
    'porchrn',
    10,
    'rain, wind chimes, roof, relaxing, summer',
    5.9,
    (c) => {
      const roof = takes(12, () => knock(c, c.some(230, 620), c.some(0.008, 0.02), WOOD, 0.8))
      c.under(scatter(c, roof, 75, 2.5), 0.05)
      c.bed(3000, 0.4, 0.022)
      c.bed(600, 0.5, 0.02)
      // the gutter runs over into a tub, always at the same place
      for (let k = 0; k < 28; k++) {
        const at = (k * 10) / 28 + 0.05 * c.ev.next()
        c.near(drip(c, c.some(330, 620), 0.022), at, c.some(0.2, 0.42))
        if (k % 2) c.near(drip(c, c.some(900, 1300), 0.01), at + 0.05, 0.12)
      }
      // the chimes stir twice
      const scale = [1046.5, 1174.7, 1396.9, 1568, 1760]
      for (const [at, count, g] of [
        [1.6, 5, 0.67],
        [6.3, 7, 0.67],
      ] as const)
        for (let k = 0; k < count; k++)
          c.far(
            tube(c, scale[Math.floor(c.ev.next() * 5)]!),
            at + 0.27 * k + 0.2 * c.ev.next(),
            g * c.some(0.12, 0.34),
          )
      return [1, 0.2, 0.6]
    },
  ),

  place(
    'autumn-park-loop',
    'Park in autumn',
    'autumnp',
    9.6,
    'autumn, leaves, park, walk, jogger',
    0.75,
    (c) => {
      const gust = wind(c, 480, 0.022, 6)
      leaves(c, 0.03, (t) => 0.1 + 0.9 * gust(t) ** 1.5)
      // someone runs by through the leaves on the path
      const near = passing(13)
      for (let k = 0; k < 13; k++) {
        const at = 1.2 + 0.36 * k
        c.near(sweep(c.sr, c.ev, 0.2, 3300, 0.6, swell(0.2, 0.6)), at, 0.42 * near(k))
        c.near(sweep(c.sr, c.ev, 0.12, 5600, 0.8, swell(0.12, 0.7)), at + 0.05, 0.25 * near(k))
        c.near(thump(c.sr, 140, 90, 0.004, 0.02), at + 0.02, 0.4 * near(k))
      }
      // acorns come down on the bench and the path
      for (const [at, hz] of [
        [0.5, 880],
        [6.7, 760],
        [6.95, 1100],
        [8.7, 950],
      ] as const) {
        c.far(knock(c, hz, 0.02, WOOD, 0.9), at, 0.5)
        c.far(knock(c, hz * 1.1, 0.014, WOOD, 0.9), at + 0.16, 0.22)
      }
      c.far(dull(c, borrow(c, birds, 'crow'), 2600), 7.2, 0.24)
      return FIELD
    },
  ),

  place(
    'city-rooftop-loop',
    'City from a rooftop',
    'rooftop',
    10,
    'city, skyline, traffic, pigeons, horns',
    1.1,
    (c) => {
      const flow = c.drift(8)
      c.bed(120, 0.6, 0.045, (t) => 0.8 + 0.4 * flow(t))
      c.bed(420, 0.6, 0.03, (t) => 0.8 + 0.4 * flow(t))
      wind(c, 620, 0.03, 9)
      // horns down in the streets, and the houses' echoes
      const horn = (hz: number, at: number, length: number, gain: number) => {
        const amps = [0.6, 1, 0.9, 0.7, 0.5, 0.35, 0.2]
        const x = note(c, length, hz, amps, hold(length, 0.015, 0.03))
        c.put(x, note(c, length, hz * 1.26, amps, hold(length, 0.015, 0.03)), 0)
        c.far(dull(c, x, 1100), at, gain)
      }
      horn(392, 1.3, 0.16, 0.45)
      horn(392, 1.56, 0.4, 0.48)
      horn(330, 7.9, 0.55, 0.3)
      c.near(borrow(c, birds, 'pigeon'), 3.1, 0.34)
      c.near(borrow(c, birds, 'wings'), 5.5, 0.45)
      // the ventilation on the roof
      c.under(c.tone(98, [1, 0.5, 0.35, 0.2]), 0.02)
      c.under(
        c.peaks(c.train(14, [1, 0.6, 0.8], 0.3, 0.1), [
          [900, 5, 1],
          [1650, 7, 0.6],
        ]),
        0.012,
      )
      return [2.6, 0.5, 0.75]
    },
  ),

  place(
    'night-street-loop',
    'Side street at night',
    'nightst',
    10,
    'night, city, footsteps, street lamp, lonely',
    6.95,
    (c) => {
      c.bed(105, 0.6, 0.02)
      c.bed(500, 0.5, 0.009)
      // the lamp: its buzz falters
      const falter = (t: number) => ((t > 6.9 && t < 7.05) || (t > 7.2 && t < 7.26) ? 0.15 : 1)
      c.under(
        c.peaks(c.tone(100, [0.4, 1, 0.3, 0.8, 0.2, 0.6, 0.2, 0.5, 0.1, 0.4]), [[1200, 1, 1]], 0.5),
        0.013,
        falter,
      )
      steps(c, {
        from: 0.5,
        count: 11,
        pace: 0.56,
        hz: 290,
        gain: 0.8,
        click: 1.1,
        near: passing(11),
      })
      c.far(dull(c, borrow(c, homeAnimals, 'dog-bark'), 1100), 7.6, 0.2)
      c.far(dull(c, borrow(c, homeAnimals, 'dog-bark'), 1100), 8.25, 0.16)
      // a shutter's latch, and a motorbike streets away
      c.far(knock(c, 1450, 0.03, STEEL, 0.9), 9.1, 0.22)
      c.far(dull(c, borrow(c, machines, 'motorbike-pass'), 500), 3.4, 0.16)
      return [1.9, 0.4, 0.5]
    },
  ),

  place(
    'summer-meadow-loop',
    'Summer meadow',
    'meadow',
    9,
    'summer, grasshopper, skylark, bee, flowers',
    0.3,
    (c) => {
      wind(c, 600, 0.026, 7)
      // grasshoppers: a file drawn over an edge, a rattle that grows and stops
      const rasp = (at: number, length: number, rate: number, hz: number, gain: number) => {
        const p = c.part(length)
        const x = p.peaks(p.train(rate, [1, 0.8], 0.3, 0.1), [
          [hz, 2.5, 1],
          [hz * 1.45, 3, 0.7],
        ])
        c.near(
          p.shape(x, (t) => ramp(t, 0, length * 0.6) * (1 - ramp(t, length * 0.93, length))),
          at,
          gain,
        )
      }
      for (let k = 0; k < 6; k++) rasp(0.2 + 1.5 * k, 0.9, 46, 6300, 0.3)
      for (let k = 0; k < 9; k++) rasp(0.7 + k, 0.35, 62, 7900, 0.13)
      // a skylark: quick notes without a pause, high up
      let at = 0.8
      while (at < 6.4) {
        const top = c.some(2600, 5200)
        const length = c.some(0.035, 0.09)
        const same = 2 + Math.floor(4 * c.ev.next())
        const bend = c.some(0.75, 1.3)
        for (let k = 0; k < same; k++, at += length * 1.45)
          c.far(
            note(c, length, line([0, top], [length, top * bend]), [1, 0.06], swell(length)),
            at,
            0.075 * ramp(at, 0.6, 2.2),
          )
      }
      // a bumblebee comes past the ear
      const bee = c.part(3).pass(1.6, 0.35, 1.5, (p) =>
        p.peaks(
          p.tone(
            (t) => 178 + 9 * Math.sin(4 * t) + 5 * Math.sin(11 * t),
            [1, 0.8, 0.6, 0.45, 0.3, 0.25, 0.2, 0.15, 0.1],
          ),
          [[420, 1, 1]],
          0.6,
        ),
      )
      // it is not there at once
      c.near(c.part(3).shape(bee, hold(3, 0.9, 0.9)), 5.6, 0.12)
      return FIELD
    },
  ),

  place(
    'frozen-lake-loop',
    'Frozen lake',
    'frozlake',
    10,
    'ice, winter, cracking, cold, skating',
    7.25,
    (c) => {
      wind(c, 380, 0.04, 6)
      // a crack rings through the sheet of ice: its high notes arrive first, so it falls
      const ring = (at: number, top: number, bottom: number, length: number, gain: number) => {
        const fall: Curve = (t) => bottom + (top - bottom) * Math.exp(-t / (length * 0.11))
        c.far(note(c, length, fall, [1, 0.25, 0.08], hit(0.002, length * 0.2)), at, gain)
        c.far(
          note(c, length, (t) => 1.31 * fall(t), [1], hit(0.002, length * 0.13)),
          at,
          0.4 * gain,
        )
        c.far(burst(c.sr, c.ev, 3200, 0.8, 0.0004, 0.006), at, 0.3 * gain)
      }
      ring(1.1, 3600, 240, 1.3, 0.48)
      ring(1.5, 2900, 330, 0.9, 0.25)
      ring(4.4, 2400, 130, 1.7, 0.5)
      ring(7.9, 4200, 420, 0.9, 0.4)
      ring(8.15, 3300, 300, 1, 0.25)
      // the ice settles with a groan
      c.far(
        note(
          c,
          1.8,
          (t) => 92 - 14 * t + 5 * Math.sin(8 * t),
          [1, 0.7, 0.5, 0.35, 0.2],
          swell(1.8),
        ),
        5.4,
        0.3,
      )
      // somebody skates past
      for (let k = 0; k < 4; k++)
        c.near(
          sweep(c.sr, c.ev, 0.62, line([0, 2300], [0.6, 4300]), 1, swell(0.62, 0.8)),
          2 + 0.72 * k,
          0.28 * passing(4)(k),
        )
      return [2.4, 0.45, 0.5]
    },
  ),

  place(
    'windy-bridge-loop',
    'Windy bridge',
    'windbrid',
    9,
    'bridge, wind, cables, traffic, river',
    1.6,
    (c) => {
      const gust = wind(c, 420, 0.06, 7)
      // the cables sing at the pitch the wind gives them
      for (const [hz, g] of [
        [196, 0.05],
        [294, 0.035],
        [447, 0.02],
      ] as const)
        c.under(
          c.hiss('band', (t) => hz * (0.94 + 0.12 * gust(t)), 45),
          g,
          (t) => 0.15 + gust(t) ** 2,
        )
      // cars cross the joint in the deck: front axle, back axle, the plate under them
      for (const [at, g] of [
        [0.7, 0.8],
        [3.2, 0.55],
        [4.6, 0.9],
        [7.5, 0.6],
      ] as const)
        for (const [late, h] of [
          [0, 1],
          [0.15, 0.85],
        ] as const) {
          c.far(thump(c.sr, 120, 62, 0.003, 0.05), at + late, g * h)
          c.far(knock(c, 335, 0.05, STEEL, 0.9), at + late, 0.9 * g * h)
        }
      for (const at of [0.5, 4.4]) {
        const car = c.part(3).pass(19, 6, 0.6, (p) =>
          p.peaks(p.hiss('low', 3500), [
            [150, 1, 1.4],
            [800, 0.7, 1],
          ]),
        )
        c.near(dull(c, car, 2200), at, 0.26)
      }
      // a shackle strikes the rail
      for (const at of [2.1, 2.35, 6.2, 6.5, 6.7])
        c.far(knock(c, 1720, 0.12, STEEL, 0.5), at, c.some(0.18, 0.38))
      return [1.2, 0.25, 0.6]
    },
  ),

  place(
    'greenhouse-loop',
    'Greenhouse',
    'greenhs',
    9,
    'plants, garden, misting, dripping, tropical',
    8,
    (c) => {
      c.under(c.tone(66, [1, 0.6, 0.3, 0.15]), 0.012)
      c.bed(500, 0.5, 0.014)
      // the misters open with a click, hiss and close
      c.far(knock(c, 1900, 0.01, STEEL, 0.8), 1.98, 0.4)
      const mist = c.part(2.6)
      const valve: Curve = (t) => ramp(t, 0, 0.12) * (1 - ramp(t, 2, 2.6))
      c.far(mist.shape(mist.peaks(mist.hiss('high', 2500), [[5200, 0.7, 1]], 0.3), valve), 2, 0.2)
      c.far(knock(c, 1500, 0.012, STEEL, 0.8), 4.15, 0.3)
      // drops on broad leaves, more of them after the mist, and in a can
      const leaf = takes(9, () => {
        const x = svf(burst(c.sr, c.ev, c.some(420, 900), 2.2, 0.0008, 0.011), c.sr, 'low', 2500)
        return c.put(x, thump(c.sr, 260, 190, 0.002, 0.008).slice(0, x.length), 0, 0.4)
      })
      const after: Curve = (t) => (t > 3.5 ? Math.exp(-(t - 3.5) / 3) : 0.25)
      c.under(scatter(c, leaf, 11, 1.4, after), 0.05)
      for (const at of [0.6, 2.9, 5.2, 7.5]) c.far(drip(c, c.some(1000, 1150), 0.03), at, 0.35)
      for (const [at, hz] of [
        [6.3, 1750],
        [8.4, 2100],
      ] as const)
        c.far(knock(c, hz, 0.03, GLASS, 0.6), at, 0.22)
      return [0.9, 0.3, 0.3]
    },
  ),

  place(
    'japanese-garden-loop',
    'Garden with bamboo',
    'bamboo',
    10,
    'japan, bamboo, water, zen, calm',
    6.2,
    (c) => {
      brook(c, 0.03, 20)
      // the pipe of bamboo fills, tips, empties and falls back on its stone
      const tock = (at: number, gain: number) => {
        c.far(
          struck(
            c.sr,
            [
              [410, 1, 0.055],
              [905, 0.7, 0.03],
              [1490, 0.4, 0.018],
              [2380, 0.2, 0.01],
            ],
            0.0006,
          ),
          at,
          gain,
        )
        c.far(burst(c.sr, c.ev, 1500, 0.8, 0.0005, 0.004), at, 0.35 * gain)
      }
      const spout: Curve = (t) => ramp(t, 4.0, 4.2) * (1 - ramp(t, 4.5, 4.95))
      c.under(
        scatter(
          c,
          takes(8, (k) => drip(c, 500 + 130 * k, 0.012)),
          60,
          1.2,
          spout,
        ),
        0.035,
      )
      tock(5.2, 1)
      tock(5.42, 0.3)
      tock(5.55, 0.12)
      // a small iron bell under the eaves
      for (const [at, g] of [
        [1.4, 0.3],
        [1.9, 0.18],
        [7.8, 0.26],
      ] as const)
        c.far(
          struck(
            c.sr,
            [
              [2640, 1, 0.9],
              [2641.1, 0.5, 0.8],
              [6900, 0.3, 0.2],
            ],
            0.0005,
          ),
          at,
          g,
        )
      const gust = wind(c, 520, 0.012, 5)
      leaves(c, 0.012, gust, 3000, 6500)
      // one warbler: a long level note, then a turn
      const song = line([0, 1650], [0.85, 1660], [0.9, 2500], [1, 3700], [1.08, 2400], [1.3, 2900])
      const loud: Curve = (t) => ramp(t, 0, 0.7) * (1 - ramp(t, 0.84, 0.88)) + swell(0.42)(t - 0.88)
      c.far(note(c, 1.3, song, [1, 0.04], loud), 2.7, 0.2)
      return [1.3, 0.22, 0.6]
    },
  ),

  place(
    'marina-night-loop',
    'Boats at their moorings',
    'moorings',
    9,
    'marina, masts, mooring, water, evening',
    2.7,
    (c) => {
      wind(c, 360, 0.04, 6, 0.4)
      // small waves slap the hulls
      for (const at of c.spread(8, 0.6)) {
        const g = c.some(0.25, 0.6)
        c.near(sweep(c.sr, c.ev, 0.5, line([0, 700], [0.4, 380]), 1, swell(0.5, 0.6)), at, 0.4 * g)
        c.near(drip(c, c.some(210, 330), 0.05), at + 0.12, 0.6 * g)
        c.near(drip(c, c.some(420, 700), 0.025), at + 0.27, 0.35 * g)
      }
      // wires beat on the hollow masts, each mast its own note
      for (const [hz, from, pace] of [
        [905, 0.4, 0.82],
        [1130, 1.1, 1.125],
        [1390, 0.2, 1.5],
      ] as const)
        for (let at = from; at < 9; at += pace)
          c.far(knock(c, hz, 0.17, STEEL, 0.4), at + 0.09 * c.ev.next(), c.some(0.08, 0.3))
      // a mooring line takes the strain
      c.near(creak(c, 1.1, line([0, 32], [0.6, 58], [1.1, 36]), 240), 3.6, 0.4)
      c.near(creak(c, 0.8, line([0, 50], [0.8, 34]), 290), 7.1, 0.3)
      c.far(thump(c.sr, 130, 80, 0.006, 0.06), 5.6, 0.5)
      return FIELD
    },
  ),
]
