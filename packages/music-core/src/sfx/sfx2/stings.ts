// SPDX-License-Identifier: Apache-2.0
/**
 * Stings: short musical, cartoon, party and magic sounds (docs/spec/sound-effects.md). Each is
 * built from what makes the real sound: the mode ratios of the struck body, the source and
 * resonances of a blown or voiced one, the grain rate of paper and rubber. The melodies are
 * written for these files.
 */
import { hit, shape, svf, swell } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Module } from '../sfx1/types'
import { cartoon, festive } from './stings-fun'
import { TAU, harmonics, held, midi, sound, type Mode } from './stings-kit'
import { magic } from './stings-magic'

const MARIMBA: Mode[] = [
  [1, 1, 0.3],
  [3.93, 0.22, 0.07],
  [9.2, 0.07, 0.025],
]

const musical: Sfx1Module[] = [
  // the running sixteenths of a newsroom under a brass call, closed by timpani
  sound(
    'news-ident',
    'News ident',
    'newsid',
    'music',
    3.4,
    'news, broadcast, headline, bulletin, opener',
    (k) => {
      const out = k.buf()
      const step = 0.113
      const run = [50, 50, 57, 50, 60, 50, 57, 53]
      for (let i = 0; i < 16; i++) {
        const x = k.saws(0.2, midi(run[i % 8]!), hit(0.003, 0.05), 2, 0.003)
        k.add(out, svf(x, k.sr, 'low', 1900, 0.9), i * step, i % 4 ? 0.4 : 0.6)
        k.add(out, k.hiss(0.04, 'band', 5200, 2, hit(0.0005, 0.007)), i * step, i % 2 ? 0.14 : 0.24)
      }
      const call: [number, number, number][] = [
        [0, 62, 3],
        [4, 69, 3],
        [8, 67, 2],
        [11, 72, 1.6],
        [13, 70, 2.6],
      ]
      for (const [at, note, length] of call) {
        k.add(out, k.brass(length * step, midi(note), 1.2), at * step, 0.5)
        k.add(out, k.brass(length * step, midi(note - 12), 0.7), at * step, 0.35)
      }
      const end = 16 * step
      for (const note of [50, 57, 62, 66, 69, 74])
        k.add(out, k.brass(1.15, midi(note), 1.1), end, 0.28)
      for (const at of [0, 15 * step, end]) k.add(out, k.drum(73.4, 0.3), at, at === end ? 1 : 0.6)
      k.add(out, k.crash(1.5, 0.5), end, 0.35)
      return k.room(out, 0.25, 1.3)
    },
  ),
  // tine electric piano: almost a sine with a short bell-like tine at the stroke
  sound(
    'podcast-opener',
    'Podcast opener',
    'podcast',
    'music',
    3.4,
    'podcast, intro, show, warm, jingle',
    (k) => {
      const out = k.buf()
      const tine: Mode[] = [
        [1, 1, 0.9],
        [2, 0.3, 0.4],
        [3, 0.1, 0.25],
        [7.1, 0.1, 0.05],
      ]
      const beat = 0.6
      const chords: [number, number[]][] = [
        [0, [41, 57, 60, 64, 67]],
        [1.5, [40, 55, 59, 62, 66]],
        [3, [45, 55, 60, 64, 71]],
      ]
      for (const [at, notes] of chords) {
        for (const [i, note] of notes.entries()) {
          const x = k.modes(at === 3 ? 1.6 : 0.95, midi(note), tine)
          shape(x, k.sr, (t) => 1 + 0.18 * Math.sin(TAU * 5 * t))
          k.add(out, x, at * beat + i * 0.007, i ? 0.24 : 0.5)
        }
        k.add(out, k.kick(), at * beat, 0.7)
      }
      for (const [at, note] of [
        [2, 71],
        [2.25, 74],
        [2.5, 76],
      ] as const)
        k.add(out, k.modes(0.7, midi(note), tine), at * beat, 0.3)
      for (const at of [1, 3])
        k.add(out, k.hiss(0.12, 'band', 2100, 1.6, hit(0.001, 0.022)), at * beat, 0.8)
      return k.room(out, 0.16, 0.7)
    },
  ),
  // rosewood bars tuned 1 : 4 : 10 over tube resonators
  sound(
    'logo-mallet',
    'Logo, mallets',
    'logomall',
    'music',
    1.8,
    'logo, brand, marimba, ident, friendly',
    (k) => {
      const out = k.buf()
      for (const [at, note, g] of [
        [0, 64, 0.7],
        [0.13, 71, 0.75],
        [0.26, 69, 0.75],
        [0.45, 78, 1],
        [0.45, 52, 0.8],
        [0.45, 71, 0.5],
      ] as const) {
        k.add(out, k.modes(1.3, midi(note), MARIMBA, (330 / midi(note)) ** 0.5), at, g)
        k.add(out, k.hiss(0.03, 'band', 1300, 1, hit(0.0008, 0.005)), at, 0.2)
      }
      return k.room(out, 0.22, 0.9)
    },
  ),
  sound(
    'logo-piano',
    'Logo, piano',
    'logopno',
    'music',
    3.2,
    'logo, brand, piano, ident, elegant',
    (k) => {
      const out = k.buf()
      for (const [at, note, g] of [
        [0, 56, 0.6],
        [0.17, 63, 0.6],
        [0.34, 70, 0.7],
        [0.51, 67, 0.6],
        [0.85, 44, 0.6],
        [0.86, 60, 0.45],
        [0.87, 75, 0.9],
      ] as const)
        k.add(out, k.piano(k.s - at, midi(note)), at, g)
      return k.room(out, 0.3, 1.8, 3200)
    },
  ),
  // detuned saws behind a filter that opens and closes
  sound(
    'logo-synth',
    'Logo, synth',
    'logosyn',
    'music',
    2.8,
    'logo, brand, synth, tech, ident',
    (k) => {
      const out = k.buf()
      for (const note of [48, 55, 62, 64])
        k.add(
          out,
          k.saws(
            k.s,
            midi(note),
            (t) => Math.min(1, t / 0.5) ** 2 * Math.exp(-Math.max(0, t - 0.9) / 0.6),
            4,
            0.006,
            30,
          ),
          0,
          0.3,
        )
      const pad = svf(out, k.sr, 'low', (t) => 250 + 4600 * swell(2.3, 0.75)(t), 1.3)
      k.add(
        pad,
        k.tone(
          k.s,
          midi(36),
          (t) => Math.min(1, t / 0.4) * Math.exp(-Math.max(0, t - 0.9) / 0.5),
          [1, 0.4],
        ),
        0,
        0.3,
      )
      for (const [at, note] of [
        [0.7, 79],
        [0.92, 86],
      ] as const)
        k.add(pad, k.tone(k.s - at, midi(note), hit(0.004, 0.4), [1, 0.25, 0.12]), at, 0.55)
      return k.room(pad, 0.35, 1.6, 5000)
    },
  ),
  // a diminished climb that stops on its open tritone
  sound(
    'question-sting',
    'Question sting',
    'question',
    'music',
    1.7,
    'question, curious, puzzle, wonder, quiz',
    (k) => {
      const out = k.buf()
      for (const [i, note] of [57, 60, 63, 66].entries())
        k.add(out, k.pluck(0.35, midi(note), 0.09, 0.3), i * 0.14, 0.9)
      for (const note of [69, 75]) {
        const x = k.modes(1.1, midi(note), [
          [1, 1, 0.5],
          [4, 0.14, 0.1],
          [10, 0.04, 0.03],
        ])
        k.add(
          out,
          shape(x, k.sr, (t) => 1 + 0.35 * Math.sin(TAU * 6.5 * t)),
          0.56,
          0.55,
        )
      }
      return k.room(out, 0.2, 0.8)
    },
  ),
  // a game show's bell machine: one struck bell, repeated before it can die away
  sound(
    'correct-answer',
    'Correct answer',
    'correct',
    'music',
    1.3,
    'correct, right, quiz, bell, yes',
    (k) => {
      const out = k.buf()
      for (const [at, g] of [
        [0, 0.7],
        [0.1, 0.8],
        [0.2, 0.9],
        [0.3, 1],
      ] as const) {
        k.add(out, k.bell(1, 1174.7, 0.75), at, g)
        k.add(out, k.bell(1, 1480, 0.7), at, g * 0.6)
      }
      return k.room(out, 0.12, 0.5, 6000)
    },
  ),
  // an electromagnet's armature: two rough low saws that beat, through a small horn
  sound(
    'wrong-buzzer',
    'Wrong answer buzzer',
    'wrongbuz',
    'music',
    0.9,
    'wrong, buzzer, quiz, incorrect, no',
    (k) => {
      const on = held(0.8, 0.006, 0.04)
      const out = k.tone(k.s, 116.5, on, harmonics(40, 0.45))
      k.add(out, k.tone(k.s, 123.8, on, harmonics(38, 0.45)), 0, 0.9)
      const horn = k.resonate(out, [
        [420, 1.5, 0.8],
        [1150, 2, 1],
        [2500, 2, 0.6],
      ])
      return k.room(k.drive(k.add(horn, out, 0, 0.35), 1.6), 0.1, 0.3)
    },
  ),
  // two bars of thinking time at 120 beats a minute, played twice with a turned ending
  sound(
    'quiz-clock-loop',
    'Quiz clock loop',
    'quizclk',
    'music',
    8,
    'quiz, countdown, thinking, timer, suspense',
    (k) => {
      const out = k.buf()
      const line = [57, 0, 60, 64, 0, 63, 60, 0, 58, 0, 62, 65, 0, 64, 62, 0]
      const answer = [57, 0, 60, 64, 0, 67, 66, 0, 65, 0, 62, 58, 0, 56, 59, 0]
      for (const [i, note] of [...line, ...answer].entries()) {
        // the loop joins in the middle of a ringing note, not in a silence
        const at = 0.35 + i * 0.25
        if (note) k.around(out, k.pluck(0.6, midi(note), 0.12, 0.27), at, 0.8)
        if (i % 2 === 0) {
          const tick = k.modes(0.15, i % 4 ? 1050 : 1400, [
            [1, 1, 0.014],
            [2.6, 0.4, 0.007],
          ])
          k.around(out, tick, at, 0.55)
        }
        if (i % 8 === 0) k.around(out, k.drum(midi(i % 16 ? 34 : 33), 0.22, 0.2), at, 0.9)
      }
      // whole numbers of cycles in 8 s, so the drone joins itself
      k.add(
        out,
        k.tone(k.s, 110, () => 0.06, [1, 0.5, 0.4, 0.2]),
      )
      return k.room(out, 0.25, 1, 4000, true)
    },
  ),
  sound(
    'fanfare-short',
    'Short fanfare',
    'fanfare',
    'music',
    2.7,
    'fanfare, trumpets, royal, announce, winner',
    (k) => {
      const out = k.buf()
      const parts: [number, number, number[]][] = [
        [0, 0.1, [70]],
        [0.12, 0.1, [70]],
        [0.24, 0.1, [70]],
        [0.36, 0.3, [74, 65]],
        [0.7, 0.15, [72, 63]],
        [0.87, 0.15, [74, 65]],
        [1.05, 1.15, [77, 70, 74, 58]],
      ]
      for (const [at, length, notes] of parts)
        for (const note of notes)
          k.add(out, k.brass(length, midi(note), 1.4), at + k.between(0, 0.008), 0.55)
      for (const at of [0, 0.12, 0.24, 0.36, 1.05]) k.add(out, k.snare(), at, 0.28)
      k.add(out, k.drum(58.3 * 2, 0.25), 1.05, 0.8)
      return k.room(out, 0.35, 1.7, 5000)
    },
  ),
  sound(
    'drum-fill',
    'Drum fill',
    'drumfill',
    'music',
    2.9,
    'drums, fill, rock, band, transition',
    (k) => {
      const out = k.buf()
      const step = 0.107
      for (let i = 0; i < 14; i++) {
        const accent = (i % 4 === 0 ? 1 : 0.68) * k.between(0.92, 1)
        const x =
          i < 5
            ? k.snare()
            : k.drum(i < 8 ? 196 : i < 11 ? 138 : 92, i < 8 ? 0.11 : i < 11 ? 0.15 : 0.2)
        k.add(out, x, i * step + k.between(0, 0.004), accent)
        if (i % 4 === 0) k.add(out, k.kick(), i * step, 0.5)
      }
      k.add(out, k.kick(), 14 * step, 1)
      k.add(out, k.crash(1.4, 0.55), 14 * step, 0.95)
      return k.room(k.drive(out, 1.3), 0.14, 0.5)
    },
  ),
  // soft mallets wake the low modes first; the bright ones follow as the plate goes chaotic
  sound(
    'cymbal-swell',
    'Cymbal swell',
    'cymswell',
    'music',
    3.4,
    'cymbal, swell, crescendo, build, roll',
    (k) => {
      const peak = 2.25
      const rise = (tau: number) => (t: number) =>
        t < peak ? Math.exp((t - peak) / tau) : Math.exp(-(t - peak) / 0.42)
      const out = shape(k.metal(k.s, 280, 3000, 40, 60), k.sr, rise(0.85))
      k.add(out, shape(k.metal(k.s, 3000, 11_000, 40, 60), k.sr, rise(0.45)))
      const roll = (t: number) => 1 + 0.2 * Math.sin(TAU * 14 * t) * (t < peak ? 1 : 0)
      k.add(
        out,
        k.hiss(k.s, 'high', 4200, 0.7, (t) => rise(0.38)(t) * roll(t)),
        0,
        0.6,
      )
      return k.room(
        k.add(
          out,
          k.hiss(k.s, 'band', 900, 0.6, (t) => rise(0.9)(t) * roll(t)),
          0,
          0.25,
        ),
        0.15,
        1,
      )
    },
  ),
  // a brass tube's bending modes: the 4th, 5th and 6th are near 2 : 3 : 4, the pitch we hear
  sound(
    'tubular-bell',
    'Tubular bell',
    'tubebell',
    'music',
    3.5,
    'bell, chime, church, hour, solemn',
    (k) => {
      const f = 392
      const list: Mode[] = [
        [0.22, 0.12, 2],
        [0.62, 0.3, 2.4],
        [1.21, 0.4, 2],
        [2, 0.9, 1.7],
        [2.002, 0.4, 1.9],
        [2.99, 0.8, 1.1],
        [4.17, 0.6, 0.7],
        [5.56, 0.35, 0.4],
        [7.1, 0.2, 0.22],
        [8.9, 0.12, 0.12],
      ]
      const out = k.modes(k.s, f, list)
      k.add(out, k.hiss(0.05, 'band', 3000, 1, hit(0.0006, 0.007)), 0, 0.7)
      return k.room(out, 0.2, 2.2, 3500)
    },
  ),
  // every mode of a hand-beaten bowl is a pair a hertz or two apart, so each one beats slowly
  sound(
    'singing-bowl',
    'Singing bowl',
    'singbowl',
    'music',
    3.5,
    'bowl, meditation, calm, yoga, zen',
    (k) => {
      const list: Mode[] = []
      for (const [ratio, amp, tau, split] of [
        [1, 1, 5, 1.1],
        [2.71, 0.6, 3, 2.3],
        [5.02, 0.3, 1.6, 3.1],
        [7.95, 0.1, 0.7, 4],
      ] as const)
        list.push([ratio, amp, tau], [ratio + split / 233, amp * 0.65, tau])
      const out = shape(k.modes(k.s, 233, list), k.sr, (t) => 1 - Math.exp(-t / 0.012))
      k.add(out, k.hiss(0.08, 'low', 500, 0.8, hit(0.004, 0.015)), 0, 0.6)
      return shape(k.room(out, 0.15, 1.8, 3000), k.sr, (t) => Math.min(1, (k.s - t) / 0.7))
    },
  ),
  sound(
    'wind-chimes',
    'Wind chimes',
    'windchim',
    'music',
    3.5,
    'chimes, garden, breeze, relax, metal',
    (k) => {
      const out = k.buf()
      const tubes = [81, 83, 86, 88, 90, 93]
      let at = 0
      while (at < 2.4) {
        const f = midi(tubes[Math.floor(k.rng.next() * tubes.length)]!)
        k.add(out, k.bell(k.s - at, f, 1.7), at, k.between(0.25, 1) * (1 - at / 4))
        at += k.rng.next() < 0.45 ? k.between(0.03, 0.08) : k.between(0.14, 0.42)
      }
      return k.room(out, 0.12, 1.2, 6000)
    },
  ),
  // a bent steel rod: so many inharmonic modes that no pitch wins
  sound(
    'triangle-ting',
    'Triangle',
    'triangle',
    'music',
    2.4,
    'triangle, ting, percussion, bright, orchestra',
    (k) => {
      const out = k.modes(k.s, 1180, [
        [1, 0.25, 0.9],
        [1.63, 0.3, 1],
        [1.6316, 0.2, 1],
        [2.41, 0.5, 0.95],
        [2.4127, 0.3, 0.9],
        [3.37, 0.7, 0.85],
        [3.374, 0.45, 0.8],
        [4.52, 0.65, 0.7],
        [4.5262, 0.5, 0.7],
        [5.83, 0.6, 0.55],
        [7.31, 0.5, 0.42],
        [7.318, 0.3, 0.4],
        [8.96, 0.4, 0.3],
        [10.8, 0.3, 0.22],
        [12.7, 0.22, 0.15],
      ])
      return k.add(out, k.hiss(0.02, 'high', 7000, 0.8, hit(0.0004, 0.003)), 0, 0.5)
    },
  ),
  // clamped tines: the overtone lies far off (6.3 times), the thumb nail and the box add a knock
  sound(
    'kalimba-run',
    'Kalimba run',
    'kalimba',
    'music',
    2,
    'kalimba, thumb piano, gentle, africa, run',
    (k) => {
      const out = k.buf()
      for (const [i, note] of [67, 72, 69, 74, 72, 76, 74, 79].entries()) {
        const at = i * 0.115
        k.add(
          out,
          k.modes(1.1, midi(note), [
            [1, 1, 0.32],
            [2, 0.08, 0.2],
            [6.27, 0.14, 0.035],
          ]),
          at,
          i === 7 ? 1 : 0.8,
        )
        k.add(out, k.hiss(0.05, 'band', 420, 1.4, hit(0.001, 0.012)), at, 0.5)
      }
      return k.room(out, 0.16, 0.6)
    },
  ),
  sound(
    'harp-down',
    'Harp run down',
    'harpdown',
    'music',
    2.4,
    'harp, dream, descend, flashback, sleep',
    (k) => {
      const out = k.buf()
      const scale = [0, 2, 4, 6, 8, 10]
      for (let i = 0; i < 19; i++) {
        const note = 50 + 12 * Math.floor((18 - i) / 6) + scale[(18 - i) % 6]!
        k.add(
          out,
          k.pluck(1.4, midi(note), 0.42 * (300 / midi(note)) ** 0.35, 0.36, 1.5),
          1.35 * (i / 18) ** 1.12,
          0.6 + 0.02 * i,
        )
      }
      return k.room(out, 0.3, 1.5)
    },
  ),
  // the whole orchestra in one short chord; players never start in the same millisecond
  sound(
    'orchestra-hit',
    'Orchestra hit',
    'orchhit',
    'music',
    1.3,
    'orchestra, stab, dramatic, accent, hit',
    (k) => {
      const out = k.buf()
      for (const note of [36, 43, 48, 51, 55, 60, 63, 67, 72, 79]) {
        const x = k.saws(0.6, midi(note), hit(0.008, 0.13), 3, 0.006, 30)
        k.add(
          out,
          svf(x, k.sr, 'low', (t) => 900 + 6500 * Math.exp(-t / 0.09)),
          k.between(0, 0.014),
          0.4,
        )
      }
      for (const note of [48, 60, 63, 67])
        k.add(out, k.brass(0.26, midi(note), 1.8), k.between(0, 0.01), 0.35)
      k.add(out, k.drum(65.4, 0.25), 0.003, 1)
      k.add(out, k.crash(0.9, 0.2), 0.003, 0.35)
      return k.room(out, 0.4, 1.3)
    },
  ),
  // three turns of a record at 33⅓: its own scratch comes round every 1.8 s
  sound(
    'vinyl-crackle-loop',
    'Vinyl crackle loop',
    'vinyl',
    'music',
    5.4,
    'vinyl, record, crackle, retro, lo-fi',
    (k) => {
      const long = k.s + LOOP_FADE
      const out = k.hiss(long, 'band', 3400, 0.4, () => 0.05)
      k.add(
        out,
        k.hiss(long, 'low', 130, 0.8, () => 0.25),
      )
      k.add(
        out,
        svf(
          k.grains(long, () => 34, 0.0004),
          k.sr,
          'band',
          3600,
          0.7,
        ),
        0,
        0.7,
      )
      k.add(
        out,
        svf(
          k.grains(long, () => 5, 0.0012),
          k.sr,
          'band',
          1300,
          0.9,
        ),
        0,
        1.1,
      )
      const loop = seamless(out, k.sr, k.s)
      for (let turn = 0; turn < 3; turn++)
        for (const [at, g] of [
          [0.6, 0.5],
          [0.665, 0.3],
          [1.32, 0.35],
        ] as const)
          k.around(loop, k.hiss(0.03, 'band', 1900, 0.8, hit(0.0004, 0.0022)), turn * 1.8 + at, g)
      return loop
    },
  ),
  // loose rivets in a wooden box, shaken by a ball on a spring: the rattle keeps its rate as it fades
  sound(
    'vibraslap',
    'Vibraslap',
    'vibslap',
    'music',
    1.7,
    'rattle, percussion, latin, western, comedy',
    (k) => {
      const out = k.buf()
      k.add(
        out,
        k.modes(0.2, 1500, [
          [1, 1, 0.012],
          [1.8, 0.6, 0.008],
        ]),
        0,
        0.5,
      )
      for (let at = 0.012; at < 1.6; at += 0.037 * k.between(0.9, 1.1)) {
        const x = k.slips(0.035, () => 260, 0.6)
        shape(x, k.sr, hit(0.0003, 0.011))
        k.add(
          out,
          k.resonate(x, [
            [1900, 9, 1],
            [2750, 11, 1.2],
            [4300, 9, 0.7],
            [6100, 6, 0.4],
          ]),
          at,
          6 * Math.exp(-at / 0.42) * k.between(0.75, 1),
        )
      }
      return k.room(out, 0.12, 0.5)
    },
  ),
  // folded sheet steel: two strong modes about a fifth apart, quickly damped by the hand
  sound(
    'cowbell-hit',
    'Cowbell',
    'cowbell',
    'music',
    0.5,
    'cowbell, percussion, metal, latin, accent',
    (k) => {
      const out = k.modes(k.s, 562, [
        [1, 1, 0.085],
        [1.507, 0.95, 0.07],
        [2.31, 0.3, 0.05],
        [3.62, 0.4, 0.035],
        [4.9, 0.25, 0.025],
        [7.3, 0.15, 0.012],
      ])
      k.add(out, k.hiss(0.02, 'band', 2800, 1, hit(0.0005, 0.004)), 0, 0.8)
      return k.drive(out, 1.4)
    },
  ),
  // pairs of small discs striking each other: random grains ringing at the discs' resonances
  sound(
    'tambourine-shake',
    'Tambourine shake',
    'tambour',
    'music',
    1.3,
    'tambourine, shake, jingle, percussion, folk',
    (k) => {
      const shakes = [0.01, 0.13, 0.25, 0.37, 0.55]
      const rate = (t: number) =>
        shakes.reduce(
          (sum, at, i) =>
            sum +
            (t > at
              ? (i === 4 ? 5200 : i % 2 ? 1500 : 2600) *
                Math.exp(-(t - at) / (i === 4 ? 0.13 : 0.028))
              : 0),
          20,
        )
      const x = k.grains(k.s, rate, 0.0006)
      const out = k.resonate(x, [
        [4700, 22, 0.7],
        [6350, 26, 1],
        [8100, 28, 1],
        [10_400, 24, 0.7],
      ])
      k.add(out, k.drum(210, 0.05, 0.6), 0.55, 0.16)
      return k.room(out, 0.1, 0.4, 7000)
    },
  ),
  // round bells with a loose ball, on a harness that is shaken twice a second
  sound(
    'sleigh-bells-loop',
    'Sleigh bells loop',
    'sleigh',
    'music',
    4.8,
    'sleigh, christmas, winter, bells, santa',
    (k) => {
      const long = k.s + LOOP_FADE
      const rate = (t: number) => {
        const step = Math.floor((t + 0.05) / 0.3)
        return 130 + (step % 2 ? 1200 : 3000) * Math.exp(-(((t + 0.05) % 0.3) / 0.055))
      }
      const x = k.grains(long, rate, 0.0008)
      const out = k.resonate(x, [
        [2500, 40, 0.5],
        [3380, 45, 0.7],
        [5300, 60, 1],
        [6500, 60, 1],
        [8300, 60, 0.8],
        [9800, 50, 0.5],
      ])
      return k.room(seamless(out, k.sr, k.s), 0.15, 0.8, 6000, true)
    },
  ),
  // ranks of pipes at the octaves and the twelfth, each speaking with a breath of chiff
  sound(
    'organ-chord',
    'Church organ chord',
    'organ',
    'music',
    3.5,
    'organ, church, wedding, solemn, chord',
    (k) => {
      const out = k.buf()
      for (const note of [43, 55, 58, 62, 67]) {
        for (const [ratio, g] of [
          [0.5, note === 43 ? 0.7 : 0],
          [1, 1],
          [2, 0.6],
          [3, 0.28],
          [4, 0.3],
          [6, 0.14],
          [8, 0.12],
        ] as const) {
          if (!g) continue
          const f = midi(note) * ratio * (1 + k.between(-0.0009, 0.0009))
          const delay = k.between(0, 0.03)
          k.add(
            out,
            k.tone(2.2, f, held(2.2, 0.05 + 6 / f, 0.06), [1, 0.35, 0.22, 0.1, 0.06]),
            delay,
            g * 0.3,
          )
          k.add(out, k.hiss(0.12, 'band', f * 2, 6, hit(0.012, 0.03)), delay, g * 0.12)
        }
      }
      return k.room(out, 0.5, 3, 3500)
    },
  ),
]

/** sfx2's group of short musical, cartoon, festive and magic sounds */
export const stings: Sfx1Module[] = [...musical, ...cartoon, ...festive, ...magic]
