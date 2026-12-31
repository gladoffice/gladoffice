// SPDX-License-Identifier: Apache-2.0
/**
 * The sounds of games (docs/spec/sound-effects.md). The retro ones keep to what an 8-bit
 * console could do: its few waveforms, and pitch and volume that change once a video frame.
 */
import { buffer, hit, lowpass, mix, noise, shape, svf, swell, tone, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { fork, glide, midi, TAU, type Curve } from './kit'
import {
  gate,
  pulse,
  HALF,
  QUARTER,
  EIGHTH,
  TRIANGLE,
  frames,
  heldNoise,
  play,
  puff,
  strike,
  mallet,
  room,
  wrap,
  sound,
} from './ui-games-kit'

const retroJump = sound(
  'retro-jump',
  'games',
  'Retro jump',
  0.32,
  ['jump', 'retro', 'arcade', 'game', 'chiptune', 'hop'],
  (sr, _rng, seconds) => {
    // the pitch dips for two frames as the knees bend, then leaps and slows towards the top
    const hz = frames((t) =>
      t < 0.034 ? 262 - 1300 * t : 210 * (1 + 2.3 * Math.sqrt((t - 0.034) / 0.28)),
    )
    const amp = frames((t) => Math.round(15 * (1 - (t / 0.32) ** 1.5)) / 15)
    return play(buffer(seconds, sr), sr, 0.001, 0.31, hz, amp, QUARTER)
  },
)

const retroHurt = sound(
  'retro-hurt',
  'games',
  'Retro hurt',
  0.38,
  ['hurt', 'damage', 'retro', 'arcade', 'game', 'hit'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    // every other frame drops a tritone while the whole falls: a buzz of being knocked back
    const hz = frames((t) => 520 * Math.exp(-t / 0.17) * (Math.round(t * 60) % 2 ? 0.707 : 1) + 45)
    const amp = frames((t) => Math.max(0, 1 - t / 0.36))
    play(out, sr, 0.001, 0.37, hz, amp, HALF, 0.8)
    const crash = heldNoise(Math.round(0.16 * sr), sr, frames(glide(9000, 1800, 0.16)), rng)
    return mix(
      out,
      shape(
        crash,
        sr,
        frames((t) => Math.max(0, 1 - t / 0.15)),
      ),
      sr,
      0.001,
      0.4,
    )
  },
)

const powerUp = sound(
  'power-up',
  'games',
  'Power-up',
  1,
  ['power up', 'boost', 'upgrade', 'retro', 'game', 'grow'],
  (sr, _rng, seconds) => {
    // a four-note figure, two frames a note, that starts a whole tone higher each time round
    const steps = frames((t) => {
      const k = Math.floor(t * 30)
      return midi(55 + 2 * Math.floor(k / 4) + [0, 7, 12, 19][k % 4]!)
    })
    const amp = frames((t) => 0.55 + 0.45 * Math.min(1, t / 0.7) - Math.max(0, (t - 0.8) / 0.17))
    const out = buffer(seconds, sr)
    play(out, sr, 0.001, 0.97, steps, (t) => Math.max(0, amp(t)), QUARTER, 0.7)
    return play(
      out,
      sr,
      0.001,
      0.97,
      (t) => steps(t) / 2,
      (t) => Math.max(0, amp(t)),
      TRIANGLE,
      0.5,
    )
  },
)

const powerDown = sound(
  'power-down',
  'games',
  'Power-down',
  1.2,
  ['power down', 'lose', 'shutdown', 'shrink', 'retro', 'game'],
  (sr, _rng, seconds) => {
    // a motor running out: pitch and its flutter slow down together
    let flutter = 0
    const amps = pulse(0.4, 40)
    const n = Math.round(1.17 * sr)
    const fall: Curve = (t) => 620 * 2 ** (-3.3 * (t / 1.17) ** 1.25)
    const hz: Curve = (t) => {
      flutter += (TAU * (24 * 2 ** (-2.6 * (t / 1.17)))) / sr
      return fall(t) * (1 + 0.09 * Math.sin(flutter))
    }
    const x = tone(n, sr, hz, (t) => 1 - (t / 1.17) ** 3, amps)
    return mix(
      buffer(seconds, sr),
      svf(x, sr, 'low', (t) => 5200 * 2 ** (-2.2 * (t / 1.17))),
      sr,
      0.001,
    )
  },
)

/** a chip melody: `[start, length, note]` in seconds, with vibrato on what is held */
function chipTune(
  out: Signal,
  sr: number,
  notes: [number, number, number][],
  amps: number[],
  gain: number,
  fade = 0.6,
): Signal {
  for (const [at, length, note] of notes) {
    const hz = frames(
      (t) => midi(note) * (1 + (t > 0.18 ? 0.011 * Math.sin(TAU * 6 * (t - 0.18)) : 0)),
    )
    const amp: Curve = (t) => gate(length, 0.002)(t) * (1 - fade * frames((u) => u / length)(t))
    play(out, sr, at, length, hz, amp, amps, gain)
  }
  return out
}

const gameOver = sound(
  'game-over',
  'games',
  'Game over',
  2.9,
  ['game over', 'lose', 'defeat', 'retro', 'arcade', 'end'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    const lead: [number, number, number][] = [
      [0, 0.2, 76],
      [0.24, 0.2, 74],
      [0.48, 0.2, 71],
      [0.72, 0.42, 72],
      [1.2, 0.2, 69],
      [1.44, 0.2, 65],
      [1.68, 1.15, 64],
    ]
    chipTune(out, sr, lead, QUARTER, 0.6, 0.8)
    chipTune(
      out,
      sr,
      lead.map(([at, length, note]) => [at, length, note - (note === 64 ? 7 : 8)]),
      HALF,
      0.22,
      0.8,
    )
    chipTune(
      out,
      sr,
      [
        [0, 0.68, 45],
        [0.72, 0.44, 41],
        [1.2, 0.44, 38],
        [1.68, 1.1, 33],
      ],
      TRIANGLE,
      0.5,
      0.5,
    )
    const thump = heldNoise(Math.round(0.2 * sr), sr, glide(2600, 500, 0.15), rng)
    return mix(out, shape(thump, sr, hit(0.001, 0.04)), sr, 1.68, 0.35)
  },
)

const extraLife = sound(
  'extra-life',
  'games',
  'Extra life',
  0.95,
  ['extra life', 'bonus', 'retro', 'arcade', 'game', 'reward'],
  (sr, _rng, seconds) => {
    const out = buffer(seconds, sr)
    const run = [77, 81, 84, 81, 86, 89]
    const notes = run.map((note, k): [number, number, number] => [
      k * 0.075,
      k === run.length - 1 ? 0.42 : 0.07,
      note,
    ])
    chipTune(out, sr, notes, EIGHTH, 1, 0.85)
    // the second pulse channel is the echo
    return chipTune(
      out,
      sr,
      notes.map(([at, length, note]) => [at + 0.11, length, note]),
      EIGHTH,
      0.35,
      0.9,
    )
  },
)

const teleport = sound(
  'teleport',
  'science-fiction',
  'Teleport',
  1.6,
  ['teleport', 'warp', 'beam', 'portal', 'magic', 'space'],
  (sr, rng, seconds) => {
    const events = fork(rng)
    const out = buffer(seconds, sr)
    const length = 0.85
    const n = Math.round(length * sr)
    // the body breaks up: a cluster climbs while its flicker speeds up from 9 to 45 a second
    let flicker = 0
    const chop = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      flicker += (TAU * glide(9, 45, length)(i / sr)) / sr
      chop[i] = 0.55 + 0.45 * Math.sin(flicker)
    }
    const rise: Curve = (t) => (t / length) ** 1.4 * gate(length, 0.012)(t)
    for (const ratio of [1, 1.335, 1.782, 2.51])
      play(
        out,
        sr,
        0,
        length,
        (t) => glide(240, 1500, length)(t) * ratio,
        rise,
        [1, 0.3, 0.12],
        0.3,
      )
    const air = svf(noise(n, rng), sr, 'band', glide(900, 7000, length), 2.5)
    mix(out, shape(air, sr, rise), sr, 0, 0.7)
    for (let i = 0; i < n; i++) out[i] = out[i]! * chop[i]!
    // and is gone: a small pop of air closing in, then dust
    play(out, sr, length - 0.01, 0.2, glide(900, 110, 0.06), hit(0.002, 0.03), [1, 0.2], 0.9)
    for (let k = 0; k < 7; k++)
      mallet(out, sr, length + 0.03 + k * 0.05, 1500 + 2600 * events.next(), 0.04, 0.16 * 0.8 ** k)
    return room(out, sr, 1.1, 0.4, 0.2)
  },
)

