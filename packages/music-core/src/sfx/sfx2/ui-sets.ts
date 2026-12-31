// SPDX-License-Identifier: Apache-2.0
/**
 * Six matching sets of interface sounds (docs/spec/sound-effects.md): tap, confirm, cancel,
 * error, notify, open and close in wood, glass, felt, an old computer, water and marimba. A
 * set is one instrument, so that an app that takes a whole set sounds like one thing. The
 * gestures mean the same in every set (up is yes, down is no, a low stumble is an error), but
 * each material makes them its own way.
 */
import { mulberry32, type Random } from '../../synth/prng'
import { reverbPlan, reverberate } from '../../synth/reverb'
import {
  buffer,
  hit,
  lowpass,
  mix,
  noise,
  partials,
  shape,
  square,
  svf,
  swell,
  tone,
  type Signal,
} from '../dsp'
import type { Sfx1Module, Sfx1Recipe } from '../sfx1/types'

type Mode = [ratio: number, level: number, tau: number]
type Action = 'tap' | 'confirm' | 'cancel' | 'error' | 'notify' | 'open' | 'close'

/**
 * What a set's recipes draw on: the sound so far, its rate and its randomness. Noise takes as
 * many values as it has samples, so it has a generator of its own (`hiss`): pitches and times
 * from `rng` are then the same at every rate.
 */
interface Pen {
  out: Signal
  sr: number
  rng: Random
  hiss: Random
}
type Draw = (pen: Pen) => void

/** each action's file ending (with the set's four letters: at most eight) and search words */
const ACTIONS: Record<Action, [file: string, tags: string[]]> = {
  tap: ['tap', ['click', 'button', 'press']],
  confirm: ['conf', ['ok', 'yes', 'success']],
  cancel: ['canc', ['no', 'back', 'dismiss']],
  error: ['err', ['wrong', 'denied', 'fail']],
  notify: ['note', ['notification', 'message', 'alert']],
  open: ['open', ['expand', 'menu', 'start']],
  close: ['clos', ['collapse', 'menu', 'end']],
}

const note = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** struck modes of `hz`; `attack` is how long the striker stays in contact */
function strike(
  { out, sr }: Pen,
  at: number,
  hz: number,
  modes: Mode[],
  gain: number,
  attack: number,
) {
  const x = partials(Math.max(...modes.map((m) => m[2])) * 9, sr, hz, modes)
  const n = Math.round(attack * sr)
  for (let i = 0; i < n; i++) x[i] = x[i]! * (0.5 - 0.5 * Math.cos((Math.PI * i) / n))
  mix(out, x, sr, at, gain)
}

/** the contact's noise around `hz` */
function touch({ out, sr, hiss }: Pen, at: number, hz: number, tau: number, gain: number) {
  const x = svf(noise(Math.round(9 * tau * sr), hiss), sr, 'band', hz, 0.9)
  mix(out, shape(x, sr, hit(0.0006, tau)), sr, at, gain)
}

/** a room of `decay` seconds behind what has been drawn */
function room({ out, sr }: Pen, decay: number, wet: number) {
  const plan = reverbPlan({ decay, preDelayMs: 12, damping: 0.35, wet }, sr)
  const left = new Float64Array(out.length)
  const right = new Float64Array(out.length)
  reverberate(plan, out, out, left, right, 0, wet)
  for (let i = 0; i < out.length; i++) out[i] = out[i]! + (left[i]! + right[i]!) / 2
}

function set(
  name: string,
  label: string,
  code: string,
  tags: string[],
  draws: Record<Action, [seconds: number, draw: Draw]>,
): Sfx1Module[] {
  return (Object.keys(ACTIONS) as Action[]).map((action) => {
    const [seconds, draw] = draws[action]
    const [file, words] = ACTIONS[action]
    const recipe: Sfx1Recipe = (sr, rng, length) => {
      const out = buffer(length, sr)
      draw({ out, sr, rng, hiss: mulberry32(Math.floor(rng.next() * 2 ** 32)) })
      return out
    }
    return {
      info: {
        id: `ui-${name}-${action}`,
        category: 'interface',
        label: `${action[0]!.toUpperCase()}${action.slice(1)} (${label})`,
        file: `${code}${file}.wav`,
        seconds,
        loop: false,
        tags: [...words, ...tags],
        author: 'Claude Opus 5.6 medium',
      },
      recipe,
    }
  })
}

