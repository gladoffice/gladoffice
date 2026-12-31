// SPDX-License-Identifier: Apache-2.0
/** School and table games: chalk, pencil, books, bells, dice, cards and pieces. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, svf, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import {
  between,
  ramp,
  glide,
  sweep,
  burst,
  struck,
  thump,
  room,
  soft,
  bounces,
  sound,
  type Mode,
} from './people-sport-kit'

/** the hiss of a stick drawn over a rough surface: grains under a stroke's speed */
function stroke(sr: number, rng: Random, long: number, f: number, grains: number, skew = 0.9) {
  const speed = swell(long, skew)
  const out = sweep(
    sr,
    rng,
    long,
    (t) => f * (0.75 + 0.4 * speed(t)),
    1.1,
    (t) => speed(t) ** 0.7,
  )
  for (let i = 0; i < grains * long; i++) {
    const t = long * rng.next()
    mix(
      out,
      burst(sr, rng, f * between(rng, 0.6, 1.5), 2, 0.0003, 0.002),
      sr,
      t,
      1.3 * speed(t) * rng.next() ** 2,
    )
  }
  return out
}

export const school: Sfx1Module[] = [
  sound(
    'objects',
    'chalk',
    'Chalk on a board',
    2.3,
    ['blackboard', 'school', 'write', 'teacher', 'lesson'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      let at = 0.004
      for (const long of [0.24, 0.14, 0.3, 0.12, 0.2, 0.34]) {
        // the stick taps the board, whose panel answers, and is dragged
        mix(
          out,
          struck(
            sr,
            [
              [285, 0.7, 0.024],
              [610, 0.55, 0.017],
              [1750, 0.5, 0.006],
              [3600, 0.35, 0.003],
            ],
            0.0003,
            between(rng, 0.95, 1.06),
          ),
          sr,
          at,
          1,
        )
        const drag = stroke(sr, rng, long, between(rng, 3300, 4300), 260, 0.8)
        mix(out, drag, sr, at + 0.008, 0.42)
        mix(out, svf(drag, sr, 'band', 640, 3), sr, at + 0.008, 0.8)
        at += long + between(rng, 0.07, 0.13)
      }
      return room(out, sr, 0.8, 0.22)
    },
  ),

  sound(
    'objects',
    'school-bell',
    'School bell',
    3,
    ['class', 'break', 'ring', 'lesson', 'electric'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      const bell: Mode[] = [
        [1180, 0.4, 0.3],
        [2240, 0.8, 0.26],
        [2252, 0.4, 0.25],
        [3630, 0.6, 0.17],
        [5210, 0.4, 0.1],
        [6950, 0.2, 0.06],
      ]
      const blow = struck(sr, bell, 0.0002)
      // an electric clapper: some twenty-two blows a second
      for (let at = 0.003; at < 1.95; at += between(rng, 0.043, 0.047)) {
        mix(out, blow, sr, at, between(rng, 0.8, 1))
        mix(out, burst(sr, rng, 4200, 0.8, 0.0003, 0.003), sr, at, 0.55)
      }
      return room(out, sr, 1.5, 0.35, 0.3)
    },
  ),

  sound(
    'objects',
    'pencil',
    'Pencil writing',
    2.5,
    ['write', 'paper', 'school', 'draw', 'note'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let at = 0; at < 2.25;) {
        const long = between(rng, 0.06, 0.19)
        const line = stroke(sr, rng, long, between(rng, 1700, 2900), 420)
        mix(out, line, sr, at, between(rng, 0.45, 0.85))
        // the table under the sheet
        mix(out, svf(line, sr, 'band', 370, 2), sr, at, 1.1)
        if (rng.next() < 0.35) mix(out, burst(sr, rng, 520, 1.5, 0.001, 0.008), sr, at, 0.25)
        at += long * between(rng, 0.8, 1) + (rng.next() < 0.2 ? 0.13 : 0.015)
      }
      return room(out, sr, 0.3, 0.12)
    },
  ),

  sound(
    'objects',
    'eraser',
    'Eraser',
    1.7,
    ['rubber', 'delete', 'paper', 'school', 'correct'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let i = 0; i < 8; i++) {
        const way = i % 2 ? 1.18 : 1
        const long = between(rng, 0.13, 0.15)
        mix(out, sweep(sr, rng, long, 780 * way, 1.1, swell(long)), sr, i * 0.135, 0.8)
        mix(out, sweep(sr, rng, long, 2200 * way, 1.2, swell(long)), sr, i * 0.135, 0.25)
        mix(out, burst(sr, rng, 190, 1.2, 0.01, 0.025), sr, i * 0.135 + 0.03, 0.3)
      }
      // the hand wipes the crumbs away
      mix(out, sweep(sr, rng, 0.42, glide(2600, 4200, 0.4), 0.9, swell(0.42, 0.7)), sr, 1.22, 0.35)
      return room(out, sr, 0.3, 0.12)
    },
  ),

  sound(
    'objects',
    'book-close',
    'Book closed',
    0.7,
    ['shut', 'read', 'library', 'thump', 'finish'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // the pages fall together and press the air out, then the cover lands
      mix(
        out,
        sweep(sr, rng, 0.13, glide(2600, 900, 0.13), 0.8, (t) => (t / 0.13) ** 2),
        sr,
        0,
        0.3,
      )
      mix(out, thump(sr, 190, 98, 0.004, 0.038), sr, 0.128, 1)
      mix(out, burst(sr, rng, 420, 0.9, 0.002, 0.022), sr, 0.128, 0.7)
      mix(out, burst(sr, rng, 1700, 0.7, 0.0012, 0.008), sr, 0.128, 0.6)
      mix(out, sweep(sr, rng, 0.16, glide(1300, 500, 0.16), 0.9, hit(0.01, 0.035)), sr, 0.14, 0.25)
      return room(out, sr, 0.6, 0.25)
    },
  ),

  sound(
    'objects',
    'pages-flick',
    'Pages leafed',
    1.8,
    ['book', 'paper', 'flip', 'browse', 'read'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // the edges slip off the thumb, faster and faster, then the rest falls at once
      for (let at = 0.01, i = 0; at < 1.3; i++) {
        const force = (0.5 + 0.5 * ramp(at, 0, 0.8)) * between(rng, 0.55, 1)
        mix(out, burst(sr, rng, between(rng, 2600, 4400), 0.9, 0.0006, 0.005), sr, at, 0.8 * force)
        mix(out, burst(sr, rng, between(rng, 650, 1000), 1.3, 0.001, 0.007), sr, at, 0.45 * force)
        at += between(rng, 0.8, 1.2) / (13 + 32 * ramp(at, 0, 1.1))
      }
      mix(out, sweep(sr, rng, 1.4, glide(1500, 2600, 1.2), 0.8, swell(1.4, 1.5)), sr, 0, 0.13)
      mix(out, burst(sr, rng, 480, 0.8, 0.003, 0.025), sr, 1.34, 0.9)
      mix(out, burst(sr, rng, 1900, 0.8, 0.002, 0.012), sr, 1.34, 0.5)
      return room(out, sr, 0.35, 0.15)
    },
  ),

  sound(
    'objects',
    'dice',
    'Dice roll',
    0.9,
    ['game', 'luck', 'chance', 'throw', 'board game', 'casino'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (const [late, keep] of [
        [0, 0.76],
        [0.045, 0.79],
      ] as const) {
        const size = between(rng, 0.93, 1.08)
        for (const [at, force] of bounces(rng, 0.16, keep, 13)) {
          const edge = size * between(rng, 0.94, 1.06)
          mix(
            out,
            struck(
              sr,
              [
                [2750, 0.7, 0.0065],
                [4350, 0.55, 0.005],
                [6600, 0.3, 0.003],
              ],
              0.0001,
              edge,
            ),
            sr,
            at + late,
            force,
          )
          mix(
            out,
            struck(
              sr,
              [
                [235, 0.6, 0.022],
                [540, 0.5, 0.016],
                [1120, 0.35, 0.009],
              ],
              0.0004,
            ),
            sr,
            at + late,
            0.8 * force,
          )
        }
      }
      return room(out, sr, 0.4, 0.2)
    },
  ),

  sound(
    'objects',
    'card-shuffle',
    'Card shuffle',
    2.1,
    ['cards', 'poker', 'deck', 'casino', 'game', 'deal'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      const card = (at: number, f: number, force: number) => {
        mix(out, burst(sr, rng, f * between(rng, 0.88, 1.14), 1.1, 0.0004, 0.0035), sr, at, force)
        mix(out, burst(sr, rng, 560, 1.4, 0.0008, 0.006), sr, at, 0.35 * force)
      }
      // the two halves riffle together, the bridge falls in, the deck is squared on the table
      for (let i = 0; i < 48; i++)
        card(
          0.01 + 0.78 * (i / 48) ** 0.9 + between(rng, 0, 0.006),
          3100,
          0.4 + 0.45 * swell(48, 0.8)(i),
        )
      for (let i = 0; i < 52; i++)
        card(
          0.98 + 0.46 * (i / 52) ** 0.8 + between(rng, 0, 0.003),
          2300 + 25 * i,
          0.5 * (1 - i / 80),
        )
      mix(out, sweep(sr, rng, 0.48, glide(1800, 3000, 0.48), 1, swell(0.48)), sr, 0.98, 0.16)
      for (const [at, force] of [
        [1.62, 0.7],
        [1.79, 0.9],
      ] as const) {
        mix(
          out,
          struck(
            sr,
            [
              [270, 0.7, 0.02],
              [610, 0.45, 0.012],
            ],
            0.0007,
          ),
          sr,
          at,
          force,
        )
        mix(out, burst(sr, rng, 1900, 0.8, 0.0008, 0.006), sr, at, 0.6 * force)
      }
      return room(out, sr, 0.35, 0.15)
    },
  ),

  sound(
    'objects',
    'chess-piece',
    'Chess move',
    0.4,
    ['chess', 'board game', 'wood', 'place', 'strategy'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // felt under a weighted foot: the edge touches first, then the whole piece sits
      const piece = struck(
        sr,
        [
          [265, 0.8, 0.02],
          [610, 0.8, 0.016],
          [1090, 0.5, 0.011],
          [1960, 0.25, 0.006],
        ],
        0.0009,
      )
      mix(out, piece, sr, 0.003, 0.55)
      mix(out, burst(sr, rng, 1500, 0.8, 0.0012, 0.005), sr, 0.003, 0.2)
      mix(out, piece, sr, 0.062, 1)
      mix(out, burst(sr, rng, 900, 0.8, 0.0018, 0.008), sr, 0.062, 0.35)
      return soft(room(out, sr, 0.35, 0.22), 1.5)
    },
  ),

  sound(
    'objects',
    'game-counter',
    'Board game counter',
    1.4,
    ['board game', 'token', 'move', 'steps', 'pawn'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      for (let i = 0; i < 5; i++) {
        const at = 0.003 + i * 0.245 + between(rng, 0, 0.015)
        const field = between(rng, 0.95, 1.06)
        // light plastic on cardboard: a bright tick, hardly any body
        mix(
          out,
          struck(
            sr,
            [
              [1480, 0.8, 0.008],
              [2690, 0.55, 0.005],
              [4150, 0.25, 0.003],
              [330, 0.3, 0.01],
            ],
            0.0003,
            field,
          ),
          sr,
          at,
          i === 4 ? 1 : 0.7,
        )
        mix(out, burst(sr, rng, 1200, 1, 0.0006, 0.004), sr, at, 0.25)
      }
      return soft(room(out, sr, 0.35, 0.2), 2)
    },
  ),

  sound(
    'objects',
    'prize-wheel',
    'Wheel of fortune',
    3.5,
    ['spin', 'luck', 'prize', 'game show', 'random', 'wheel'],
    (sr, rng, seconds) => {
      const out = buffer(seconds, sr)
      // friction slows the wheel evenly: peg after peg passes the flap, ever more slowly
      const pegs = 38
      for (let i = 0; i < pegs; i++) {
        const at = 0.004 + 3.25 * (1 - Math.sqrt(1 - i / (pegs - 0.7)))
        const slow = i / pegs
        mix(
          out,
          struck(
            sr,
            [
              [880, 0.6, 0.01],
              [1720, 0.8, 0.008],
              [3050, 0.5, 0.005],
              [5100, 0.25, 0.003],
            ],
            0.0002,
            between(rng, 0.97, 1.03),
          ),
          sr,
          at,
          0.75 + 0.25 * slow,
        )
        mix(
          out,
          struck(
            sr,
            [
              [190, 0.5, 0.025],
              [355, 0.35, 0.018],
            ],
            0.001,
          ),
          sr,
          at,
          0.7,
        )
        mix(out, burst(sr, rng, 2500, 1, 0.0004, 0.003), sr, at, 0.35)
      }
      return room(out, sr, 0.6, 0.2)
    },
  ),
]
