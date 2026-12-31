// SPDX-License-Identifier: Apache-2.0
/** Stings: cartoon and party sounds. */
import { hit, shape, svf, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { midi, TAU, type Mode } from './kit'
import { glide, harmonics, held, sound } from './stings-kit'

export const cartoon: Sfx1Module[] = [
  sound(
    'tiptoe',
    'Tiptoe',
    'tiptoe',
    'cartoon',
    2.1,
    'sneak, tiptoe, pizzicato, quiet, mischief',
    (k) => {
      const out = k.buf()
      for (const [i, note] of [45, 52, 46, 53, 47, 54, 51].entries()) {
        const at = i * 0.25 + (i % 2 ? 0.015 : 0)
        k.add(out, k.pluck(0.5, midi(note), 0.09, 0.3, 1), at, i % 2 ? 0.75 : 1)
        k.add(out, k.hiss(0.06, 'band', 330, 1.5, hit(0.001, 0.012)), at, 0.3)
      }
      k.add(out, k.pluck(0.3, midi(75), 0.06, 0.4), 1.75, 0.8)
      return k.room(out, 0.14, 0.5)
    },
  ),
  // hand drums stand for the legs going round before the runner shoots off
  sound(
    'running-feet',
    'Running feet blur',
    'runfeet',
    'cartoon',
    1.6,
    'run, bongos, chase, scramble, fast',
    (k) => {
      const out = k.buf()
      let gap = 0.1
      let i = 0
      for (let at = 0; at < 1.05; at += gap) {
        k.add(out, k.drum((i % 2 ? 292 : 405) * (1 + 0.25 * at), 0.034, 0.5), at, i % 4 ? 0.7 : 1)
        gap = Math.max(0.044, gap * 0.94)
        i++
      }
      const dash = k.hiss(0.55, 'band', glide(500, 4200, 0.45), 1.6, swell(0.55, 0.6))
      return k.room(k.add(out, dash, 1.02, 1.5), 0.1, 0.4)
    },
  ),
  sound(
    'cartoon-fall',
    'Cartoon fall',
    'carfall',
    'cartoon',
    2.7,
    'fall, whistle, cliff, crash, thump',
    (k) => {
      const fall = glide(1900, 330, 1.95, 1.35)
      const out = k.buf()
      const whistle = k.tone(
        1.98,
        (t) => fall(t) * (1 + 0.012 * Math.sin(TAU * 7 * t)),
        (t) => held(1.98, 0.05, 0.04)(t) * (1 - 0.3 * t),
        [1, 0.08, 0.05],
      )
      k.add(out, whistle, 0, 0.4)
      k.add(out, k.hiss(1.98, 'band', fall, 9, held(1.98, 0.05, 0.05)), 0, 0.35)
      const thump = k.drum(74, 0.12, 0.6)
      k.add(thump, k.hiss(0.4, 'low', 650, 0.7, hit(0.002, 0.07)), 0, 1.6)
      k.add(out, k.drive(thump, 2), 2.06, 1.1)
      for (let i = 0; i < 9; i++)
        k.add(
          out,
          k.modes(0.1, k.between(350, 1100), [
            [1, 1, 0.012],
            [2.3, 0.4, 0.006],
          ]),
          2.15 + 0.4 * k.rng.next(),
          0.22,
        )
      return k.room(out, 0.1, 0.5)
    },
  ),
  sound(
    'eye-blink',
    'Eyes blink',
    'eyeblink',
    'cartoon',
    0.5,
    'blink, eyes, plink, cute, xylophone',
    (k) => {
      const out = k.buf()
      // a xylophone bar is tuned 1 : 3
      for (const [at, f, g] of [
        [0, 1568, 0.8],
        [0.105, 2349, 1],
      ] as const) {
        k.add(
          out,
          k.modes(0.35, f, [
            [1, 1, 0.05],
            [3, 0.35, 0.018],
            [6.1, 0.12, 0.008],
          ]),
          at,
          g,
        )
        k.add(out, k.hiss(0.02, 'band', 3800, 1, hit(0.0004, 0.003)), at, 0.3)
      }
      return out
    },
  ),
  // loose cheeks: a rubbery tone thrown side to side, slapping at each end of the swing
  sound(
    'head-shake',
    'Head shake',
    'headshak',
    'cartoon',
    1.2,
    'shake, head, dizzy, confused, wake',
    (k) => {
      const out = k.buf()
      const rate = (t: number) => 15.5 - 6 * t
      const f = (t: number) =>
        330 * 2 ** (0.62 * Math.sin(TAU * (15.5 * t - 3 * t * t)) * (1 - 0.4 * t))
      k.add(out, k.tone(k.s, f, held(1.1, 0.01, 0.45), [1, 0.45, 0.2, 0.1]), 0, 0.5)
      let side = 0
      for (let at = 0.012; at < 1; at += 0.5 / rate(at)) {
        const slap = k.hiss(0.05, 'band', side++ % 2 ? 720 : 1150, 1.6, hit(0.002, 0.012))
        k.add(out, slap, at, 1.3 * (1 - 0.65 * at))
      }
      return k.room(out, 0.08, 0.3)
    },
  ),
  // a small reed in soft plastic: a hard squeeze, then the weaker breath back in
  sound(
    'squeaky-toy',
    'Squeaky toy',
    'squeaker',
    'objects',
    0.75,
    'squeak, toy, dog, squeeze, funny',
    (k) => {
      const out = k.buf()
      const press = (t: number) => 1150 + 900 * swell(0.3, 0.6)(t)
      const reed = [1, 0.75, 0.6, 0.35, 0.3, 0.15, 0.1]
      k.add(out, k.tone(0.26, press, held(0.26, 0.012, 0.05), reed), 0, 0.6)
      k.add(
        out,
        k.tone(0.3, glide(1500, 980, 0.3), held(0.3, 0.05, 0.16), [1, 0.4, 0.3, 0.1]),
        0.36,
        0.28,
      )
      const air = (t: number) =>
        t < 0.31 ? held(0.28, 0.01, 0.06)(t) : 0.5 * held(0.38, 0.05, 0.2)(t - 0.31)
      k.add(out, k.hiss(0.7, 'band', 3600, 1.2, air), 0, 0.22)
      return k.room(out, 0.06, 0.25)
    },
  ),
  // a lower, broader reed than the squeaky toy's, in a hollow body that shapes a "quack"
  sound(
    'rubber-duck',
    'Rubber duck',
    'rubduck',
    'objects',
    1,
    'duck, bath, toy, quack, squeak',
    (k) => {
      const out = k.buf()
      for (const [at, length, top] of [
        [0, 0.24, 760],
        [0.4, 0.34, 700],
      ] as const) {
        const flutter = k.wander(30, 60)
        const f = (t: number) =>
          (430 + (top - 430) * swell(length * 1.15, 0.55)(t)) * (1 + 0.02 * flutter(t))
        const x = k.tone(length, f, held(length, 0.014, 0.07), harmonics(16, 0.35))
        k.add(
          out,
          k.resonate(x, [
            [1150, 4, 1],
            [2350, 6, 0.9],
            [3900, 5, 0.35],
          ]),
          at,
        )
        k.add(out, k.hiss(0.16, 'band', 1700, 2, held(0.16, 0.05, 0.1)), at + length, 0.12)
      }
      return k.room(out, 0.08, 0.3)
    },
  ),
  // something soft and wet: air pressed out through liquid, many small bubbles close together
  sound('squish', 'Squish', 'squish', 'cartoon', 0.7, 'squish, slime, wet, step, gross', (k) => {
    const press = (t: number) => 380 + 1300 * swell(0.5, 0.7)(t)
    const wet = k.grains(k.s, (t) => 500 + 1400 * swell(0.5, 0.6)(t), 0.0018)
    const out = shape(svf(wet, k.sr, 'band', press, 2.2), k.sr, held(0.55, 0.03, 0.2))
    for (let i = 0; i < 34; i++) {
      const u = k.rng.next() ** 0.8
      k.add(
        out,
        k.bubble(k.between(280, 620) * (1 + 1.2 * u), 1.1),
        0.02 + 0.5 * u,
        0.25 * k.between(0.3, 1),
      )
    }
    return k.add(out, k.tone(0.3, glide(150, 85, 0.2), hit(0.012, 0.06)), 0.01, 0.6)
  }),
  // a coil spring landing again and again, each hop lower and so sooner
  sound(
    'springy-bounces',
    'Springy bounces',
    'springy',
    'cartoon',
    2.35,
    'bounce, spring, hop, jump, boing',
    (k) => {
      const out = k.buf()
      let at = 0
      let gap = 0.52
      for (let i = 0; i < 9; i++) {
        const f0 = 128 * 1.1 ** i
        const up = gap * 0.9
        const twang = (t: number) =>
          f0 *
          (1 + 0.9 * Math.min(1, t / up)) *
          (1 + 0.16 * Math.exp(-t / 0.12) * Math.sin(TAU * 21 * t))
        const x = k.tone(gap * 1.1, twang, hit(0.003, gap * 0.36), harmonics(12, 0.55))
        k.add(
          out,
          k.resonate(x, [
            [620, 2, 1],
            [1500, 4, 0.7],
            [2700, 5, 0.3],
          ]),
          at,
          0.85 ** i,
        )
        k.add(out, k.hiss(0.04, 'band', 420, 1.2, hit(0.001, 0.009)), at, 0.8 * 0.85 ** i)
        at += gap
        gap *= 0.79
      }
      return k.room(out, 0.1, 0.4)
    },
  ),
  // tread blocks stick and slip near 1 kHz; the pitch sags as the car slows down
  sound(
    'brake-skid',
    'Brakes skid',
    'skid',
    'cartoon',
    1.8,
    'car, brakes, tyres, screech, stop',
    (k) => {
      const drift = k.wander(3, 9)
      const grit = k.wander(40, 90)
      const sag = glide(1180, 790, 1.45, 1.6)
      const f = (t: number) => sag(t) * (1 + 0.035 * drift(t) + 0.02 * grit(t))
      const on = (t: number) => held(1.5, 0.05, 0.16)(t) * (0.8 + 0.2 * drift(t))
      const out = k.tone(k.s, f, on, harmonics(9, 0.9))
      k.add(
        out,
        k.tone(k.s, (t) => f(t) * 1.37, on, [1, 0.4, 0.2]),
        0,
        0.45,
      )
      k.add(out, k.hiss(k.s, 'band', f, 5, on), 0, 1.1)
      k.add(out, k.hiss(k.s, 'low', 480, 0.7, on), 0, 0.5)
      k.add(out, k.drum(88, 0.06, 0.3), 1.5, 0.6)
      return k.room(out, 0.12, 0.6)
    },
  ),
  // a pull switch and the bright idea
  sound(
    'idea-bulb',
    'Light bulb idea',
    'ideabulb',
    'cartoon',
    1.5,
    'idea, light bulb, eureka, solution, ding',
    (k) => {
      const out = k.buf()
      for (const [at, g] of [
        [0, 1],
        [0.028, 0.6],
      ] as const)
        k.add(
          out,
          k.modes(0.05, 2100, [
            [1, 1, 0.004],
            [1.9, 0.7, 0.003],
            [0.33, 0.5, 0.006],
          ]),
          at,
          g,
        )
      for (const [f, g] of [
        [2093, 1],
        [2637, 0.45],
        [4186, 0.25],
      ] as const)
        k.add(
          out,
          k.modes(1.3, f, [
            [1, 1, 0.42],
            [1.0015, 0.6, 0.45],
            [2.756, 0.2, 0.16],
          ]),
          0.14,
          0.6 * g,
        )
      return k.room(out, 0.16, 0.9, 7000)
    },
  ),
  // a plunger over the bell of the trombone opens and shuts on every note
  sound(
    'sad-trombone',
    'Sad trombone',
    'sadbone',
    'cartoon',
    3.3,
    'sad, trombone, lose, wah, disappointed',
    (k) => {
      const out = k.buf()
      for (const [at, length, note] of [
        [0, 0.36, 57],
        [0.44, 0.36, 55],
        [0.88, 0.36, 54],
        [1.32, 1.8, 50],
      ] as const) {
        const last = length > 1
        const sigh = (t: number) =>
          1 - 0.05 * (t / length) ** 2 + 0.03 * Math.min(1, t / 0.6) * Math.sin(TAU * 5 * t)
        const f = (t: number) =>
          midi(note) * (1 - 0.03 * Math.exp(-t / 0.03)) * (last ? sigh(t) : 1)
        const x = k.tone(length, f, held(length, 0.04, last ? 0.6 : 0.1), harmonics(22, 0.5))
        const plunger = (t: number) =>
          last ? 0.5 - 0.5 * Math.cos(TAU * 2.5 * Math.min(t, 1.6)) : swell(length, 0.8)(t)
        const muted = svf(x, k.sr, 'band', (t) => 380 + 950 * plunger(t), 2.4)
        k.add(out, k.add(muted, svf(x, k.sr, 'low', 420), 0, 0.5), at, 0.8)
      }
      return k.room(out, 0.18, 0.8)
    },
  ),
  // a hummed tune with a paper membrane buzzing on it: the voice's pitch, the membrane's edge
  sound('kazoo-tune', 'Kazoo', 'kazoo', 'music', 2, 'kazoo, silly, hum, party, tune', (k) => {
    const notes = [67, 71, 69, 66, 74, 71]
    const step = 0.2
    const wobble = k.wander(6, 14)
    const index = (t: number) => Math.min(notes.length - 1, Math.floor(t / step))
    const f = (t: number) => {
      const i = index(t)
      const goal = notes[i]!
      const slide = Math.exp(-(t - i * step) / 0.014)
      const note = goal + ((notes[i - 1] ?? 63) - goal) * slide
      return midi(note + 0.1 * wobble(t) + (t > 1.2 ? 0.28 * Math.sin(TAU * 5.8 * t) : 0))
    }
    const tongue = (t: number) =>
      held(1.85, 0.02, 0.12)(t) * (1 - 0.6 * Math.exp(-(t - index(t) * step) / 0.018))
    const x = k.tone(k.s, f, tongue, harmonics(30, 0.2))
    const buzz = k.resonate(x, [
      [780, 2.5, 1],
      [1900, 4, 0.5],
      [3300, 3, 0.55],
      [5200, 3, 0.25],
    ])
    k.add(buzz, k.hiss(k.s, 'band', 3400, 1, tongue), 0, 0.12)
    return k.room(buzz, 0.06, 0.3)
  }),
  // three breaths into a balloon: the skin tightens, so each one sounds higher and shorter
  sound(
    'balloon-inflate',
    'Balloon inflate',
    'inflate',
    'objects',
    2.9,
    'balloon, blow, inflate, air, grow',
    (k) => {
      const out = k.buf()
      for (const [i, at] of [0, 1, 1.95].entries()) {
        const s = 0.8 - 0.06 * i
        const cavity = 620 * 1.3 ** i
        const on = held(s, 0.09, 0.2)
        const air = k.hiss(s, 'band', glide(cavity, cavity * 1.35, s), 3, on)
        k.add(air, k.hiss(s, 'band', glide(2300 + 500 * i, 3300 + 500 * i, s), 1.3, on), 0, 0.5)
        k.add(out, air, at, 1.3)
        const rub = k.slips(s, (t) => 60 + 120 * t + 40 * i, 0.4)
        k.add(
          out,
          shape(
            k.resonate(rub, [
              [900 + 250 * i, 14, 1],
              [1700 + 400 * i, 12, 0.6],
            ]),
            k.sr,
            on,
          ),
          at,
          1.4,
        )
        k.add(out, k.hiss(0.14, 'band', 1300, 1, held(0.14, 0.03, 0.09)), at + s, 0.18)
      }
      return k.room(out, 0.06, 0.3)
    },
  ),
  // the skin tears faster than sound crosses it: one pressure step, then only the room
  sound(
    'balloon-burst',
    'Balloon burst',
    'ballburs',
    'objects',
    0.7,
    'balloon, pop, bang, burst, party',
    (k) => {
      const out = k.hiss(k.s, 'high', 500, 0.7, hit(0.0003, 0.007))
      k.add(
        out,
        k.tone(0.1, (t) => 160 + 420 * Math.exp(-t / 0.004), hit(0.0004, 0.014)),
        0,
        1.4,
      )
      k.add(out, k.hiss(0.2, 'band', 1500, 0.8, hit(0.0005, 0.02)), 0, 0.7)
      return k.room(k.drive(out, 3.5), 0.4, 0.55, 6000)
    },
  ),
  // the neck flaps like lips: a rude buzz that wanders while the pressure lasts, then sputters
  sound(
    'balloon-deflate',
    'Balloon deflate',
    'deflate',
    'objects',
    2.4,
    'balloon, deflate, raspberry, fly, whoopee',
    (k) => {
      const path = k.wander(0.8, 3)
      const shake = k.wander(12, 30)
      const f = (t: number) =>
        (430 + 150 * path(t)) * (1 + 0.06 * shake(t)) * (t > 1.7 ? 1 - 0.7 * (t - 1.7) : 1)
      const flap = (t: number) =>
        held(2.35, 0.02, 0.3)(t) *
        (0.55 + 0.45 * Math.tanh(3 * Math.sin(TAU * (34 - 4.5 * t) * t) + 2.4 - 1.6 * t))
      const x = k.tone(k.s, f, flap, harmonics(24, 0.3))
      const out = k.resonate(x, [
        [900, 1.6, 1],
        [2100, 3, 0.6],
        [3800, 3, 0.35],
      ])
      k.add(out, k.hiss(k.s, 'band', 4200, 0.9, flap), 0, 0.25)
      return k.room(out, 0.06, 0.3)
    },
  ),
]

export const festive: Sfx1Module[] = [
  // seen from the ground: lift charge, climbing tail, the burst, then hundreds of crackling stars
  sound(
    'firework',
    'Firework',
    'firework',
    'objects',
    3.5,
    'firework, new year, burst, celebrate, crackle',
    (k) => {
      const out = k.buf()
      k.add(out, k.hiss(0.3, 'low', 380, 0.8, hit(0.003, 0.06)), 0, 0.9)
      const climb = (t: number) => (0.15 + 0.85 * (t / 1.05)) * held(1.05, 0.05, 0.06)(t)
      k.add(out, k.hiss(1.05, 'band', glide(1100, 2500, 1.05), 6, climb), 0.04, 0.35)
      k.add(out, k.tone(1.05, glide(950, 2050, 1.05), climb, [1, 0.1]), 0.04, 0.05)
      const boom = k.tone(1, (t) => 52 + 75 * Math.exp(-t / 0.04), hit(0.002, 0.2), [1, 0.35, 0.15])
      k.add(
        boom,
        k.hiss(1, 'low', (t) => 260 + 2800 * Math.exp(-t / 0.05), 0.7, hit(0.001, 0.14)),
        0,
        2,
      )
      k.add(out, k.drive(boom, 2), 1.14, 1)
      const stars = k.grains(2.1, (t) => 160 * swell(2.1, 0.55)(t), 0.0035)
      k.add(out, svf(stars, k.sr, 'band', 3100, 0.8), 1.35, 1.3)
      return k.room(out, 0.32, 1.9, 2600)
    },
  ),
  // a braided string: the fuse lights the next one before the last has died away
  sound(
    'firecrackers',
    'Firecrackers',
    'crackers',
    'objects',
    2.8,
    'firecrackers, chinese new year, bang, festival, celebrate',
    (k) => {
      const fuse = held(2.3, 0.02, 0.3)
      const powder = k.apart()
      const out = powder.hiss(k.s, 'band', 5000, 1, (t) => 0.03 * fuse(t))
      let at = 0
      while (at < 2.35) {
        const bang = powder.hiss(
          0.09,
          'low',
          k.between(2600, 7500),
          0.7,
          hit(0.0004, k.between(0.005, 0.011)),
        )
        k.add(bang, k.tone(0.06, k.between(160, 330), hit(0.0008, 0.008)), 0, 0.8)
        k.add(out, k.drive(bang, 2.5), at, k.between(0.35, 1))
        at += k.rng.next() < 0.6 ? k.between(0.018, 0.05) : k.between(0.06, 0.13)
      }
      return k.room(out, 0.3, 0.7)
    },
  ),
  // the cork, the gush of foam, then the fizz: thousands of bubbles bursting at the surface
  sound(
    'champagne',
    'Champagne',
    'champagn',
    'kitchen',
    2.8,
    'champagne, toast, fizz, new year, party',
    (k) => {
      const out = k.buf()
      k.add(
        out,
        k.tone(0.25, (t) => 400 + 620 * Math.exp(-t / 0.006), hit(0.001, 0.028), [1, 0.3, 0.12]),
        0,
        1,
      )
      k.add(out, k.hiss(0.05, 'high', 1200, 0.7, hit(0.0004, 0.005)), 0, 0.6)
      const gush = (t: number) => (1 - Math.exp(-t / 0.03)) * Math.exp(-t / 0.3)
      k.add(out, k.hiss(1.4, 'band', glide(1700, 4300, 0.8), 0.8, gush), 0.02, 0.7)
      const fizz = k.grains(2.75, (t) => 2600 * Math.min(1, t / 0.3) * Math.exp(-t / 1.6), 0.0005)
      k.add(out, svf(fizz, k.sr, 'band', 5200, 0.6), 0.05, 0.7)
      for (let i = 0; i < 26; i++)
        k.add(out, k.bubble(k.between(500, 1500), 0.3), 0.25 + 1.5 * k.rng.next(), 0.12)
      return k.room(out, 0.08, 0.4, 6000)
    },
  ),
  // a reed at the mouthpiece and a paper tube that unrolls, flaps and rolls back
  sound(
    'party-horn',
    'Party horn',
    'partyhrn',
    'objects',
    1.2,
    'party, horn, birthday, blowout, celebrate',
    (k) => {
      const flap = k.wander(35, 60)
      const pitch = (t: number) =>
        t < 0.8 ? 345 + 60 * (1 - Math.exp(-t / 0.07)) : 405 - 330 * (t - 0.8)
      const on = (t: number) => held(1.05, 0.02, 0.2)(t) * (1 + 0.25 * flap(t))
      const x = k.tone(k.s, (t) => pitch(t) * (1 + 0.012 * flap(t)), on, harmonics(26, 0.25))
      const out = k.resonate(x, [
        [820, 2, 0.8],
        [1650, 3, 1],
        [3100, 3, 0.6],
      ])
      const paper = k.grains(k.s, (t) => (t < 0.2 || (t > 0.85 && t < 1.12) ? 420 : 25), 0.0014)
      k.add(out, svf(paper, k.sr, 'band', 2600, 0.8), 0, 1.5)
      return k.room(out, 0.12, 0.5)
    },
  ),
  sound(
    'confetti-popper',
    'Confetti popper',
    'confetti',
    'objects',
    1.8,
    'confetti, popper, party, surprise, celebrate',
    (k) => {
      const pop = k.hiss(0.3, 'band', 1300, 0.5, hit(0.0004, 0.012))
      k.add(
        pop,
        k.tone(0.2, (t) => 210 + 260 * Math.exp(-t / 0.008), hit(0.0006, 0.022)),
        0,
        0.8,
      )
      const out = k.add(k.buf(), k.drive(pop, 2.5), 0, 0.7)
      k.add(out, k.hiss(0.5, 'band', glide(3500, 1500, 0.4), 0.8, hit(0.01, 0.1)), 0.01, 0.5)
      // paper pieces turning over as they come down
      const flakes = k.grains(1.6, (t) => 330 * Math.min(1, t / 0.12) * Math.exp(-t / 0.5), 0.0045)
      k.add(out, svf(flakes, k.sr, 'band', 3600, 0.9), 0.12, 0.75)
      return k.room(out, 0.18, 0.6, 6000)
    },
  ),
  // paper tears fibre by fibre: a crackle whose rate follows the hand
  sound(
    'gift-unwrap',
    'Gift unwrap',
    'unwrap',
    'objects',
    2.7,
    'gift, present, paper, tear, birthday',
    (k) => {
      const out = k.buf()
      for (const [at, s, lo, hi, g] of [
        [0, 0.34, 1700, 3600, 1],
        [0.52, 0.62, 1500, 4800, 1.1],
        [1.36, 0.3, 2100, 4200, 0.9],
      ] as const) {
        const tear = k.grains(s, (t) => 900 + 3800 * (t / s), 0.0009)
        k.add(
          out,
          shape(svf(tear, k.sr, 'band', glide(lo, hi, s), 0.8), k.sr, held(s, 0.03, 0.05)),
          at,
          g,
        )
      }
      const hands = k.wander(1.2, 4)
      const rate = (t: number) =>
        (t > 1.6 ? 130 : 28) * Math.max(0.15, 1 + hands(t)) * Math.min(1, (k.s - t) / 0.4)
      k.add(
        out,
        k.resonate(k.grains(k.s, rate, 0.0024), [
          [1300, 1.5, 0.6],
          [3000, 1.2, 1],
          [6200, 1.2, 0.6],
        ]),
        0,
        1.1,
      )
      return k.room(out, 0.06, 0.3, 6000)
    },
  ),
  // close breath, the flame's flutter while it holds, and the wick's last sizzle
  sound(
    'candle-blow',
    'Candle blown out',
    'candle',
    'objects',
    1.2,
    'candle, blow, birthday, wish, breath',
    (k) => {
      const gust = k.wander(10, 26)
      const breath = (t: number) => held(0.62, 0.05, 0.3)(t) * (1 + 0.25 * gust(t))
      const out = k.hiss(k.s, 'band', (t) => 950 + 700 * breath(t), 0.8, breath)
      k.add(
        out,
        k.hiss(
          k.s,
          'low',
          260,
          0.8,
          (t) => breath(t) * (1 + 0.8 * Math.sin(TAU * 23 * t + 3 * gust(t))),
        ),
        0,
        1.5,
      )
      k.add(out, k.hiss(k.s, 'high', 3500, 0.7, breath), 0, 0.12)
      const wick = k.grains(0.6, (t) => 420 * Math.exp(-t / 0.16), 0.0007)
      return k.add(out, svf(wick, k.sr, 'high', 4500), 0.5, 0.35)
    },
  ),
  // a big barrel drum with rim strokes, a pair of cymbals and a small gong; four bars
  sound(
    'lion-dance-loop',
    'Lion dance drums',
    'liondanc',
    'music',
    6.4,
    'lion dance, chinese new year, drums, festival, parade',
    (k) => {
      const out = k.buf()
      const drum = 'D..dD.d.DdDdD.r.D..dD.d.rrD.D.r.'
      const cymbals = 'C...C...C.C.C...C...C...c.c.C...'
      const rim: Mode[] = [
        [1, 1, 0.012],
        [1.7, 0.7, 0.008],
        [2.9, 0.4, 0.005],
      ]
      for (let i = 0; i < 64; i++) {
        // the join falls in the first stroke's decay, not in a silence
        const at = 6.3 + i * 0.1
        const beat = drum[i % 32]!
        if (beat === 'D') k.around(out, k.drum(98, 0.15, 1.1), at, 1)
        if (beat === 'd') k.around(out, k.drum(118, 0.08, 1), at, 0.55)
        if (beat === 'r' || (i > 56 && i % 2)) k.around(out, k.modes(0.1, 940, rim), at, 0.6)
        const clash = cymbals[i % 32]!
        if (clash !== '.') k.around(out, k.crash(0.7, clash === 'C' ? 0.16 : 0.05, 560), at, 0.6)
        if (i % 16 !== 0) continue
        // a small gong's pitch rises a little after the stroke
        const gong = k.tone(
          1.4,
          (t) => 415 * (1.05 - 0.05 * Math.exp(-t / 0.09)),
          hit(0.003, 0.34),
          [1, 0.5, 0.35, 0.2, 0.12],
        )
        k.around(out, gong, at, 0.3)
      }
      return k.room(k.drive(out, 1.4), 0.2, 0.7, 5000, true)
    },
  ),
]
