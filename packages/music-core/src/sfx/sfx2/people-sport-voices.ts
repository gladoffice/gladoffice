// SPDX-License-Identifier: Apache-2.0
/** People heard from a mouth or in a crowd: applause, crowds, whistling, breath and voice. */
import { renderClap } from '../clap'
import { CLAP_TYPES } from '../claps'
import { buffer, hit, mix, noise, shape, svf, swell, tone } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import {
  between,
  burst,
  cycle,
  fork,
  glide,
  hold,
  level,
  pick,
  ramp,
  room,
  soft,
  sound,
  struck,
  sweep,
  thump,
  waver,
  type Curve,
} from './kit'
import {
  AH,
  OH,
  OO,
  EH,
  UH,
  tract,
  breath,
  voice,
  clapField,
  crowd,
  whistle,
} from './people-sport-kit'

export const voices: Sfx1Module[] = [
  sound(
    'people',
    'applause-small',
    'Small applause',
    3,
    ['clapping', 'few', 'polite', 'audience', 'hands'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let person = 0; person < 6; person++) {
        const type = CLAP_TYPES[person % 3]!
        const clap = renderClap(type, sr, rng)
        // the same hands, a little flatter or more cupped each time
        const hands = [1, 1.06, 0.95].map((k) =>
          Float64Array.from({ length: Math.floor((clap.length - 1) / k) }, (_, i) => {
            const j = Math.floor(i * k)
            return clap[j]! + (clap[j + 1]! - clap[j]!) * (i * k - j)
          }),
        )
        const beat = between(rng, 0.21, 0.31)
        const near = between(rng, 0.45, 1)
        const stop = between(rng, 2.1, 2.7)
        for (let t = person * 0.035; t < stop; t += beat * between(rng, 0.93, 1.07))
          mix(
            out,
            pick(rng, hands),
            sr,
            t,
            near * between(rng, 0.75, 1) * (1 - 0.6 * ramp(t, 1.4, stop)),
          )
      }
      return soft(room(out, sr, 0.6, 0.4), 2.5)
    },
  ),

  sound(
    'people',
    'ovation',
    'Big ovation',
    3.5,
    ['applause', 'cheer', 'audience', 'concert', 'crowd', 'hall'],
    (sr, rng, seconds) => {
      const amp: Curve = (t) => (0.55 + 0.45 * ramp(t, 0, 1.1)) * (1 - ramp(t, 2.7, 3.5))
      const out = level(clapField(sr, rng, seconds, 420, amp))
      const fans = crowd(
        sr,
        rng,
        seconds,
        [
          [AH, 1.1],
          [OO, 1.2],
          [OH, 1.15],
          [AH, 1.25],
        ],
        26,
        () => {
          const [at, long] = [between(rng, 0, 1.9), between(rng, 0.6, 1.4)]
          const high = between(rng, 230, 520)
          const bend = waver(rng, 0.012)
          const f0: Curve = (t) => high * (1 + 0.25 * swell(long)(t)) * bend(t)
          return {
            at,
            long,
            f0,
            amp: hold(long, 0.12, 0.35),
            airy: 0.35,
            gain: between(rng, 0.05, 0.16),
          }
        },
      )
      mix(out, fans, sr)
      for (const at of [0.7, 1.75])
        mix(
          out,
          whistle(sr, rng, 0.5, glide(1900, 2700, 0.4), hold(0.5, 0.05, 0.12), 0.2),
          sr,
          at,
          0.22,
        )
      room(out, sr, 1.9, 0.75)
      return shape(out, sr, (t) => 1 - 0.8 * ramp(t, 2.8, 3.5))
    },
  ),

  sound(
    'people',
    'slow-clap',
    'Slow clap',
    3.2,
    ['clapping', 'sarcastic', 'applause', 'one person', 'hands'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let i = 0; i < 4; i++)
        mix(
          out,
          renderClap(CLAP_TYPES[1]!, sr, rng),
          sr,
          0.004 + i * 0.74 + between(rng, 0, 0.02),
          0.85 + 0.05 * i,
        )
      return soft(room(out, sr, 1.5, 0.4), 5)
    },
  ),

  sound(
    'people',
    'clap',
    'Clap',
    0.6,
    ['hands', 'single', 'attention', 'one'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      mix(out, renderClap(CLAP_TYPES[2]!, sr, rng), sr, 0.002)
      return soft(room(out, sr, 0.5, 0.3), 4)
    },
  ),

  sound(
    'people',
    'finger-snap',
    'Finger snap',
    0.5,
    ['fingers', 'click', 'idea', 'instant', 'hand'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // the finger slides off the thumb, then hits the palm
      mix(
        out,
        sweep(sr, rng, 0.03, 3200, 1, (t) => (t / 0.03) ** 2),
        sr,
        0,
        0.05,
      )
      mix(
        out,
        struck(
          sr,
          [
            [1720, 1, 0.0075],
            [2650, 0.55, 0.005],
            [4300, 0.3, 0.003],
            [640, 0.25, 0.006],
          ],
          0.0002,
        ),
        sr,
        0.03,
      )
      mix(out, burst(sr, rng, 2300, 0.9, 0.0004, 0.004), sr, 0.03, 0.7)
      return soft(room(out, sr, 0.45, 0.4, 0.3), 2)
    },
  ),

  sound(
    'people',
    'crowd-cheer',
    'Crowd cheer',
    3.2,
    ['cheering', 'hooray', 'celebration', 'fans', 'party'],
    (sr, rng, seconds) => {
      const out = crowd(
        sr,
        rng,
        seconds,
        [
          [OO, 1.18],
          [AH, 1.08],
          [AH, 1.26],
          [EH, 1.16],
        ],
        36,
        (i) => {
          const woo = i % 4 === 0
          const at = between(rng, 0, 0.45) + (i % 5 === 0 ? 0.8 : 0)
          const long = between(rng, 1.1, 2.1)
          const high = woo ? between(rng, 380, 620) : between(rng, 210, 430)
          const bend = waver(rng, 0.014)
          const f0: Curve = (t) =>
            high * (0.78 + 0.27 * ramp(t, 0, 0.3) - 0.2 * ramp(t, long * 0.5, long)) * bend(t)
          const gain = between(rng, 0.3, 1) * (woo ? 0.6 : 1)
          return { at, long, f0, amp: hold(long, 0.09, long * 0.5), airy: 0.3, gain }
        },
      )
      return room(out, sr, 1.2, 0.6)
    },
  ),

  sound(
    'people',
    'crowd-boo',
    'Crowd boo',
    3.1,
    ['booing', 'dislike', 'disapproval', 'fans', 'angry'],
    (sr, rng, seconds) => {
      const out = crowd(
        sr,
        rng,
        seconds,
        [
          [OO, 1],
          [OO, 1.08],
          [OO, 1.16],
          [OO, 1.25],
        ],
        32,
        (i) => {
          const long = between(rng, 1.5, 2.4)
          const low = between(rng, 95, 235)
          const bend = waver(rng, 0.008)
          const f0: Curve = (t) => low * (1.12 - 0.24 * (t / long)) * bend(t)
          const gain = between(rng, 0.4, 1)
          return { at: i * 0.015, long, f0, amp: hold(long, 0.1, 0.8), airy: 0.1, gain }
        },
      )
      return room(out, sr, 1.3, 0.5)
    },
  ),

  sound(
    'people',
    'crowd-gasp',
    'Crowd gasp',
    1.3,
    ['shock', 'surprise', 'audience', 'breath', 'drama'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let i = 0; i < 26; i++) {
        const [at, long] = [between(rng, 0, 0.16), between(rng, 0.34, 0.55)]
        const amp: Curve = (t) =>
          (0.03 + 0.97 * ramp(t, 0, long * 0.7) ** 1.3) * (1 - ramp(t, long * 0.86, long))
        const size = between(rng, 1.05, 1.35)
        mix(out, breath(sr, rng, long, AH, amp, size), sr, at, between(rng, 0.4, 1))
        if (i % 3) continue
        const high = between(rng, 260, 420)
        const x = voice(
          sr,
          rng,
          long,
          glide(high, high * 1.35, long),
          amp,
          AH,
          size,
          (t) => 0.5 * amp(t),
        )
        mix(out, x, sr, at, between(rng, 0.2, 0.45))
      }
      return room(out, sr, 0.9, 0.5)
    },
  ),

  sound(
    'people',
    'crowd-laugh',
    'Audience laughter',
    2.6,
    ['laugh', 'comedy', 'funny', 'sitcom', 'joke', 'crowd'],
    (sr, rng, seconds) => {
      // three laugh in front, one after another, so that their "ha ha" stays open; the rest behind
      const front = [[0, 7, 210, 4.9], [0.85, 6, 330, 5.2], [1.55, 5, 165, 4.7]] as const // prettier-ignore
      const out = crowd(
        sr,
        rng,
        seconds,
        [
          [AH, 1],
          [AH, 1.18],
          [UH, 1.02],
          [EH, 1.15],
        ],
        11,
        (i) => {
          const [at, count, high, rate] = front[i] ?? [
            between(rng, 0, 0.8),
            Math.floor(between(rng, 5, 9)),
            i % 2 ? between(rng, 230, 400) : between(rng, 130, 220),
            between(rng, 4.4, 5.6),
          ]
          const long = Math.min(count / rate, seconds - at)
          const bend = waver(rng, 0.015)
          const u = (t: number) => (t * rate) % 1
          // each "ha" starts as breath, is voiced for less than half its time and stops
          const f0: Curve = (t) => high * (1.12 - 0.3 * (t / long)) * (1.12 - 0.25 * u(t)) * bend(t)
          const fade: Curve = (t) => 1 - 0.6 * (t / long)
          const amp: Curve = (t) => fade(t) * ramp(u(t), 0.14, 0.24) * (1 - ramp(u(t), 0.4, 0.6))
          const airy: Curve = (t) => 0.3 * fade(t) * swell(0.5)(u(t))
          return { at, long, f0, amp, airy, gain: i < 3 ? 1 : between(rng, 0.12, 0.3) }
        },
      )
      room(out, sr, 0.6, 0.25)
      return shape(out, sr, (t) => 1 - ramp(t, 1.8, 2.6))
    },
  ),

  sound(
    'people',
    'whistle-mouth',
    'Whistling',
    1.5,
    ['whistle', 'lips', 'cheerful', 'tune', 'casual'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      const notes: [number, number, number, number][] = [
        [0, 0.24, 1318, 1397],
        [0.29, 0.2, 1661, 1568],
        [0.55, 0.75, 1397, 1760],
      ]
      for (const [at, long, from, to] of notes)
        mix(
          out,
          whistle(sr, rng, long, glide(from, to, 0.09), hold(long, 0.035, long * 0.4), 0.16),
          sr,
          at,
        )
      return room(out, sr, 0.8, 0.3)
    },
  ),

  sound(
    'people',
    'whistle-call',
    'Whistle call',
    1.25,
    ['whistle', 'fingers', 'loud', 'dog', 'attention'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      mix(out, whistle(sr, rng, 0.17, glide(2050, 2500, 0.1), hold(0.17, 0.02, 0.05), 0.3), sr, 0)
      const f: Curve = (t) => 2150 + 900 * ramp(t, 0.02, 0.3) - 250 * ramp(t, 0.42, 0.56)
      mix(out, whistle(sr, rng, 0.56, f, hold(0.56, 0.025, 0.09), 0.3), sr, 0.24, 1.1)
      // the houses across the street
      mix(out, svf(out, sr, 'low', 2600), sr, 0.19, 0.12)
      return room(out, sr, 1, 0.22)
    },
  ),

  sound(
    'people',
    'kiss',
    'Kiss',
    0.4,
    ['love', 'lips', 'smooch', 'romance', 'valentine'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // the lips are sucked together, squeak and part
      mix(
        out,
        sweep(sr, rng, 0.13, glide(1300, 2900, 0.13), 7, (t) => (t / 0.13) ** 1.6),
        sr,
        0,
        0.55,
      )
      mix(out, tone(Math.round(0.05 * sr), sr, glide(900, 2100, 0.05), swell(0.05)), sr, 0.085, 0.3)
      mix(
        out,
        struck(
          sr,
          [
            [1150, 1, 0.009],
            [2050, 0.7, 0.006],
            [3300, 0.35, 0.004],
          ],
          0.0004,
        ),
        sr,
        0.13,
        1.1,
      )
      mix(out, burst(sr, rng, 3400, 0.8, 0.0008, 0.011), sr, 0.131, 0.5)
      mix(out, burst(sr, rng, 1500, 2, 0.002, 0.012), sr, 0.17, 0.12)
      return room(out, sr, 0.3, 0.2)
    },
  ),

  sound(
    'people',
    'sneeze',
    'Sneeze',
    1.4,
    ['achoo', 'cold', 'allergy', 'sick', 'nose'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      const draw: Curve = (t) => ramp(t, 0, 0.36) * (1 - ramp(t, 0.38, 0.43))
      mix(out, breath(sr, rng, 0.43, AH, draw), sr, 0, 0.16)
      mix(
        out,
        voice(sr, rng, 0.43, glide(210, 300, 0.43), draw, AH, 1.05, (t) => 0.3 * draw(t)),
        sr,
        0,
        0.09,
      )
      const blast = hit(0.012, 0.085)
      mix(out, sweep(sr, rng, 0.6, glide(4600, 2700, 0.3), 1.1, blast), sr, 0.5, 1.5)
      mix(out, breath(sr, rng, 0.6, UH, blast), sr, 0.5, 0.7)
      const after = hold(0.42, 0.05, 0.3)
      mix(
        out,
        voice(sr, rng, 0.42, glide(330, 150, 0.4), after, UH, 1.05, (t) => 0.5 * after(t)),
        sr,
        0.53,
        0.5,
      )
      return room(out, sr, 0.5, 0.3)
    },
  ),

  sound(
    'people',
    'cough',
    'Cough',
    1.1,
    ['cold', 'sick', 'throat', 'ill', 'flu'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (const [at, force] of [
        [0.004, 1],
        [0.42, 0.75],
      ] as const) {
        // the glottis bursts open, the airway empties, the cords close again
        const open = hit(0.003, 0.028)
        mix(out, breath(sr, rng, 0.2, UH, open), sr, at, 2.6 * force)
        const flow: Curve = (t) => ramp(t, 0.02, 0.06) * Math.exp(-t / 0.09)
        mix(out, breath(sr, rng, 0.36, AH, flow, 0.95), sr, at, 1.5 * force)
        const cords: Curve = (t) => ramp(t, 0.05, 0.1) * (1 - ramp(t, 0.13, 0.26))
        const x = voice(sr, rng, 0.28, glide(190, 105, 0.26), cords, UH, 1, (t) => 0.9 * cords(t))
        mix(out, x, sr, at, 0.35 * force)
        mix(out, thump(sr, 160, 95, 0.003, 0.025), sr, at, 0.5 * force)
      }
      return room(out, sr, 0.4, 0.3)
    },
  ),

  sound(
    'people',
    'sigh',
    'Sigh',
    2.1,
    ['breath', 'tired', 'relief', 'sad', 'exhale'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      mix(out, breath(sr, rng, 0.5, EH, swell(0.5, 1.4), 1.1), sr, 0, 0.3)
      const flow: Curve = (t) => ramp(t, 0, 0.13) * Math.exp(-t / 0.55) * (1 - ramp(t, 1.1, 1.45))
      const air = breath(sr, rng, 1.45, AH, flow, 1.05)
      mix(out, svf(air, sr, 'low', glide(5200, 1100, 1.3)), sr, 0.6, 1)
      const cords: Curve = (t) => ramp(t, 0.04, 0.2) * (1 - ramp(t, 0.25, 0.7))
      mix(
        out,
        voice(sr, rng, 0.75, glide(230, 140, 0.7), cords, UH, 1.05, (t) => 0.6 * cords(t)),
        sr,
        0.6,
        0.09,
      )
      return room(out, sr, 0.4, 0.2)
    },
  ),

  sound(
    'people',
    'breath-in',
    'Breath in',
    1.2,
    ['inhale', 'breathe', 'air', 'prepare', 'calm'],
    (sr, rng, seconds) => {
      const flow: Curve = (t) => (0.03 + 0.97 * ramp(t, 0, 0.75) ** 1.2) * (1 - ramp(t, 0.98, 1.16))
      const out = breath(sr, rng, seconds, EH, flow, 1.12)
      return mix(out, sweep(sr, rng, seconds, glide(2400, 4800, 1.1), 1.4, flow), sr, 0, 0.5)
    },
  ),

  sound(
    'people',
    'breathing-loop',
    'Calm breathing',
    5,
    ['breath', 'sleep', 'relax', 'meditation', 'inhale'],
    (sr, rng, seconds) =>
      cycle(sr, rng, seconds, { f: 500, q: 0.5, gain: 0.012 }, 0.4, 0.15, (put) => {
        // the seam falls into the breath out, where the sound is steady
        put(breath(sr, rng, 2.3, UH, swell(2.3, 0.62), 1.05), 4, 0.9)
        put(breath(sr, rng, 1.6, EH, swell(1.6, 1.15), 1.12), 2.1, 0.6)
      }),
  ),

  sound(
    'people',
    'snore-loop',
    'Snoring',
    5,
    ['sleep', 'snore', 'night', 'bed', 'nose'],
    (sr, rng, seconds) =>
      cycle(sr, rng, seconds, { f: 300, q: 0.5, gain: 0.02 }, 0.4, 0.2, (put) => {
        const n = Math.round(1.7 * sr)
        const air = noise(n, fork(rng))
        const pace = waver(rng, 0.05)
        let phase = 0
        // the soft palate flutters: air passes in short puffs
        for (let i = 0; i < n; i++) {
          const t = i / sr
          phase = (phase + ((38 + 22 * ramp(t, 0, 1.3)) * pace(t)) / sr) % 1
          const puff = Math.exp(-phase * 5) * Math.min(1, phase / 0.03)
          air[i] = puff * (0.9 * air[i]! + 0.55) * swell(1.7, 1.2)(t)
        }
        const rough = tract(air, sr, [
          [290, 110],
          [720, 140],
          [1350, 190],
          [2500, 350],
        ])
        put(level(mix(svf(rough, sr, 'high', 90), svf(rough, sr, 'high', 600), sr, 0, 2)), 4.1)
        put(breath(sr, rng, 1.5, OO, swell(1.5, 0.7), 1.05), 1.9, 0.22)
      }),
  ),

  sound(
    'people',
    'hiccup',
    'Hiccup',
    0.45,
    ['hic', 'drunk', 'funny', 'throat'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // a sharp breath in that the closing glottis cuts off
      const amp: Curve = (t) => ramp(t, 0, 0.03) * (1 - ramp(t, 0.08, 0.09))
      mix(
        out,
        voice(sr, rng, 0.1, glide(250, 420, 0.08), amp, EH, 1.12, (t) => 0.8 * amp(t)),
        sr,
        0,
      )
      mix(
        out,
        struck(
          sr,
          [
            [420, 1, 0.014],
            [1250, 0.4, 0.008],
          ],
          0.001,
        ),
        sr,
        0.084,
        3.2,
      )
      mix(out, breath(sr, rng, 0.1, UH, hit(0.004, 0.018)), sr, 0.17, 0.1)
      return room(out, sr, 0.35, 0.12)
    },
  ),
]