// ── wood: knuckles and lids on small hardwood boxes, no tuned notes ──────

/** a thick block: its bending modes lie closer than a thin bar's, over a dull box */
function knock(pen: Pen, at: number, hz: number, gain = 1, ring = 0.017) {
  strike(
    pen,
    at,
    hz,
    [
      [0.47, 0.45, ring * 1.2],
      [1, 1, ring],
      [2.41, 0.42, ring * 0.5],
      [4.13, 0.2, ring * 0.28],
    ],
    gain,
    0.0008,
  )
  touch(pen, at, 2600, 0.0022, 0.5 * gain)
}

/** a lid or drawer running in its groove: grains of stick and slip in the board's resonances */
function runner({ out, sr, rng }: Pen, at: number, length: number, from: number, to: number) {
  const n = Math.round(length * sr)
  const grains = new Float64Array(n)
  const speed = swell(length, from < to ? 1.3 : 0.75)
  for (let i = 0; i < n;) {
    const v = speed(i / sr)
    grains[i] = (0.4 + rng.next()) * v
    i += Math.max(1, Math.round(sr / ((90 + 420 * v) * (0.6 + 0.8 * rng.next()))))
  }
  const glide = (k: number) => (t: number) => k * from * (to / from) ** (t / length)
  const x = svf(grains, sr, 'band', glide(1), 3)
  mix(x, svf(grains, sr, 'band', glide(2.7), 3), sr, 0, 0.8)
  mix(out, x, sr, at, 6)
}

const wood = set('wood', 'wood', 'wood', ['wood', 'knock'], {
  tap: [
    0.16,
    (p) => {
      // one short blow is all peak: rounded, it plays as loud as the rest of the set
      knock(p, 0.002, 690)
      const peak = p.out.reduce((most, v) => Math.max(most, Math.abs(v)), 0)
      for (let i = 0; i < p.out.length; i++) p.out[i] = Math.tanh((2.5 * p.out[i]!) / peak)
    },
  ],
  confirm: [
    0.32,
    (p) => {
      knock(p, 0.002, 560, 0.75)
      knock(p, 0.105, 880, 1, 0.022)
    },
  ],
  cancel: [
    0.3,
    (p) => {
      knock(p, 0.002, 740, 0.8, 0.013)
      knock(p, 0.09, 430, 1, 0.018)
    },
  ],
  error: [
    0.42,
    (p) => {
      // a loose board: every blow is answered by its rattle
      for (const at of [0.002, 0.15]) {
        knock(p, at, 265, 1, 0.026)
        for (let k = 1; k < 5; k++)
          knock(p, at + 0.021 * k * (1 - 0.06 * k), 1150, 0.3 * 0.68 ** k, 0.006)
      }
    },
  ],
  notify: [
    0.62,
    (p) => {
      knock(p, 0.002, 800, 0.85, 0.024)
      knock(p, 0.1, 800, 0.6, 0.02)
      knock(p, 0.255, 1080, 1, 0.034)
      room(p, 0.3, 0.16)
    },
  ],
  open: [
    0.42,
    (p) => {
      knock(p, 0.002, 980, 0.45, 0.008)
      runner(p, 0.02, 0.24, 420, 900)
      knock(p, 0.25, 610, 0.8, 0.026)
    },
  ],
  close: [
    0.38,
    (p) => {
      runner(p, 0.002, 0.2, 860, 380)
      knock(p, 0.178, 330, 1, 0.024)
      knock(p, 0.203, 940, 0.35, 0.007)
    },
  ],
})