const shield = sound(
  'shield',
  'games',
  'Shield',
  1.4,
  ['shield', 'protect', 'force field', 'defense', 'energy', 'game'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    const n = Math.round(1.2 * sr)
    const saw = Array.from({ length: 40 }, (_, k) => 1 / (k + 1))
    const level: Curve = (t) => Math.min(1, t / 0.16) ** 2 * Math.exp(-Math.max(0, t - 0.25) / 0.26)
    // the field closes: a detuned hum whose formant opens fast and settles
    const hum = tone(n, sr, (t) => 98 + 12 * Math.min(1, t / 0.2), level, saw)
    mix(
      hum,
      tone(n, sr, (t) => 98.9 + 12.3 * Math.min(1, t / 0.2), level, saw),
      sr,
    )
    const open: Curve = (t) =>
      t < 0.2 ? glide(260, 2600, 0.2)(t) : 700 + 1900 * Math.exp(-(t - 0.2) / 0.16)
    mix(out, svf(hum, sr, 'band', open, 2.4), sr, 0, 0.7)
    mix(out, svf(hum, sr, 'low', 420), sr, 0, 0.35)
    // it rings like a thin dome when it shuts
    strike(
      out,
      sr,
      0.19,
      [
        [587, 0.5, 0.24],
        [1409, 0.4, 0.19],
        [2348, 0.3, 0.13],
        [3687, 0.18, 0.08],
      ],
      0.5,
    )
    puff(out, sr, rng, 0.185, 3200, 0.8, 0.004, 0.03, 0.3)
    return room(out, sr, 0.9, 0.22)
  },
)

