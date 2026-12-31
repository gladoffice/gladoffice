// SPDX-License-Identifier: Apache-2.0
/** People heard by what they do: swallowing, chewing, humming, the heart, steps and knocks. */
import { buffer, mix, svf, swell, tone } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import {
  between,
  burst,
  cycle,
  glide,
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
import { voice } from './people-sport-kit'

export const body: Sfx1Module[] = [
  sound(
    'people',
    'gulp',
    'Gulp',
    0.7,
    ['swallow', 'drink', 'nervous', 'throat'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (const [at, force, pitch] of [
        [0.01, 0.8, 1],
        [0.27, 1, 0.86],
      ] as const) {
        mix(
          out,
          struck(
            sr,
            [
              [1450 * pitch, 0.3, 0.005],
              [620 * pitch, 0.5, 0.009],
            ],
            0.0008,
          ),
          sr,
          at,
          force,
        )
        const n = Math.round(0.13 * sr)
        mix(
          out,
          tone(n, sr, glide(190 * pitch, 520 * pitch, 0.1), swell(0.13, 0.8), [1, 0.3, 0.12]),
          sr,
          at + 0.035,
          force,
        )
        mix(
          out,
          sweep(sr, rng, 0.13, glide(500, 1100, 0.12), 3, swell(0.13)),
          sr,
          at + 0.035,
          0.18 * force,
        )
        mix(out, thump(sr, 150, 80, 0.008, 0.03), sr, at + 0.15, 0.7 * force)
      }
      return room(out, sr, 0.3, 0.12)
    },
  ),

  sound(
    'people',
    'chewing',
    'Chewing',
    2.8,
    ['eat', 'crunch', 'food', 'chips', 'bite', 'snack'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let bite = 0; bite < 6; bite++) {
        const at = bite * 0.44 + between(rng, 0, 0.03)
        const crisp = 0.8 ** bite
        // the food breaks in many small cracks, fewer and duller with every bite
        const count = Math.round(12 + 34 * crisp)
        for (let k = 0; k < count; k++) {
          const t = 0.19 * rng.next() ** 1.3
          const f = between(rng, 900, 2200 + 3600 * crisp)
          mix(
            out,
            burst(sr, rng, f, 1.6, 0.0004, between(rng, 0.0015, 0.007)),
            sr,
            at + t,
            between(rng, 0.1, 1) ** 2 * (0.35 + 0.65 * crisp),
          )
        }
        mix(out, sweep(sr, rng, 0.2, 420, 0.8, swell(0.2, 0.7)), sr, at, 0.16)
        mix(out, burst(sr, rng, 260, 1, 0.012, 0.03), sr, at + 0.2, 0.2)
      }
      return room(out, sr, 0.25, 0.1)
    },
  ),

  sound(
    'people',
    'humming',
    'Humming',
    3.2,
    ['hum', 'voice', 'content', 'happy', 'singing'],
    (sr, rng, seconds) => {
      const bend = waver(rng, 0.007)
      const notes: [number, number][] = [
        [0, 220],
        [0.62, 261.6],
        [1.05, 246.9],
        [1.5, 196],
      ]
      const f0: Curve = (t) => {
        let f = notes[0]![1]
        for (const [at, to] of notes.slice(1)) f += (to - f) * ramp(t, at - 0.05, at + 0.06)
        return f * (0.96 + 0.04 * ramp(t, 0, 0.12)) * bend(t)
      }
      const dips: Curve = (t) =>
        notes.slice(1).reduce((v, [at]) => v - 0.35 * Math.exp(-(((t - at) / 0.05) ** 2)), 1)
      const amp: Curve = (t) => ramp(t, 0, 0.14) * dips(t) * (1 - ramp(t, 2.3, 3.1))
      // closed lips: the nose passes the lows, the mouth takes a notch out above
      const x = voice(
        sr,
        rng,
        seconds,
        f0,
        amp,
        [
          [270, 90],
          [1050, 260],
          [2150, 300],
        ],
        1,
        (t) => 0.05 * amp(t),
      )
      return room(x, sr, 0.7, 0.3)
    },
  ),

  sound(
    'people',
    'shush',
    'Shush',
    1.1,
    ['quiet', 'silence', 'hush', 'library', 'secret'],
    (sr, rng, seconds) => {
      const flow: Curve = (t) =>
        ramp(t, 0, 0.09) * (0.75 + 0.25 * swell(0.7)(t)) * (1 - ramp(t, 0.6, 1.05))
      const out = sweep(sr, rng, seconds, glide(2900, 2500, 1), 3, flow)
      mix(out, sweep(sr, rng, seconds, 4300, 2.4, flow), sr, 0, 0.75)
      mix(out, sweep(sr, rng, seconds, 6500, 1.8, flow), sr, 0, 0.4)
      return svf(out, sr, 'high', 1400)
    },
  ),

  sound(
    'people',
    'heartbeat-fast-loop',
    'Fast heartbeat',
    4,
    ['heart', 'pulse', 'fear', 'tension', 'running'],
    (sr, rng, seconds) =>
      cycle(sr, rng, seconds, { f: 95, q: 0.7, gain: 0.05 }, 0.5, 0.35, (put) => {
        for (let beat = 0; beat < 9; beat++) {
          const at = (beat * seconds) / 9 - 0.202
          const force = 1 + 0.05 * Math.sin(beat * 1.4)
          for (const [late, f, g, tau] of [
            [0, 62, 1, 0.045],
            [0.185, 88, 0.72, 0.03],
          ] as const) {
            put(thump(sr, f * 1.6, f, 0.01, tau), at + late, g * force)
            put(
              struck(
                sr,
                [
                  [f * 3.4, 0.9, tau * 0.8],
                  [f * 5.3, 0.45, tau * 0.6],
                ],
                0.005,
              ),
              at + late,
              g * force,
            )
            put(burst(sr, rng, f * 5, 0.9, 0.007, 0.018), at + late, 0.14 * g)
          }
        }
      }),
  ),

  sound(
    'people',
    'running',
    'Running',
    2.6,
    ['run', 'footsteps', 'jog', 'chase', 'shoes'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let step = 0; step < 7; step++) {
        const at = 0.004 + step * 0.345 + between(rng, 0, 0.012)
        const side = step % 2 ? 1.08 : 1
        // the whole foot lands at once, then pushes grit away
        mix(out, thump(sr, 175 * side, 92 * side, 0.003, 0.032), sr, at, 1)
        mix(out, burst(sr, rng, 620 * side, 0.8, 0.002, 0.014), sr, at, 0.55)
        mix(out, burst(sr, rng, 2300 * side, 0.7, 0.001, 0.006), sr, at, 0.3)
        mix(out, sweep(sr, rng, 0.09, 3100 * side, 0.9, swell(0.09, 0.8)), sr, at + 0.05, 0.13)
      }
      return room(out, sr, 0.35, 0.2)
    },
  ),

  sound(
    'people',
    'heels',
    'High heels',
    2.7,
    ['footsteps', 'shoes', 'walk', 'stone', 'hallway'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let step = 0; step < 5; step++) {
        const at = 0.004 + step * 0.52 + between(rng, 0, 0.012)
        const side = (step % 2 ? 1.07 : 1) * between(rng, 0.98, 1.02)
        mix(
          out,
          struck(
            sr,
            [
              [930, 0.5, 0.012],
              [1780, 1, 0.009],
              [2900, 0.6, 0.006],
              [4700, 0.3, 0.004],
              [240, 0.35, 0.018],
            ],
            0.0002,
            side,
          ),
          sr,
          at,
        )
        mix(out, burst(sr, rng, 2600, 0.8, 0.0004, 0.004), sr, at, 0.5)
        mix(
          out,
          struck(
            sr,
            [
              [420, 0.4, 0.012],
              [1150, 0.25, 0.007],
            ],
            0.0012,
            side,
          ),
          sr,
          at + 0.085,
          0.6,
        )
        mix(out, burst(sr, rng, 1500, 0.8, 0.002, 0.009), sr, at + 0.085, 0.14)
      }
      return soft(room(out, sr, 1.3, 0.45, 0.35), 2)
    },
  ),

  sound(
    'people',
    'stairs',
    'Steps on wooden stairs',
    2.7,
    ['footsteps', 'climb', 'wood', 'house', 'staircase'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let step = 0; step < 6; step++) {
        const at = 0.004 + step * 0.41 + between(rng, 0, 0.02)
        // every board is a little different; the hollow under it answers
        const board = between(rng, 0.9, 1.12)
        mix(
          out,
          struck(
            sr,
            [
              [98, 1, 0.055],
              [187, 0.75, 0.045],
              [322, 0.5, 0.03],
              [545, 0.3, 0.02],
              [910, 0.14, 0.012],
            ],
            0.0022,
            board,
          ),
          sr,
          at,
        )
        mix(out, burst(sr, rng, 900, 0.8, 0.002, 0.009), sr, at, 0.25)
        mix(
          out,
          struck(
            sr,
            [
              [150, 0.5, 0.035],
              [390, 0.3, 0.02],
            ],
            0.004,
            board,
          ),
          sr,
          at + 0.1,
          0.5,
        )
        if (step === 2 || step === 4) {
          // a dry joint creaks: slip after slip, faster as the weight comes on
          for (let t = 0; t < 0.15; t += 1 / (95 + 420 * t))
            mix(
              out,
              struck(
                sr,
                [
                  [760, 0.6, 0.004],
                  [1480, 0.5, 0.003],
                ],
                0.0003,
              ),
              sr,
              at + 0.09 + t,
              0.17 * swell(0.15)(t),
            )
        }
      }
      return room(out, sr, 0.6, 0.3)
    },
  ),

  sound(
    'home',
    'window-knock',
    'Knock on glass',
    0.9,
    ['window', 'glass', 'knuckles', 'tap', 'visitor'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (const [at, force] of [
        [0.004, 0.85],
        [0.17, 0.9],
        [0.345, 1],
      ] as const) {
        const place = between(rng, 0.99, 1.01)
        mix(
          out,
          struck(
            sr,
            [
              [212, 0.6, 0.04],
              [498, 0.8, 0.045],
              [873, 0.7, 0.04],
              [1395, 0.6, 0.034],
              [2140, 0.45, 0.026],
              [3060, 0.25, 0.018],
              [4210, 0.12, 0.012],
            ],
            0.0007,
            place,
          ),
          sr,
          at,
          force,
        )
        mix(out, burst(sr, rng, 1300, 0.8, 0.0007, 0.004), sr, at, 0.4 * force)
      }
      // the pane rattles in its frame
      mix(out, burst(sr, rng, 3600, 2, 0.004, 0.02), sr, 0.352, 0.07)
      return room(out, sr, 0.4, 0.2)
    },
  ),
]