// ── glass: thin goblets touched with a nail ──────────────────────────────

/** a goblet: its rim modes go almost with the square; two of each, as no glass is round */
function goblet(pen: Pen, at: number, hz: number, gain = 1, ring = 0.2) {
  const split = 1.0025 + 0.002 * pen.rng.next()
  strike(
    pen,
    at,
    hz,
    [
      [1, 0.7, ring],
      [split, 0.45, ring * 0.9],
      [2.32, 0.4, ring * 0.45],
      [4.25, 0.17, ring * 0.2],
      [6.63, 0.07, ring * 0.1],
    ],
    gain,
    0.0004,
  )
  touch(pen, at, 7200, 0.0012, 0.25 * gain)
}

const glass = set('glass', 'glass', 'glas', ['glass', 'clink'], {
  tap: [0.28, (p) => goblet(p, 0.002, 2140, 1, 0.042)],
  confirm: [
    0.85,
    (p) => {
      goblet(p, 0.002, note(88), 0.7, 0.13)
      goblet(p, 0.1, note(95), 1, 0.17)
    },
  ],
  cancel: [
    0.45,
    (p) => {
      // the second glass is held, so it stops short
      goblet(p, 0.002, note(93), 0.8, 0.07)
      goblet(p, 0.105, note(86), 1, 0.055)
    },
  ],
  error: [
    0.55,
    (p) => {
      // two tumblers knocked together, a rough semitone apart
      for (const [at, gain] of [
        [0.002, 0.85],
        [0.14, 1],
      ] as const) {
        goblet(p, at, 905, gain, 0.05)
        goblet(p, at + 0.004, 966, gain, 0.05)
        goblet(p, at + 0.021, 966, gain * 0.35, 0.03)
      }
    },
  ],
  notify: [
    1.5,
    (p) => {
      goblet(p, 0.002, note(91), 0.8, 0.24)
      goblet(p, 0.13, note(86), 0.65, 0.24)
      goblet(p, 0.26, note(98), 0.8, 0.26)
      room(p, 0.8, 0.14)
    },
  ],
  open: [
    0.95,
    (p) =>
      [84, 88, 91, 95, 98].forEach((m, k) =>
        goblet(p, 0.002 + 0.048 * k - 0.0025 * k * k, note(m), 0.5 + 0.12 * k, 0.07 + 0.026 * k),
      ),
  ],
  close: [
    0.5,
    (p) => {
      const falling = [96, 93, 89]
      falling.forEach((m, k) => goblet(p, 0.002 + 0.05 * k, note(m), 0.75 - 0.1 * k, 0.05))
      // the stopper drops into the neck: a stopped, low glass
      goblet(p, 0.165, 1010, 1, 0.032)
      goblet(p, 0.192, 1090, 0.35, 0.02)
    },
  ],
})

// ── felt: a piano's hammers behind a strip of felt ───────────────────────

/** two strings a hair apart; the felt takes the overtones and slows the blow */
function felt(pen: Pen, at: number, midi: number, gain = 1, ring = 0.16) {
  strike(
    pen,
    at,
    note(midi),
    [
      [1, 0.6, ring],
      [1.0018, 0.4, ring * 1.3],
      [2.002, 0.26, ring * 0.55],
      [3.007, 0.09, ring * 0.35],
      [4.016, 0.03, ring * 0.22],
    ],
    gain,
    0.011,
  )
  thump(pen, at, 0.5 * gain)
}

/** the padded hammer or damper itself */
function thump({ out, sr, hiss }: Pen, at: number, gain: number) {
  const n = Math.round(0.14 * sr)
  const x = lowpass(svf(noise(n, hiss), sr, 'low', 330, 0.9), sr, 700)
  mix(out, shape(x, sr, hit(0.005, 0.014)), sr, at, 2.4 * gain)
}