const chestOpens = sound(
  'treasure-chest',
  'games',
  'Treasure chest',
  2.7,
  ['treasure', 'chest', 'open', 'loot', 'gold', 'game'],
  (sr, rng, seconds) => {
    const creak = fork(rng)
    const glints = fork(rng)
    const out = buffer(seconds, sr)
    // the hasp
    puff(out, sr, rng, 0.004, 2300, 1, 0.001, 0.006, 0.9)
    strike(
      out,
      sr,
      0.004,
      [
        [760, 0.6, 0.03],
        [1930, 0.5, 0.022],
        [3310, 0.3, 0.014],
      ],
      0.8,
    )
    // the hinge sticks and slips: a pulse per slip, heard through the boards of the lid
    const n = Math.round(0.85 * sr)
    const slips = new Float64Array(n)
    let next = 0
    for (let i = 0; i < n; i++) {
      if (i < next) continue
      const u = i / n
      // one sample long: scaled so that the pulse weighs the same at every rate
      slips[i] = (sr / 44_100) * (0.7 + 0.6 * creak.next()) * Math.sin(Math.PI * u) ** 0.7
      const rate = 48 + 85 * u + 32 * Math.sin(TAU * 1.6 * u)
      next += (sr / rate) * (0.93 + 0.14 * creak.next())
    }
    const lid = buffer(0.85, sr)
    for (const [hz, q, gain] of [
      [340, 9, 1],
      [610, 12, 0.9],
      [985, 14, 0.8],
      [1620, 14, 0.55],
      [2480, 12, 0.3],
    ] as const)
      mix(lid, svf(slips, sr, 'band', hz, q), sr, 0, gain * q)
    mix(out, lid, sr, 0.12, 2.1)
    // the lid falls back, and the gold shines
    strike(
      out,
      sr,
      0.98,
      [
        [118, 1, 0.06],
        [231, 0.7, 0.04],
        [402, 0.4, 0.025],
      ],
      0.8,
    )
    puff(out, sr, rng, 0.98, 600, 0.7, 0.001, 0.02, 0.5)
    for (const [k, note] of [74, 78, 81, 85, 88, 90, 93, 97].entries())
      mallet(out, sr, 1.06 + k * 0.062, midi(note), 0.2 + 0.02 * k, 0.32 + 0.02 * k, 1.5)
    for (let k = 0; k < 12; k++)
      mallet(
        out,
        sr,
        1.35 + k * 0.07 + 0.03 * glints.next(),
        2900 + 3300 * glints.next(),
        0.05,
        0.1,
      )
    return room(out, sr, 1.1, 0.24)
  },
  'chest',
)

