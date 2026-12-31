// SPDX-License-Identifier: Apache-2.0
/** Sport: whistles and bells, balls of every size, wheels, blades, water and rope. */
import { buffer, hit, mix, shape, svf, swell, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Module } from '../sfx1/types'
import {
  between,
  ramp,
  hold,
  glide,
  sweep,
  burst,
  struck,
  thump,
  room,
  soft,
  cycle,
  AH,
  OH,
  crowd,
  waver,
  bubble,
  bounces,
  sound,
  type Curve,
  type Mode,
  ballAir,
} from './people-sport-kit'

const wood = (sr: number, f: number, tau: number): Signal =>
  struck(
    sr,
    [
      [f, 1, tau],
      [f * 2.71, 0.5, tau * 0.6],
      [f * 5.15, 0.25, tau * 0.35],
    ],
    0.0003,
  )

export const sport: Sfx1Module[] = [
  sound(
    'objects',
    'referee-whistle',
    'Referee whistle',
    1.2,
    ['whistle', 'foul', 'sport', 'football', 'stop', 'game'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // the pea crosses the mouth of the whistle some forty times a second
      const pea: Curve = (t) => Math.sin(2 * Math.PI * (36 * t + 2.5 * t * t))
      const blow = hold(0.72, 0.025, 0.05)
      const f: Curve = (t) => (2720 + 190 * ramp(t, 0, 0.05)) * (1 + 0.028 * pea(t))
      const amp: Curve = (t) => blow(t) * (0.62 + 0.38 * pea(t - 0.004))
      mix(out, tone(Math.round(0.72 * sr), sr, f, amp, [1, 0.12, 0.09]), sr, 0)
      mix(
        out,
        tone(Math.round(0.72 * sr), sr, (t) => f(t) * 1.17, amp, [0.4, 0.04]),
        sr,
        0,
      )
      mix(out, sweep(sr, rng, 0.72, 3400, 1.5, blow), sr, 0, 0.13)
      return room(out, sr, 1.2, 0.3, 0.3)
    },
  ),

  sound(
    'objects',
    'basketball-loop',
    'Basketball dribble',
    4,
    ['bounce', 'ball', 'sport', 'gym', 'court'],
    (sr, rng, seconds) =>
      cycle(sr, rng, seconds, { f: 250, q: 0.5, gain: 0.012 }, 1.6, 0.4, (put) => {
        for (let i = 0; i < 7; i++) {
          const at = (i * seconds) / 7 - 0.12 + between(rng, -0.012, 0.012)
          const force = between(rng, 0.88, 1)
          put(thump(sr, 150, 78, 0.003, 0.035), at, force)
          put(
            struck(
              sr,
              [...ballAir(0.12, 0.55, 0.035), [205, 0.6, 0.04], [410, 0.4, 0.025]],
              0.0012,
            ),
            at,
            force,
          )
          put(burst(sr, rng, 1100, 0.7, 0.001, 0.005), at, 0.35 * force)
          put(thump(sr, 190, 130, 0.008, 0.02), at + 0.29, 0.14)
        }
      }),
  ),

  sound(
    'objects',
    'basketball-net',
    'Basketball net',
    0.8,
    ['swish', 'score', 'hoop', 'sport', 'basket'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      mix(out, sweep(sr, rng, 0.34, glide(5200, 1900, 0.3), 0.9, swell(0.34, 0.6)), sr, 0, 1)
      // the cords run over the ball one after the other and snap back
      for (let i = 0; i < 26; i++) {
        const t = 0.03 + 0.3 * rng.next()
        mix(
          out,
          burst(sr, rng, between(rng, 1700, 4800), 2, 0.0006, 0.005),
          sr,
          t,
          between(rng, 0.15, 0.7),
        )
      }
      mix(out, sweep(sr, rng, 0.2, 1500, 0.8, swell(0.2, 0.6)), sr, 0.36, 0.22)
      return room(out, sr, 1, 0.25)
    },
  ),

  sound(
    'objects',
    'buzzer',
    'Game buzzer',
    1.7,
    ['horn', 'time up', 'sport', 'arena', 'end', 'scoreboard'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      const amps = Array.from({ length: 24 }, (_, k) => (k % 3 === 1 ? 0.6 : 1) / (k + 1) ** 0.55)
      const amp = hold(1.05, 0.012, 0.03)
      for (const f of [196, 247.5, 249.3])
        mix(
          out,
          tone(Math.round(1.05 * sr), sr, () => f, amp, amps),
          sr,
          0,
          between(rng, 0.9, 1),
        )
      const horn = svf(out, sr, 'band', 900, 0.6)
      return room(
        shape(mix(horn, out, sr, 0, 0.25), sr, () => 0.2),
        sr,
        1.7,
        0.4,
      )
    },
  ),

  sound(
    'objects',
    'football-kick',
    'Football kick',
    0.6,
    ['soccer', 'ball', 'shoot', 'sport', 'pass'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      mix(out, thump(sr, 210, 74, 0.004, 0.04), sr, 0.003)
      mix(
        out,
        struck(sr, [...ballAir(0.11, 0.3, 0.018), [260, 0.55, 0.03], [470, 0.3, 0.016]], 0.002),
        sr,
        0.003,
      )
      // the boot slaps the leather
      mix(out, burst(sr, rng, 1500, 0.9, 0.001, 0.011), sr, 0.003, 1.2)
      mix(out, sweep(sr, rng, 0.3, glide(1100, 500, 0.3), 1.2, swell(0.3, 0.5)), sr, 0.03, 0.07)
      return room(soft(out, 2.5), sr, 0.7, 0.15)
    },
  ),

  sound(
    'people',
    'goal-roar',
    'Stadium goal roar',
    3.5,
    ['goal', 'stadium', 'crowd', 'football', 'fans', 'cheer'],
    (sr, rng, seconds) => {
      const swellUp: Curve = (t) =>
        (0.12 + 0.88 * ramp(t, 0.05, 0.6)) * (1 - 0.55 * ramp(t, 1.7, 3.4))
      const out = buffer(seconds, sr)
      // thousands far away melt into noise with the resonances of "oh" and "ah"
      for (const [f, q, g] of [
        [480, 1.6, 1],
        [820, 2, 0.9],
        [1250, 1.8, 0.5],
        [2500, 1.4, 0.2],
      ] as const) {
        mix(out, sweep(sr, rng, seconds, f, q, hit(0, Infinity)), sr, 0, g)
      }
      const surge = waver(rng, 0.09)
      shape(out, sr, (t) => swellUp(t) * surge(t * 1.7))
      const near = crowd(
        sr,
        rng,
        seconds,
        [
          [OH, 1.05],
          [AH, 1.15],
          [OH, 1.2],
          [AH, 1.05],
        ],
        24,
        () => {
          const [at, long] = [between(rng, 0.05, 0.5), between(rng, 1.3, 2.6)]
          const high = between(rng, 190, 440)
          const bend = waver(rng, 0.012)
          const f0: Curve = (t) =>
            high * (0.8 + 0.25 * ramp(t, 0, 0.4) - 0.15 * (t / long)) * bend(t)
          const gain = between(rng, 0.1, 0.32)
          return { at, long, f0, amp: hold(long, 0.25, long * 0.6), airy: 0.3, gain }
        },
      )
      mix(out, near, sr)
      room(out, sr, 2.4, 0.6)
      return shape(svf(out, sr, 'low', 3800), sr, (t) => 1 - ramp(t, 2.9, 3.5))
    },
  ),

  sound(
    'objects',
    'tennis-hit',
    'Tennis hit',
    0.5,
    ['racket', 'ball', 'sport', 'serve', 'court'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      mix(
        out,
        struck(
          sr,
          [
            [148, 0.45, 0.018],
            [545, 1, 0.016],
            [1090, 0.6, 0.011],
            [1710, 0.35, 0.008],
            ...ballAir(0.033, 0.16, 0.005),
          ],
          0.0011,
        ),
        sr,
        0.003,
      )
      mix(out, burst(sr, rng, 950, 0.8, 0.0015, 0.005), sr, 0.003, 0.5)
      mix(out, svf(out, sr, 'low', 1500), sr, 0.09, 0.14)
      return soft(room(out, sr, 0.7, 0.25), 3)
    },
  ),

  sound(
    'objects',
    'table-tennis-loop',
    'Table tennis rally',
    4.8,
    ['ping pong', 'ball', 'sport', 'bounce', 'game'],
    (sr, rng, seconds) =>
      cycle(sr, rng, seconds, { f: 400, q: 0.5, gain: 0.012 }, 1, 0.45, (put) => {
        const table = (f: number) =>
          struck(
            sr,
            [
              [f, 0.7, 0.01],
              [f * 2.3, 0.6, 0.007],
              [6300, 0.4, 0.006],
              [210, 0.25, 0.02],
            ],
            0.0002,
          )
        const bat = (f: number) =>
          struck(
            sr,
            [
              [f, 1, 0.011],
              [f * 1.9, 0.4, 0.007],
              [5900, 0.15, 0.004],
            ],
            0.0006,
          )
        for (let shot = 0; shot < 8; shot++) {
          const far = shot % 2
          const at = (shot * seconds) / 8 - 0.07 + between(rng, -0.015, 0.015)
          put(bat(far ? 880 : 760), at, far ? 0.6 : 0.95)
          put(burst(sr, rng, 1500, 1, 0.0008, 0.003), at, 0.25)
          put(table(far ? 1330 : 1190), at + 0.31, far ? 1 : 0.6)
        }
      }),
  ),

  sound(
    'objects',
    'golf-swing',
    'Golf swing',
    0.95,
    ['club', 'drive', 'ball', 'sport', 'tee'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // the head's speed, and so pitch and strength of its wind, grow up to the ball
      mix(
        out,
        sweep(
          sr,
          rng,
          0.62,
          (t) => 260 + 1500 * Math.min(1, t / 0.4) ** 2.2,
          1.7,
          (t) => (0.04 + 0.96 * ramp(t, 0, 0.4) ** 2) * (1 - ramp(t, 0.42, 0.62)),
        ),
        sr,
        0,
        0.5,
      )
      mix(
        out,
        struck(
          sr,
          [
            [3450, 0.8, 0.032],
            [4920, 0.5, 0.022],
            [6900, 0.25, 0.014],
            [1450, 0.6, 0.008],
            [310, 0.6, 0.012],
          ],
          0.0002,
        ),
        sr,
        0.4,
        1.2,
      )
      mix(out, burst(sr, rng, 2100, 0.7, 0.0004, 0.004), sr, 0.4, 0.9)
      mix(out, sweep(sr, rng, 0.45, glide(2600, 900, 0.45), 2, hit(0.02, 0.1)), sr, 0.42, 0.1)
      return room(out, sr, 0.6, 0.12)
    },
  ),

  sound(
    'objects',
    'golf-hole',
    'Golf ball in the hole',
    0.8,
    ['putt', 'cup', 'ball', 'sport', 'score'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // a cup some 12 cm deep, open at the top: a quarter wave near 690 Hz
      for (const [at, force] of bounces(rng, 0.17, 0.66, 9)) {
        const spot = between(rng, 0.97, 1.03)
        mix(
          out,
          struck(
            sr,
            [
              [690, 1, 0.034],
              [2070, 0.45, 0.016],
              [1280, 0.5, 0.02],
              [3150, 0.3, 0.009],
              [240, 0.4, 0.02],
            ],
            0.0004,
            spot,
          ),
          sr,
          at,
          force,
        )
        mix(out, burst(sr, rng, 2400, 1, 0.0004, 0.003), sr, at, 0.35 * force)
      }
      return room(out, sr, 0.4, 0.12)
    },
  ),

  sound(
    'objects',
    'bowling-strike',
    'Bowling strike',
    2.4,
    ['pins', 'ball', 'sport', 'alley', 'knock down'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      const roll: Curve = (t) => (0.25 + 0.75 * (t / 1.05) ** 2) * (1 - ramp(t, 1.05, 1.15))
      const turn: Curve = (t) => roll(t) * (1 + 0.35 * Math.sin(2 * Math.PI * 7.5 * t))
      mix(out, sweep(sr, rng, 1.15, 140, 0.9, turn), sr, 0, 0.6)
      mix(out, sweep(sr, rng, 1.15, glide(420, 620, 1), 1, turn), sr, 0, 0.3)
      mix(out, thump(sr, 160, 70, 0.003, 0.06), sr, 1.08, 1)
      // ten maple pins hit each other, the walls and the deck
      for (let i = 0; i < 58; i++) {
        const late = i < 12 ? 0.05 * rng.next() : -0.24 * Math.log(1 - 0.97 * rng.next())
        mix(
          out,
          wood(sr, between(rng, 560, 1150), between(rng, 0.014, 0.034)),
          sr,
          1.08 + late,
          between(rng, 0.3, 1) * Math.exp(-late / 0.4),
        )
        if (i % 2)
          mix(
            out,
            burst(sr, rng, 2600, 0.8, 0.0005, 0.005),
            sr,
            1.08 + late,
            0.4 * Math.exp(-late / 0.3),
          )
      }
      return room(out, sr, 1.3, 0.35)
    },
  ),

  sound(
    'objects',
    'boxing-bell',
    'Boxing bell',
    3.2,
    ['ring', 'round', 'fight', 'sport', 'gong'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      const bell: Mode[] = [
        [742, 0.7, 0.85],
        [745.5, 0.4, 0.8],
        [1512, 0.8, 0.6],
        [2093, 0.55, 0.42],
        [2101, 0.3, 0.4],
        [3170, 0.4, 0.24],
        [4460, 0.25, 0.13],
        [5890, 0.16, 0.07],
      ]
      for (let i = 0; i < 3; i++) {
        const at = 0.003 + i * 0.3 + between(rng, 0, 0.01)
        mix(out, struck(sr, bell, 0.0003), sr, at, 0.9 + 0.05 * i)
        mix(out, burst(sr, rng, 3800, 0.8, 0.0004, 0.005), sr, at, 0.7)
        mix(out, struck(sr, [[330, 0.4, 0.02]], 0.001), sr, at)
      }
      return room(out, sr, 1.2, 0.2)
    },
  ),

  sound(
    'objects',
    'punch-bag',
    'Punch bag',
    0.9,
    ['boxing', 'punch', 'gym', 'training', 'fight'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      mix(out, thump(sr, 165, 58, 0.004, 0.05), sr, 0.003, 1)
      mix(out, burst(sr, rng, 330, 0.8, 0.003, 0.028), sr, 0.003, 0.6)
      mix(out, burst(sr, rng, 1100, 0.7, 0.002, 0.008), sr, 0.003, 0.35)
      // the chain it hangs from
      for (let i = 0; i < 22; i++) {
        const at = 0.05 + 0.5 * rng.next() ** 1.4
        const link = between(rng, 0.85, 1.2)
        mix(
          out,
          struck(
            sr,
            [
              [2350, 0.5, 0.016],
              [3890, 0.6, 0.012],
              [6120, 0.3, 0.008],
            ],
            0.0002,
            link,
          ),
          sr,
          at,
          0.4 * Math.exp(-at / 0.3),
        )
      }
      return room(out, sr, 0.8, 0.25)
    },
  ),

  sound(
    'objects',
    'skateboard-loop',
    'Skateboard rolling',
    5,
    ['skate', 'wheels', 'street', 'roll', 'pavement'],
    (sr, rng, seconds) =>
      cycle(sr, rng, seconds, { f: 480, q: 0.6, gain: 0.3 }, 0.4, 0.15, (put) => {
        const n = Math.round(seconds * sr)
        // the deck booms under wheels that run over single grains
        put(
          seamless(
            sweep(sr, rng, seconds + LOOP_FADE, 175, 1.6, () => 1),
            sr,
            seconds,
          ),
          0,
          0.2,
        )
        put(
          seamless(
            sweep(sr, rng, seconds + LOOP_FADE, 2900, 1.3, () => 1),
            sr,
            seconds,
          ),
          0,
          0.055,
        )
        for (let i = 0; i < 900; i++)
          put(
            burst(sr, rng, between(rng, 700, 2600), 1.5, 0.0005, 0.003),
            (rng.next() * n) / sr,
            0.3 * rng.next() ** 3,
          )
        for (let slab = 0; slab < 9; slab++)
          for (const [late, force] of [
            [0, 1],
            [0.115, 0.8],
          ] as const) {
            const at = 0.3 + (slab * seconds) / 9 + late
            put(
              struck(
                sr,
                [
                  [165, 0.9, 0.03],
                  [390, 0.6, 0.02],
                  [850, 0.45, 0.012],
                  [1900, 0.25, 0.006],
                ],
                0.0008,
              ),
              at,
              1.8 * force,
            )
            put(burst(sr, rng, 1400, 0.8, 0.001, 0.007), at, 0.5 * force)
          }
      }),
  ),

  sound(
    'objects',
    'ice-skates',
    'Ice skates',
    2.6,
    ['skating', 'ice', 'winter', 'hockey', 'glide', 'sport'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let stride = 0; stride < 4; stride++) {
        const at = stride * 0.6
        const side = stride % 2 ? 1.12 : 1
        // the edge cuts in with a crunch, then carves with a rising hiss
        const push = swell(0.62, 1.25)
        mix(out, sweep(sr, rng, 0.62, glide(2300 * side, 4700 * side, 0.6), 1.5, push), sr, at, 0.8)
        mix(out, sweep(sr, rng, 0.62, glide(780 * side, 1050 * side, 0.6), 4, push), sr, at, 0.28)
        for (let i = 0; i < 24; i++) {
          const t = 0.02 + 0.4 * rng.next()
          mix(
            out,
            burst(sr, rng, between(rng, 1800, 5500), 1.5, 0.0004, 0.004),
            sr,
            at + t,
            0.7 * push(t) * rng.next(),
          )
        }
        mix(
          out,
          struck(
            sr,
            [
              [310, 0.4, 0.014],
              [2850, 0.25, 0.01],
            ],
            0.0006,
          ),
          sr,
          at + 0.03,
          0.5,
        )
      }
      return room(out, sr, 1.4, 0.25)
    },
  ),

  sound(
    'objects',
    'swimming-loop',
    'Swimming',
    6,
    ['swim', 'water', 'pool', 'splash', 'stroke', 'sport'],
    (sr, rng, seconds) =>
      cycle(sr, rng, seconds, { f: 650, q: 0.6, gain: 0.07 }, 1.6, 0.3, (put) => {
        const drops = (at: number, long: number, count: number, force: number) => {
          for (let i = 0; i < count; i++) {
            const f = 380 * 9 ** rng.next()
            put(
              bubble(sr, f, between(rng, 5, 11) / f),
              at + long * rng.next() ** 1.5,
              force * between(rng, 0.1, 0.5),
            )
          }
        }
        for (let stroke = 0; stroke < 4; stroke++) {
          const at = stroke * 1.5 - 0.25 + between(rng, -0.03, 0.03)
          const side = stroke % 2 ? 1.1 : 1
          // the hand enters, pulls the water back and leaves it dripping
          put(
            sweep(sr, rng, 0.55, glide(1900 * side, 700 * side, 0.4), 0.7, hit(0.02, 0.11)),
            at,
            0.75,
          )
          put(thump(sr, 190, 95, 0.012, 0.045), at + 0.01, 0.4)
          put(sweep(sr, rng, 0.8, glide(420, 900, 0.7), 1, swell(0.8, 1.1)), at + 0.4, 0.28)
          drops(at + 0.05, 0.9, 60, 0.55)
        }
        for (let kick = 0; kick < 24; kick++) {
          const at = kick * 0.25 + between(rng, -0.02, 0.02)
          put(sweep(sr, rng, 0.2, 950, 0.7, swell(0.2, 0.6)), at, 0.2)
          drops(at, 0.2, 5, 0.3)
        }
      }),
  ),

  sound(
    'objects',
    'jump-rope-loop',
    'Jump rope',
    4,
    ['skipping', 'rope', 'fitness', 'gym', 'exercise'],
    (sr, rng, seconds) =>
      cycle(sr, rng, seconds, { f: 300, q: 0.5, gain: 0.012 }, 1.2, 0.35, (put) => {
        for (let i = 0; i < 8; i++) {
          const at = i * 0.5 - 0.27 + between(rng, -0.008, 0.008)
          put(sweep(sr, rng, 0.3, glide(500, 1500, 0.26), 2.2, swell(0.3, 1.8)), at - 0.23, 0.28)
          put(burst(sr, rng, 2100, 0.9, 0.0008, 0.006), at, 0.95)
          put(
            struck(
              sr,
              [
                [620, 0.5, 0.008],
                [1350, 0.4, 0.005],
              ],
              0.0004,
            ),
            at,
            0.7,
          )
          put(thump(sr, 165, 88, 0.004, 0.028), at + 0.15, 0.6)
          put(burst(sr, rng, 700, 0.8, 0.003, 0.012), at + 0.15, 0.22)
        }
      }),
  ),

  sound(
    'objects',
    'starting-pistol',
    'Starting pistol',
    1.2,
    ['start', 'race', 'shot', 'sport', 'athletics'],
    (sr, rng, seconds) => {
      const shot = buffer(seconds, sr)
      mix(shot, burst(sr, rng, 1500, 0.4, 0.0005, 0.008), sr, 0.002, 1.2)
      mix(shot, burst(sr, rng, 480, 0.6, 0.001, 0.022), sr, 0.002, 0.8)
      mix(shot, thump(sr, 260, 110, 0.001, 0.02), sr, 0.002, 0.8)
      for (let i = 0; i < shot.length; i++) shot[i] = Math.tanh(shot[i]! * 1.3)
      // the stands answer, duller the farther they are
      const out = Float64Array.from(shot)
      for (const [late, dull, g] of [
        [0.085, 2600, 0.22],
        [0.19, 1700, 0.2],
        [0.33, 1100, 0.13],
      ] as const)
        mix(out, svf(shot, sr, 'low', dull), sr, late, g)
      return room(out, sr, 1.5, 0.22)
    },
  ),

  sound(
    'objects',
    'stopwatch',
    'Stopwatch',
    2.6,
    ['timer', 'seconds', 'race', 'tick', 'time'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      const button = (at: number) => {
        mix(
          out,
          struck(
            sr,
            [
              [1900, 0.7, 0.006],
              [3300, 0.6, 0.005],
              [5600, 0.3, 0.003],
              [520, 0.4, 0.01],
            ],
            0.0002,
          ),
          sr,
          at,
          1,
        )
        mix(out, burst(sr, rng, 3000, 1, 0.0004, 0.003), sr, at + 0.028, 0.45)
      }
      button(0.003)
      // five beats a second, as in a mechanical movement of 18,000 beats an hour
      for (let i = 0; i < 11; i++) {
        const at = 0.17 + i * 0.2
        const pallet = i % 2 ? 1.12 : 1
        mix(
          out,
          struck(
            sr,
            [
              [3650, 0.5, 0.0055],
              [5450, 0.4, 0.004],
              [2250, 0.25, 0.007],
              [7800, 0.2, 0.0025],
            ],
            0.0001,
            pallet,
          ),
          sr,
          at,
          0.6,
        )
        mix(out, struck(sr, [[4300, 0.4, 0.003]], 0.0001, pallet), sr, at - 0.011, 0.35)
      }
      button(2.31)
      return soft(room(out, sr, 0.25, 0.3, 0.2), 2)
    },
  ),
]