/** a hand over the cloth */
function brush({ out, sr, hiss }: Pen, length: number, from: number, to: number, gain: number) {
  const x = noise(Math.round(length * sr), hiss)
  const band = svf(x, sr, 'band', (t) => from * (to / from) ** (t / length), 0.8)
  mix(out, shape(lowpass(band, sr, 2600), sr, swell(length, 0.8)), sr, 0, gain)
}

const soft = set('felt', 'felt', 'felt', ['soft', 'gentle', 'piano'], {
  tap: [
    0.26,
    (p) => {
      thump(p, 0.002, 1)
      felt(p, 0.002, 67, 0.55, 0.034)
    },
  ],
  confirm: [
    0.9,
    (p) => {
      felt(p, 0.002, 65, 0.8, 0.12)
      felt(p, 0.13, 72, 1, 0.16)
    },
  ],
  cancel: [
    0.7,
    (p) => {
      felt(p, 0.002, 69, 0.85, 0.085)
      felt(p, 0.13, 64, 1, 0.11)
      thump(p, 0.36, 0.35)
    },
  ],
  error: [
    0.75,
    (p) => {
      for (const [at, ring] of [
        [0.002, 0.045],
        [0.17, 0.11],
      ] as const) {
        felt(p, at, 65, 0.8, ring)
        felt(p, at + 0.003, 66, 0.75, ring)
        felt(p, at, 71, 0.5, ring)
      }
    },
  ],
  notify: [
    1.7,
    (p) => {
      felt(p, 0.002, 62, 0.7, 0.26)
      felt(p, 0.075, 69, 0.75, 0.26)
      felt(p, 0.15, 76, 0.9, 0.27)
      room(p, 0.9, 0.16)
    },
  ],
  open: [
    1.1,
    (p) => {
      brush(p, 0.36, 500, 1700, 0.5)
      const rising = [60, 64, 67, 71]
      rising.forEach((m, k) => felt(p, 0.05 + 0.062 * k, m, 0.55 + 0.12 * k, 0.17))
    },
  ],
  close: [
    0.75,
    (p) => {
      brush(p, 0.34, 1500, 420, 0.5)
      const falling = [71, 67, 60]
      falling.forEach((m, k) => felt(p, 0.02 + 0.068 * k, m, 0.6 + 0.1 * k, 0.07))
      // the dampers fall back
      thump(p, 0.3, 1.1)
    },
  ],
})

// ── retro computer: a one-bit beeper, a relay and a disk drive in a tin case ──

/** the beeper only knows on and off; its small paper cone keeps 350 Hz to 4 kHz */
function beep({ out, sr }: Pen, at: number, length: number, freq: (t: number) => number, gain = 1) {
  const amp = (t: number) => Math.max(0, Math.min(1, t / 0.0015, (length - t) / 0.0015))
  const x = square(Math.round(length * sr), sr, freq, amp)
  mix(out, svf(svf(x, sr, 'high', 350), sr, 'low', 4000, 1.1), sr, at, 0.6 * gain)
}

/** a relay, or with a lower `hz` the drive's head: contacts close, then bounce once */
function relay(pen: Pen, at: number, hz: number, gain = 1) {
  const reed: Mode[] = [
    [1, 0.7, 0.006],
    [1.83, 0.5, 0.004],
    [3.4, 0.3, 0.0025],
  ]
  for (const [late, level] of [
    [0, gain],
    [0.0065, 0.4 * gain],
  ] as const) {
    strike(pen, at + late, hz, reed, level, 0.0003)
    touch(pen, at + late, 3800, 0.0016, 0.7 * level)
  }
}