const heal = sound(
  'heal',
  'games',
  'Heal',
  1.9,
  ['heal', 'health', 'restore', 'recover', 'potion', 'magic'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    // warmth rises: slow voices, each a little detuned against itself, enter upwards
    for (const [k, note] of [62, 69, 74, 78, 83].entries()) {
      const at = k * 0.13
      const amp: Curve = (t) => Math.min(1, t / 0.14) ** 2 * Math.exp(-Math.max(0, t - 0.2) / 0.3)
      for (const detune of [0.9965, 1.0035])
        play(out, sr, at, 1.9 - at, midi(note) * detune, amp, [1, 0.18, 0.05], 0.3)
    }
    const n = Math.round(1.2 * sr)
    const air = svf(noise(n, rng), sr, 'band', glide(1800, 6500, 1.1), 2)
    mix(out, shape(air, sr, swell(1.2, 0.9)), sr, 0, 0.14)
    for (let k = 0; k < 8; k++)
      mallet(out, sr, 0.3 + k * 0.095, midi([86, 90, 93, 98][k % 4]! + (k > 3 ? 5 : 0)), 0.07, 0.13)
    return room(out, sr, 1.2, 0.35)
  },
)

const menuMove = sound(
  'menu-move',
  'games',
  'Menu move',
  0.09,
  ['menu', 'cursor', 'select', 'retro', 'game', 'blip'],
  (sr, _rng, seconds) => {
    const hz: Curve = (t) => (t < 1 / 60 ? 988 : 1319)
    return play(
      buffer(seconds, sr),
      sr,
      0.001,
      0.075,
      hz,
      (t) => gate(0.075, 0.002)(t) * (1 - 9 * t),
      HALF,
    )
  },
)

const bossWarning = sound(
  'boss-warning',
  'games',
  'Boss warning',
  3.2,
  ['boss', 'warning', 'danger', 'siren', 'alarm', 'game'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    const saw = Array.from({ length: 14 }, (_, k) => 1 / (k + 1))
    const horn = buffer(seconds, sr)
    for (let k = 0; k < 3; k++) {
      const at = 0.004 + k * 0.92
      const amp: Curve = (t) => Math.min(1, t / 0.05) * gate(0.72, 0.04)(t)
      // two horns a semitone apart grind against each other while both are pushed up
      for (const [hz, gain] of [
        [233, 0.5],
        [246.9, 0.5],
        [116.5, 0.6],
      ] as const)
        play(horn, sr, at, 0.72, glide(hz * 0.8, hz * 1.12, 0.6), amp, saw, gain)
      play(out, sr, at, 0.7, glide(95, 44, 0.12), hit(0.003, 0.14), [1, 0.5, 0.25], 1.1)
      puff(out, sr, rng, at, 500, 0.7, 0.001, 0.03, 0.6)
    }
    const throat = svf(horn, sr, 'low', 2600, 1.1)
    for (let i = 0; i < throat.length; i++) throat[i] = Math.tanh(1.6 * throat[i]!)
    return room(mix(out, throat, sr, 0, 0.65), sr, 1.4, 0.3)
  },
  'boss',
)

const retroSteps = sound(
  'retro-steps-loop',
  'games',
  'Retro footsteps',
  4,
  ['footsteps', 'walking', 'retro', 'arcade', 'game', 'loop'],
  (sr, rng, seconds) => {
    const out = buffer(seconds + 0.3, sr)
    for (let k = 0; k < 16; k++) {
      const at = 0.1 + k * 0.25
      const left = k % 2 === 0
      const level = k % 4 === 0 ? 1 : 0.85
      const scuff = heldNoise(Math.round(0.09 * sr), sr, () => (left ? 3100 : 4400), rng)
      mix(
        out,
        shape(
          scuff,
          sr,
          frames((t) => Math.max(0, 1 - t / 0.05)),
        ),
        sr,
        at,
        0.4 * level,
      )
      play(
        out,
        sr,
        at,
        0.1,
        frames(glide(left ? 196 : 247, left ? 87 : 110, 0.06)),
        hit(0.001, 0.028),
        TRIANGLE,
        level,
      )
    }
    // the dungeon's air on the noise channel, so that the loop is never dead silent
    const air = heldNoise(Math.round(seconds * sr), sr, () => 1100, rng)
    return mix(wrap(out, sr, seconds), lowpass(lowpass(air, sr, 420), sr, 420), sr, 0, 0.11)
  },
  'steploop',
)

export const games: Sfx1Module[] = [
  retroJump,
  retroHurt,
  powerUp,
  powerDown,
  gameOver,
  extraLife,
  teleport,
  shield,
  chestOpens,
  heal,
  menuMove,
  bossWarning,
  retroSteps,
]