const retro = set('retro', 'retro computer', 'retr', ['retro', 'computer', 'beep'], {
  tap: [
    0.09,
    (p) => {
      relay(p, 0.002, 1350, 0.9)
      beep(p, 0.006, 0.04, () => 1760, 0.8)
    },
  ],
  confirm: [
    0.25,
    (p) => {
      beep(p, 0.002, 0.065, () => 880, 0.9)
      beep(p, 0.085, 0.13, () => 1320)
    },
  ],
  cancel: [0.24, (p) => beep(p, 0.002, 0.2, (t) => (t < 0.07 ? 990 : t < 0.12 ? 742.5 : 495))],
  error: [
    0.5,
    (p) => {
      // too low for the cone: only the edges of the wave come through, as a rasp
      beep(p, 0.002, 0.15, () => 123)
      beep(p, 0.2, 0.27, () => 98)
    },
  ],
  notify: [
    0.6,
    (p) => {
      // one voice plays two notes by turns, faster than the ear parts them
      const warble = (a: number, b: number) => (t: number) => (Math.floor(t * 34) % 2 ? b : a)
      beep(p, 0.002, 0.206, warble(1046.5, 1568))
      beep(p, 0.3, 0.265, warble(1174.7, 1760))
    },
  ],
  open: [
    0.62,
    (p) => {
      for (let k = 0; k < 4; k++) relay(p, 0.002 + 0.034 * k, 640, 0.8)
      const rising = [440, 554.4, 659.3, 880, 1108.7]
      rising.forEach((hz, k) => beep(p, 0.15 + 0.055 * k, k < 4 ? 0.05 : 0.2, () => hz, 0.75))
    },
  ],
  close: [
    0.42,
    (p) => {
      beep(p, 0.002, 0.23, (t) => 1500 * 0.16 ** (Math.floor(t * 70) / 16), 0.75)
      // the mains switch at the back, and the case under it
      relay(p, 0.27, 430, 1.4)
      strike(
        p,
        0.27,
        210,
        [
          [1, 1, 0.022],
          [2.3, 0.5, 0.012],
        ],
        0.8,
        0.001,
      )
    },
  ],
})

// ── water: drops, each the ring of the air bubble it traps ───────────────

/**
 * A drop: the small slap on the surface, then a bubble of `hz` that rises in pitch as it
 * nears the surface; smaller bubbles ring higher and shorter.
 */
function drop(pen: Pen, at: number, hz: number, gain = 1, rise = 0.55, late = 0.009) {
  const { out, sr } = pen
  const tau = 0.034 * (600 / hz) ** 0.6
  const bubble = tone(
    Math.round(8 * tau * sr),
    sr,
    (t) => hz * (1 + rise * Math.min(1.6, t / (3 * tau))),
    hit(0.0025, tau),
    [1, 0.05],
  )
  touch(pen, at, 4200, 0.0025, 0.13 * gain)
  mix(out, bubble, sr, at + late, gain)
}

/** water pushed aside */
function slosh({ out, sr, hiss }: Pen, length: number, from: number, to: number, gain: number) {
  const x = noise(Math.round(length * sr), hiss)
  const band = svf(x, sr, 'band', (t) => from * (to / from) ** (t / length), 1.4)
  mix(out, shape(band, sr, swell(length, 0.7)), sr, 0, gain)
}

const water = set('water', 'water', 'watr', ['water', 'drop', 'bubble'], {
  tap: [0.2, (p) => drop(p, 0.002, 820)],
  confirm: [
    0.36,
    (p) => {
      drop(p, 0.002, 560, 0.8)
      drop(p, 0.12, 1020, 1, 0.8)
    },
  ],
  cancel: [
    0.42,
    (p) => {
      // sinking: these bubbles go down, so their pitch falls
      drop(p, 0.002, 900, 0.8, -0.25)
      drop(p, 0.115, 500, 1, -0.3)
    },
  ],
  error: [
    0.62,
    (p) => {
      drop(p, 0.002, 235, 1, 0.35)
      drop(p, 0.03, 410, 0.35, 0.3)
      drop(p, 0.19, 190, 1, 0.3)
      drop(p, 0.225, 350, 0.35, 0.3)
    },
  ],
  notify: [
    1.4,
    (p) => {
      // three drops into a cistern
      drop(p, 0.002, 1180, 0.8, 0.4)
      drop(p, 0.16, 790, 0.75, 0.4)
      drop(p, 0.36, 1480, 1, 0.5)
      room(p, 1.3, 0.34)
    },
  ],
  open: [
    0.6,
    (p) => {
      slosh(p, 0.4, 450, 1500, 0.3)
      for (let k = 0; k < 9; k++) {
        const at = 0.02 + 0.043 * k + 0.012 * p.rng.next()
        drop(p, at, 380 * 1.19 ** (k + 0.6 * p.rng.next()), 0.45 + 0.05 * k, 0.5, 0.002)
      }
    },
  ],
  close: [
    0.6,
    (p) => {
      slosh(p, 0.3, 1500, 400, 0.35)
      for (let k = 0; k < 6; k++) {
        const at = 0.01 + 0.036 * k + 0.01 * p.rng.next()
        drop(p, at, 1350 * 0.8 ** (k + 0.5 * p.rng.next()), 0.5, -0.15, 0.002)
      }
      // the surface shuts over the hole
      drop(p, 0.25, 285, 1.1, 0.7)
    },
  ],
})

// ── marimba: rosewood bars over their tubes ──────────────────────────────

/** a bar cut to 1 : 3.93 : 9.6, its first mode held up by the tube; low bars ring longer */
function bar(pen: Pen, at: number, midi: number, gain = 1, damp = 1) {
  const ring = 0.21 * 2 ** ((60 - midi) / 20) * damp
  strike(
    pen,
    at,
    note(midi),
    [
      [1, 1, ring],
      [3.93, 0.24, ring * 0.24],
      [9.6, 0.07, ring * 0.07],
    ],
    gain,
    0.0028,
  )
  // yarn on wood
  touch(pen, at, 950, 0.004, 0.3 * gain)
}

const marimba = set('marimba', 'marimba', 'mari', ['marimba', 'mallet', 'music'], {
  tap: [0.5, (p) => bar(p, 0.002, 76, 1, 0.5)],
  confirm: [
    0.9,
    (p) => {
      bar(p, 0.002, 67, 0.75, 0.8)
      bar(p, 0.085, 71, 0.75, 0.8)
      bar(p, 0.17, 79, 1, 1.1)
    },
  ],
  cancel: [
    0.8,
    (p) => {
      bar(p, 0.002, 72, 0.85, 0.7)
      bar(p, 0.115, 65, 1, 0.75)
    },
  ],
  error: [
    0.85,
    (p) => {
      for (const [at, damp] of [
        [0.002, 0.3],
        [0.13, 0.5],
      ] as const) {
        bar(p, at, 55, 0.9, damp)
        bar(p, at + 0.006, 61, 0.8, damp)
      }
    },
  ],
  notify: [
    1.35,
    (p) => {
      bar(p, 0.002, 76, 0.85)
      bar(p, 0.14, 81, 0.8)
      bar(p, 0.21, 78, 0.65)
      bar(p, 0.35, 85, 1, 1.4)
      bar(p, 0.35, 69, 0.5)
      room(p, 0.6, 0.12)
    },
  ],
  open: [
    1,
    (p) => {
      const rising = [60, 62, 65, 67, 70, 74, 77]
      rising.forEach((m, k) => bar(p, 0.002 + 0.04 * k, m, 0.5 + 0.08 * k, k < 6 ? 0.7 : 1.3))
    },
  ],
  close: [
    0.8,
    (p) => {
      const falling = [77, 74, 70, 67, 62]
      falling.forEach((m, k) => bar(p, 0.002 + 0.042 * k, m, 0.75 - 0.03 * k, 0.4))
      // the last bar is struck with the mallet left on it
      bar(p, 0.225, 58, 1.1, 0.42)
    },
  ],
})

export const uiSets: Sfx1Module[] = [...wood, ...glass, ...soft, ...retro, ...water, ...marimba]
