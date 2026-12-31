// SPDX-License-Identifier: Apache-2.0
/**
 * A kit of game sounds (docs/spec/sound-effects.md): retro ones that keep to a console's sound
 * chip (pulses, a stepped triangle, held noise, pitch and volume that change once a video frame),
 * two-operator FM with an echo for the 16-bit ones, soft mallets for puzzles, and struck, scraped
 * and bubbling parts for fantasy and for the table.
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
  svf,
  swell,
  tone,
  type Signal,
} from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'

type Curve = (t: number) => number
/** a mode of something struck: `[ratio or Hz, level, τ]` */
type Mode = [number, number, number]
/** a note of a tune: `[start, length, MIDI note]` in steps */
type Note = [number, number, number]

const TAU = 2 * Math.PI
const midi = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** `from` to `to` in equal ratios over `length` seconds, then held */
const glide =
  (from: number, to: number, length: number): Curve =>
  (t) =>
    from * (to / from) ** Math.min(1, Math.max(0, t / length))

/** 1 falling to 0 at `length` */
const fall =
  (length: number, power = 1): Curve =>
  (t) =>
    Math.max(0, 1 - t / length) ** power

/** full level between raised-cosine edges */
const gate =
  (length: number, edge = 0.003): Curve =>
  (t) => {
    const u = Math.min(1, t / edge, (length - t) / edge)
    return u <= 0 ? 0 : 0.5 - 0.5 * Math.cos(Math.PI * u)
  }

/** a curve that a console updates once a video frame */
const frames =
  (f: Curve): Curve =>
  (t) =>
    f(Math.floor(t * 60 + 1e-6) / 60)

/** harmonics of a pulse wave that is high for `duty` of its period */
const pulse = (duty: number) =>
  Array.from({ length: 28 }, (_, k) => Math.sin(Math.PI * duty * (k + 1)) / (k + 1))
const HALF = pulse(0.5)
const QUARTER = pulse(0.25)
const EIGHTH = pulse(0.125)
const TRIANGLE = Array.from({ length: 15 }, (_, k) => (k % 2 ? 0 : (k % 4 ? -1 : 1) / (k + 1) ** 2))
const SINE = [1]
const SOFT = [1, 0.28, 0.1, 0.03]
const SAW = Array.from({ length: 24 }, (_, k) => 1 / (k + 1))

// prettier-ignore
const MODES = {
  /** a soft mallet on a tuned bar */
  mallet: [[1, 1, 1], [3.98, 0.22, 0.28], [9.6, 0.07, 0.09]],
  /** a free bar of glass or metal */
  glass: [[1, 1, 1], [2.76, 0.55, 0.6], [5.4, 0.3, 0.35], [8.93, 0.14, 0.2]],
  /** the same bar in wood */
  tile: [[1, 1, 0.02], [2.76, 0.5, 0.009], [5.4, 0.22, 0.004]],
  wood: [[142, 1, 0.034], [268, 0.8, 0.026], [415, 0.5, 0.019], [702, 0.3, 0.011]],
  iron: [[1240, 0.6, 0.034], [2870, 0.5, 0.026], [4390, 0.35, 0.018], [6150, 0.2, 0.012]],
  anvil: [
    [1065, 0.35, 0.3], [1718, 0.6, 0.42], [2893, 1, 0.5], [2907, 0.5, 0.46],
    [4128, 0.7, 0.36], [5476, 0.5, 0.26], [7230, 0.35, 0.16], [9140, 0.2, 0.09],
  ],
  clay: [[960, 0.35, 0.012], [2380, 0.8, 0.012], [3910, 0.7, 0.009], [5650, 0.45, 0.006], [7420, 0.25, 0.004]],
  beech: [[880, 0.8, 0.009], [1740, 0.6, 0.006], [3050, 0.3, 0.004]],
  foot: [[410, 1, 0.018], [1010, 0.6, 0.01], [2150, 0.3, 0.006]],
  string: [
    [1, 0.8, 1], [2, 0.36, 0.7], [3, 0.2, 0.53], [4, 0.13, 0.43], [5, 0.1, 0.36], [6, 0.08, 0.3],
  ],
} satisfies Record<string, Mode[]>

interface Finish {
  /** a room: seconds of decay, level */
  room?: [number, number]
  /** a console's echo: seconds apart, feedback, level */
  echo?: [number, number, number]
}

/** what a sound is drawn on; times and lengths in seconds, noise gains as RMS */
class Stage {
  readonly out: Signal
  /** steady parts of a loop, added after its tail is folded in */
  readonly under: Signal
  constructor(
    readonly sr: number,
    readonly rng: Random,
    readonly seconds: number,
    length: number,
  ) {
    this.out = buffer(length, sr)
    this.under = buffer(seconds, sr)
  }

  pick(from: number, to: number): number {
    return from + (to - from) * this.rng.next()
  }

  play(at: number, length: number, hz: number | Curve, amp: Curve, amps = SINE, gain = 1) {
    const f = typeof hz === 'number' ? () => hz : hz
    mix(this.out, tone(Math.round(length * this.sr), this.sr, f, amp, amps), this.sr, at, gain)
  }

  /** a pulse or triangle channel: pitch and a volume of 16 steps change once a frame */
  chip(at: number, length: number, hz: number | Curve, amp: Curve, amps = HALF, gain = 1) {
    const f = typeof hz === 'number' ? hz : frames(hz)
    const level = frames((t) => Math.round(15 * amp(t)) / 15)
    const edges = gate(length, 0.002)
    this.play(at, length, f, (t) => level(t) * edges(t), amps, gain)
  }

  /** a tune on a chip channel, `step` seconds a step */
  tune(at: number, step: number, notes: Note[], amps: number[], gain: number, fade = 0.6) {
    for (const [start, length, note] of notes) {
      const long = length * step
      const hz: Curve = (t) =>
        midi(note) * (1 + (t > 0.18 ? 0.01 * Math.sin(TAU * 6 * (t - 0.18)) : 0))
      this.chip(at + start * step, long, hz, (t) => 1 - (fade * t) / long, amps, gain)
    }
  }

  /** two-operator FM: a modulator at `ratio` times the carrier, `index(t)` deep */
  fm(
    at: number,
    length: number,
    hz: number | Curve,
    ratio: number,
    index: Curve,
    amp: Curve,
    gain = 1,
  ) {
    const x = buffer(length, this.sr)
    let phase = 0
    for (let i = 0; i < x.length; i++) {
      const t = i / this.sr
      x[i] = amp(t) * Math.sin(phase + index(t) * Math.sin(ratio * phase))
      phase += (TAU * (typeof hz === 'number' ? hz : hz(t))) / this.sr
    }
    mix(this.out, x, this.sr, at, gain)
  }

  /** a chip's noise channel, stepped at `rate(t)` Hz; `metal` is its short, pitched pattern */
  grit(at: number, length: number, rate: Curve, amp: Curve, gain: number, metal = false) {
    const own = this.fork()
    const x = buffer(length, this.sr)
    const pattern = Array.from({ length: metal ? 93 : 32767 }, () => (own.next() < 0.5 ? -1 : 1))
    const f = frames(rate)
    let step = 0
    for (let i = 0; i < x.length; i++) {
      x[i] = pattern[Math.floor(step) % pattern.length]!
      step += f(i / this.sr) / this.sr
    }
    const level = frames(amp)
    const edges = gate(length, 0.002)
    shape(x, this.sr, (t) => level(t) * edges(t))
    mix(this.out, lowpass(x, this.sr, 9000), this.sr, at, gain)
  }

  /** a generator of its own for noise, so that events fall alike at every sample rate */
  private fork(): Random {
    return mulberry32(Math.floor(this.rng.next() * 2 ** 32))
  }

  /** a band of noise whose RMS is about 1 where its centre is halfway through `length` */
  band(length: number, hz: number | Curve, q: number): Signal {
    const x = svf(noise(Math.round(length * this.sr), this.fork()), this.sr, 'band', hz, q)
    const centre = typeof hz === 'number' ? hz : hz(length / 2)
    const gain = Math.sqrt((3 * this.sr * q) / (Math.PI * centre))
    for (let i = 0; i < x.length; i++) x[i] = x[i]! * gain
    return x
  }

  /** a band of noise under an envelope; `top` takes the hiss above it away */
  air(
    at: number,
    length: number,
    hz: number | Curve,
    q: number,
    amp: Curve,
    gain: number,
    top?: number,
  ) {
    let x = this.band(length, hz, q)
    if (top) x = lowpass(lowpass(x, this.sr, top), this.sr, top)
    mix(this.out, shape(x, this.sr, amp), this.sr, at, gain)
  }

  /** the contact noise of a click, a tap or a slap */
  puff(at: number, hz: number, q: number, attack: number, tau: number, gain: number) {
    this.air(at, attack + 8 * tau, hz, q, hit(attack, tau), gain)
  }

  /** steady noise under a loop */
  bed(hz: number, q: number, gain: number) {
    const x = this.band(this.seconds + LOOP_FADE, hz, q)
    mix(this.under, seamless(x, this.sr, this.seconds), this.sr, 0, gain)
  }

  /** something struck: its modes at `hz` times their ratios, ringing `ring` times their τ */
  strike(at: number, modes: Mode[], gain: number, hz = 1, ring = 1) {
    const list = modes.map(([ratio, level, tau]): Mode => [ratio, level, tau * ring])
    const x = partials(7 * Math.max(...list.map((m) => m[2])), this.sr, hz, list)
    const soft = Math.round(0.0012 * this.sr)
    for (let i = 0; i < soft && i < x.length; i++) x[i] = (x[i]! * i) / soft
    mix(this.out, x, this.sr, at, gain)
  }

  /** a run of struck notes, `step` seconds apart */
  run(at: number, step: number, notes: number[], modes: Mode[], tau: number, gain: number) {
    for (const [k, note] of notes.entries())
      this.strike(at + k * step, modes, gain, midi(note), tau)
  }

  /** `count` tiny glass notes strewn over `length`, thinning out */
  glitter(at: number, length: number, count: number, from: number, to: number, gain: number) {
    for (let k = 0; k < count; k++) {
      const u = this.rng.next() ** 1.4
      const hz = glide(from, to, 1)(this.rng.next())
      this.strike(at + u * length, MODES.glass, gain * (1 - 0.7 * u), hz, this.pick(0.03, 0.08))
    }
  }

  /** an air bubble closing: a sine that rises as it dies */
  bubble(at: number, hz: number, tau: number, rise: number, gain: number) {
    this.play(at, 7 * tau, (t) => hz * (1 + (rise * t) / tau), hit(0.0015, tau), SINE, gain)
  }

  /** a random curve from 0 to 1, `rate` turns a second */
  wander(rate: number): Curve {
    const own = this.fork()
    const count = Math.ceil(this.out.length / this.sr) * rate + 2
    const points = Array.from({ length: count }, () => own.next())
    return (t) => {
      const k = Math.min(points.length - 2, Math.floor(t * rate))
      const u = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, t * rate - k))
      return points[k]! * (1 - u) + points[k + 1]! * u
    }
  }

  finish({ room, echo }: Finish): Signal {
    const { out, sr } = this
    if (echo) {
      const [apart, feedback, level] = echo
      const d = Math.round(apart * sr)
      const back = new Float64Array(out.length)
      const a = 1 - Math.exp((-TAU * 3800) / sr)
      let y = 0
      for (let i = d; i < out.length; i++) {
        y += a * (out[i - d]! + feedback * back[i - d]! - y)
        back[i] = y
      }
      mix(out, back, sr, 0, level)
    }
    if (room) {
      const [decay, wet] = room
      const plan = reverbPlan({ decay, preDelayMs: 8, damping: 0.4, wet }, sr)
      const left = new Float64Array(out.length)
      const right = new Float64Array(out.length)
      reverberate(plan, out, out, left, right, 0, wet)
      mix(mix(out, left, sr, 0, 0.5), right, sr, 0, 0.5)
    }
    const n = this.under.length
    if (out.length === n) return out
    // a loop: what rings past the end goes on at the start
    for (let i = 0; i < out.length; i++) this.under[i % n] = this.under[i % n]! + out[i]!
    return this.under
  }
}

function sound(
  id: string,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  draw: (s: Stage) => void,
  finish: Finish = {},
  category: Sfx1Category = 'interface',
): Sfx1Module {
  const loop = id.endsWith('-loop')
  const author = 'Claude Opus 5.6 medium'
  return {
    info: {
      id,
      category,
      label,
      file: `${file}.wav`,
      seconds,
      loop,
      tags: tags.split(', '),
      author,
    },
    recipe: (sr, rng, length) => {
      const s = new Stage(sr, rng, length, loop ? length + 1.5 : length)
      draw(s)
      return s.finish(finish)
    },
  }
}

/** a combo's step: one more note, a higher key and more shine each time */
const combo = (step: number, name: string, key: number) =>
  sound(
    `combo-${name}`,
    `Combo ${name}`,
    `combo${name}`,
    (11 + 4 * step) / 20,
    'combo, match, chain, puzzle, game, bonus',
    (s) => {
      const notes = [0, 4, 7, 12, 16].slice(0, 2 + step).map((n) => key + n)
      s.puff(0.002, 900 + 250 * step, 0.8, 0.001, 0.006, 0.3)
      s.run(0.003, 0.058, notes, MODES.mallet, 0.11 + 0.03 * step, 0.7)
      const top = 0.003 + 0.058 * (notes.length - 1)
      const shine = 0.12 + 0.07 * step
      s.strike(top, MODES.glass, shine, midi(notes.at(-1)! + 12), 0.1 + 0.05 * step)
      if (step) s.glitter(top + 0.03, 0.15 * step, 4 * step, 2600, 6500, 0.13)
      if (step > 2) s.play(0.003, 0.5, glide(150, 62, 0.1), hit(0.003, 0.09), SOFT, 0.7)
    },
    { room: [0.5 + 0.2 * step, 0.2] },
  )

/** a star of a level's result flies in and lands: the later one is higher and wider */
const star = (index: number, name: string, seconds: number, chord: number[]) =>
  sound(
    `star-${name}`,
    `Star ${name}`,
    `star${name}`,
    seconds,
    'star, rating, result, score, level, game',
    (s) => {
      const land = 0.17
      s.air(0, 0.19, glide(900, 4200, land), 1.6, (t) => (t / 0.19) ** 2 * gate(0.19)(t), 0.4)
      s.play(land, 0.3, glide(210 + 20 * index, 95, 0.05), hit(0.002, 0.035), SOFT, 0.7)
      s.puff(land, 2600, 0.7, 0.001, 0.008, 0.35)
      for (const note of chord) s.strike(land, MODES.glass, 0.5, midi(note), 0.22 + 0.06 * index)
      s.glitter(land + 0.04, 0.2 + 0.2 * index, 4 + 7 * index, 2800, 7000, 0.12)
    },
    { room: [0.8 + 0.3 * index, 0.22] },
  )

// a row of the table is a sound's name, length and tags; its body is the recipe
// prettier-ignore
export const gameKit: Sfx1Module[] = [
  sound('jump-small', 'Small jump', 'jumpsml', 0.17, 'jump, hop, retro, arcade, game', (s) => {
    s.chip(0.001, 0.15, (t) => 392 + 2700 * t, fall(0.19))
  }),

  sound('double-jump', 'Double jump', 'jumpdbl', 0.42, 'jump, leap, retro, platform, game', (s) => {
    s.chip(0.001, 0.13, (t) => 262 * (1 + 7 * t), fall(0.2), QUARTER, 0.8)
    // the second leap pushes off from nothing: a kick of air, then higher and quicker
    s.grit(0.135, 0.09, glide(3500, 11000, 0.08), fall(0.09), 0.3)
    s.chip(0.135, 0.25, (t) => 494 * (1 + 3.2 * Math.sqrt(t / 0.25)), fall(0.26, 0.8), QUARTER)
  }),

  sound('landing', 'Retro landing', 'landing', 0.17, 'land, fall, jump, retro, game', (s) => {
    s.chip(0.001, 0.14, glide(210, 58, 0.07), fall(0.14), TRIANGLE, 1.2)
    s.grit(0.001, 0.1, glide(5200, 900, 0.06), fall(0.09, 1.5), 0.32)
  }),

  sound('dash', 'Dash', 'dash', 0.36, 'dash, sprint, speed, retro, game, dodge', (s) => {
    const push: Curve = (t) => Math.min(1, t / 0.035) * fall(0.33, 1.6)(t)
    s.grit(0.001, 0.33, glide(2200, 15000, 0.13), push, 0.5)
    s.chip(0.001, 0.2, glide(880, 165, 0.17), fall(0.2), EIGHTH, 0.7)
  }),

  sound('climb-loop', 'Climbing a ladder', 'climb', 4, 'climb, ladder, retro, arcade, game, loop', (s) => {
    for (let k = 0; k < 20; k++) {
      const at = k * 0.2 + 0.004
      const hz = k % 2 ? 392 : 330
      // a hand, then a foot
      for (const [late, pitch, level] of [[0, 1, 0.8], [0.1, 0.75, 0.68]] as const) {
        s.chip(at + late, 0.098, (t) => hz * pitch * (t < 0.03 ? 0.75 : 1), fall(0.22), QUARTER, level)
        s.grit(at + late, 0.03, () => 5200, fall(0.05), 0.13)
      }
    }
  }, { echo: [0.1, 0.5, 0.45] }),

  sound('gem', 'Collect gem', 'gem', 0.8, 'gem, jewel, collect, pickup, crystal, game', (s) => {
    for (const [k, note] of [88, 95, 100].entries())
      s.fm(0.002 + k * 0.05, 0.6, midi(note), 3.5, (t) => 1.3 * Math.exp(-t / 0.05), hit(0.002, 0.07 + 0.04 * k), 0.6 + 0.2 * k)
  }, { echo: [0.11, 0.4, 0.35] }),

  sound('collect-key', 'Collect key', 'getkey', 0.95, 'key, collect, pickup, unlock, item, game', (s) => {
    // the bow and the bit touch three times, then five notes in fourths
    for (const [at, pitch] of [[0.002, 1], [0.05, 1.19], [0.085, 1.07]] as const)
      s.strike(at, MODES.iron, 0.5, 1.35 * pitch, 1.6)
    const notes = [74, 79, 77, 82, 86].map((n, k): Note => [k, k > 3 ? 4.6 : 0.92, n])
    s.tune(0.09, 0.075, notes, EIGHTH, 1.1, 0.85)
  }, { echo: [0.12, 0.35, 0.3] }),

  sound('locked-door', 'Locked door', 'nodoor', 0.33, 'locked, door, denied, retro, game', (s) => {
    for (const [at, level] of [[0.001, 0.85], [0.15, 1]] as const) {
      s.chip(at, 0.12, (t) => (t < 0.02 ? 156 : 98), fall(0.15), HALF, level)
      s.grit(at, 0.07, () => 14000, fall(0.06), 0.35 * level, true)
    }
  }),

  sound('lever', 'Lever', 'lever', 0.75, 'lever, pull, mechanism, puzzle, game, switch', (s) => {
    // the pawl passes six teeth, faster as the arm falls, then the arm meets its stop
    for (let k = 0; k < 6; k++) {
      const at = 0.004 + 0.36 * (1 - (1 - k / 6) ** 1.6)
      s.strike(at, MODES.iron, 0.3 + 0.04 * k, s.pick(0.8, 0.9), 0.35)
      s.puff(at, 2100, 1, 0.0006, 0.003, 0.35)
    }
    s.air(0.004, 0.4, glide(420, 760, 0.4), 4, swell(0.4, 1.3), 0.1)
    s.strike(0.4, MODES.wood, 1.1, 0.82, 1.4)
    s.strike(0.4, MODES.iron, 0.55, 0.52, 1.8)
    s.puff(0.4, 900, 0.7, 0.0008, 0.009, 0.8)
    s.strike(0.462, MODES.iron, 0.16, 0.55)
  }, { room: [0.7, 0.18] }),

  sound('floor-switch', 'Floor switch', 'floorsw', 0.8, 'switch, pressure plate, stone, puzzle, game', (s) => {
    // a stone plate sinks under a foot, seats, and somewhere a latch answers
    const rough = s.wander(90)
    s.air(0.002, 0.2, glide(520, 330, 0.2), 1.1, (t) => gate(0.2, 0.02)(t) * rough(t) ** 2, 0.5)
    s.play(0.19, 0.25, glide(120, 74, 0.05), hit(0.002, 0.04), SOFT, 1.1)
    s.puff(0.19, 700, 0.7, 0.001, 0.014, 0.6)
    s.strike(0.33, MODES.iron, 0.4, 1.1)
    s.chip(0.36, 0.1, 440, fall(0.16), QUARTER, 0.35)
    s.chip(0.46, 0.26, 659, fall(0.26), QUARTER, 0.4)
  }, { room: [0.8, 0.2] }),

  sound('block-break', 'Block break', 'blockbrk', 0.36, 'break, brick, smash, retro, game', (s) => {
    s.chip(0.001, 0.12, glide(330, 70, 0.1), fall(0.12), HALF, 0.6)
    // four shards leave one after another, each lower than the last
    for (let k = 0; k < 4; k++) {
      const top = 9000 * 0.72 ** k
      s.grit(0.001 + k * 0.067, 0.13, glide(top, top / 5, 0.12), fall(0.12, 1.4), 0.6 * 0.86 ** k)
    }
  }),

  sound('block-push-loop', 'Pushing a block', 'blockpsh', 4, 'push, stone, block, drag, puzzle, loop', (s) => {
    // stone on stone: slips, 45 to 75 a second, ring the block; grit crackles under it
    let at = 0
    while (at < s.seconds) {
      const force = 0.72 + 0.28 * Math.sin((TAU * 3 * at) / s.seconds)
      s.puff(at, s.pick(170, 260), 1.6, 0.003, 0.012, 0.7 * force * s.pick(0.4, 1))
      if (s.rng.next() < 0.5) s.puff(at, s.pick(700, 1900), 1.2, 0.001, 0.005, 0.5 * force)
      at += s.pick(0.013, 0.023)
    }
    s.bed(520, 0.7, 0.12)
  }, { room: [0.6, 0.15] }, 'objects'),

  sound('bounce-pad', 'Bounce pad', 'bouncepd', 0.7, 'bounce, spring, trampoline, jump, game', (s) => {
    // pressed down for three frames, then flung up; the plate goes on shaking
    const hz: Curve = (t) =>
      t < 0.05
        ? glide(240, 150, 0.05)(t)
        : glide(150, 640, 0.16)(t - 0.05) * (1 + 0.16 * Math.sin(TAU * 21 * t) * fall(0.6)(t))
    s.fm(0.001, 0.66, hz, 1, (t) => 2.6 * Math.exp(-t / 0.22), hit(0.004, 0.16))
    s.puff(0.002, 480, 0.8, 0.001, 0.01, 0.5)
  }, { echo: [0.09, 0.3, 0.25] }),

  sound('water-jump', 'Jump into water', 'waterjmp', 0.98, 'splash, water, dive, plunge, jump, game', (s) => {
    // the slap of the surface, the cavity closing behind the body, drops falling back
    s.puff(0.002, 1500, 0.5, 0.002, 0.03, 0.8)
    s.air(0.01, 0.5, glide(2600, 4200, 0.4), 0.6, hit(0.035, 0.09), 0.5)
    s.play(0.07, 0.3, (t) => 130 + 900 * t, swell(0.2, 0.7), SOFT, 0.9)
    for (let k = 0; k < 26; k++) {
      const u = s.rng.next()
      const hz = s.pick(500, 1100) * (1 + 1.6 * u)
      s.bubble(0.12 + 0.75 * u, hz, s.pick(6, 12) / hz, 0.05, 0.34 * (1 - 0.8 * u))
    }
  }, { room: [0.5, 0.15] }),

  sound('swim-loop', 'Underwater swim', 'uwswim', 4.8, 'swim, underwater, dive, bubbles, game, loop', (s) => {
    for (let k = 0; k < 4; k++) {
      const at = k * 1.2 + 0.06
      // a stroke is water pushed aside, heard through water: hardly anything above 1 kHz
      s.air(at, 0.8, (t) => 210 + 330 * swell(0.8, 0.7)(t), 1.1, swell(0.8, 0.7), 0.8, 700)
      for (let j = 0; j < 7 + (k % 2) * 3; j++) {
        const hz = 260 + 45 * j + s.pick(0, 130)
        s.bubble(at + 0.3 + j * 0.075 + s.pick(0, 0.04), hz, 9 / hz, 0.07, s.pick(0.15, 0.4))
      }
    }
    s.bed(170, 0.6, 0.2)
  }, { room: [1, 0.25] }),

  sound('enemy-hit', 'Enemy hit', 'enemyhit', 0.2, 'hit, enemy, damage, retro, attack', (s) => {
    s.grit(0.001, 0.12, glide(30000, 9000, 0.1), fall(0.12), 0.6, true)
    s.chip(0.001, 0.16, (t) => (t < 0.034 ? 740 : 330 - 1400 * (t - 0.034)), fall(0.16), HALF, 0.7)
  }),

  sound('enemy-gone', 'Enemy gone', 'enemygon', 0.55, 'enemy, defeat, poof, retro, vanish', (s) => {
    const hz: Curve = (t) => glide(1250, 130, 0.22)(t) * (Math.round(t * 60) % 4 < 2 ? 1 : 1.19)
    s.chip(0.001, 0.23, hz, fall(0.32), QUARTER, 0.8)
    s.grit(0.2, 0.32, glide(1700, 9000, 0.28), fall(0.31, 1.7), 0.6)
  }),

  sound('boss-down', 'Boss defeated', 'bossdown', 3.25, 'boss, explosion, defeat, victory, retro, game', (s) => {
    // blasts run together, the last one takes everything with it
    let at = 0.002
    for (let k = 0; k < 9; k++) {
      const top = s.pick(3200, 6500)
      s.grit(at, 0.26, glide(top, top / 7, 0.24), fall(0.25, 1.5), 0.42)
      s.chip(at, 0.14, glide(s.pick(190, 280), 48, 0.11), fall(0.14), TRIANGLE, 0.7)
      at += 0.24 - 0.017 * k
    }
    s.grit(at, 1.75, glide(7500, 420, 1.5), fall(1.7, 1.8), 0.95)
    s.play(at, 1.2, glide(120, 33, 0.5), hit(0.003, 0.32), [1, 0.5, 0.3, 0.15], 1.2)
    s.chip(at, 1, glide(1400, 60, 0.95), fall(1), HALF, 0.22)
  }, { echo: [0.13, 0.35, 0.25] }),

  sound('checkpoint', 'Checkpoint', 'checkpnt', 1.5, 'checkpoint, save, flag, progress, game', (s) => {
    // the flag runs up its pole, then bells a fifth apart
    const flap = s.wander(34)
    s.air(0.002, 0.26, glide(900, 2300, 0.24), 1.2, (t) => swell(0.26, 1.2)(t) * flap(t), 0.45)
    for (const [at, note, tau] of [[0.2, 72, 0.16], [0.34, 79, 0.3], [0.34, 84, 0.26]] as const)
      s.fm(at, 1.1, midi(note), 2, (t) => 1.6 * Math.exp(-t / 0.09), hit(0.003, tau), 0.6)
  }, { echo: [0.17, 0.35, 0.3] }),

  sound('level-start', 'Level start', 'lvlstart', 1.9, 'level, start, begin, retro, fanfare', (s) => {
    const lead: Note[] = [[0, 1, 74], [2, 0.8, 74], [3, 0.8, 69], [4, 1.8, 74], [6, 1.8, 78], [8, 7.5, 81]]
    const second = lead.map(([at, long, note]): Note => [at, long, note - (note === 81 ? 7 : 5)])
    const bass: Note[] = [[0, 1.8, 50], [2, 1.8, 50], [4, 1.8, 47], [6, 1.8, 45], [8, 7, 38]]
    s.tune(0.002, 0.115, lead, QUARTER, 0.7, 0.7)
    s.tune(0.002, 0.115, second, HALF, 0.28, 0.7)
    s.tune(0.002, 0.115, bass, TRIANGLE, 0.8, 0.5)
    for (const step of [0, 2, 3, 4, 6, 7, 7.5, 8])
      s.grit(0.002 + step * 0.115, 0.1, () => 7000, fall(step < 8 ? 0.05 : 0.1, 1.5), 0.3)
  }),

  sound('level-clear', 'Level clear', 'lvlclear', 3.3, 'level, clear, complete, win, retro', (s) => {
    const lead: Note[] = [
      [0, 0.9, 67], [1, 0.9, 71], [2, 0.9, 74], [3, 0.9, 79], [4, 1.8, 83], [6, 0.9, 81], [7, 0.9, 83],
      [8, 0.9, 72], [9, 0.9, 76], [10, 0.9, 79], [11, 0.9, 84], [12, 1.8, 88], [14, 0.9, 86], [15, 0.9, 84],
      [16, 1.4, 86], [17.5, 1.4, 81], [19, 0.9, 86], [20, 11, 91],
    ]
    const bass: Note[] = [[0, 3.6, 43], [4, 3.6, 47], [8, 3.6, 48], [12, 3.6, 45], [16, 3.6, 38], [20, 10, 43]]
    s.tune(0.002, 0.102, lead, QUARTER, 0.6, 0.75)
    s.tune(0.002, 0.102, bass, TRIANGLE, 0.8, 0.5)
    // the last chord as a chip plays one: three notes taking turns, two frames each
    const chord: Curve = (t) => midi([67, 71, 74][Math.round(t * 30 - 0.25) % 3]!)
    s.chip(0.002 + 20 * 0.102, 1.1, chord, fall(1.25), EIGHTH, 0.5)
    for (let k = 0; k <= 20; k += 2) s.grit(0.002 + k * 0.102, 0.05, () => 9500, fall(0.05), 0.16)
  }),

  sound('bonus-loop', 'Bonus round', 'bonusrnd', 7.68, 'bonus, music, chiptune, retro, happy, loop', (s) => {
    const beat = 0.48
    const lead: Note[] = [
      [0, 0.7, 81], [0.75, 0.2, 79], [1, 0.6, 77], [1.75, 0.2, 72], [2, 0.7, 74], [3, 0.45, 77], [3.5, 0.45, 79],
      [4, 0.7, 82], [4.75, 0.2, 81], [5, 0.6, 79], [5.75, 0.2, 74], [6, 1.2, 77], [7.5, 0.45, 79],
      [8, 0.45, 81], [8.5, 0.45, 79], [9, 0.2, 77], [9.5, 0.6, 79], [10.25, 0.6, 82], [11, 0.9, 86],
      [12, 0.7, 84], [12.75, 0.2, 82], [13, 0.6, 79], [13.75, 0.2, 76], [14, 1, 79], [15.25, 0.2, 72], [15.5, 0.23, 76], [15.75, 0.25, 79],
    ]
    s.tune(0, beat, lead, QUARTER, 0.55)
    for (const [bar, root] of [41, 46, 43, 48].entries())
      for (let k = 0; k < 4; k++) {
        const at = bar * 4 + k
        s.tune(0, beat, [[at, 0.45, root + (k % 2 ? 7 : 0)], [at + 0.5, 0.4, root + 12]], TRIANGLE, 0.7, 0.4)
        // the third chord is the minor one
        for (const up of [bar === 2 ? 27 : 28, 31]) s.tune(0, beat, [[at + 0.5, 0.25, root + up]], EIGHTH, 0.25)
        s.grit(at * beat, 0.04, () => 13000, fall(0.04), 0.12)
        s.grit((at + 0.5) * beat, 0.06, () => 13000, fall(0.06), k % 2 ? 0.26 : 0.16)
      }
    // a pickup carries the last bar over the join
    s.tune(0, beat, [[15.75, 0.25, 40]], TRIANGLE, 0.7, 0.2)
    s.grit(15.75 * beat, 0.12, () => 13000, fall(0.24), 0.14)
  }, { echo: [0.18, 0.3, 0.2] }),

  sound('hurry-loop', 'Time running out', 'hurry', 4.8, 'hurry, countdown, time, tension, retro, loop', (s) => {
    const step = 0.15
    const cell = [40, 40, 52, 40, 41, 40, 53, 47]
    for (let k = 0; k < 32; k++) {
      const lift = k >= 24 ? 1 : 0
      s.tune(0, step, [[k, 0.96, cell[k % 8]! + lift]], HALF, 0.5, 0.35)
      if (k % 2) {
        s.chip(k * step, 0.035, k % 4 > 1 ? 1568 : 2093, fall(0.04), HALF, 0.45)
        s.grit(k * step, 0.03, () => 12000, fall(0.03), 0.22)
      }
      if (k % 8 > 3) s.tune(0, step, [[k, 0.6, (k % 2 ? 76 : 77) + lift]], EIGHTH, 0.4)
    }
  }, { echo: [0.075, 0.3, 0.2] }),

  sound('score-loop', 'Score counting up', 'scorecnt', 4, 'score, count, points, tally, retro, loop', (s) => {
    for (let k = 0; k < 80; k++) {
      const hz = midi([84, 91, 88, 91][k % 4]!)
      s.chip(k * 0.05, 0.05, hz, (t) => 1 - 12 * t, k % 2 ? QUARTER : HALF, k % 4 ? 0.7 : 1)
    }
  }),

  sound('tile-swap', 'Tile swap', 'tileswap', 0.28, 'swap, tile, move, puzzle, game', (s) => {
    // two tiles pass each other: one voice up, one down, a tap where each lands
    s.play(0.002, 0.13, glide(420, 760, 0.11), swell(0.13, 0.8), SOFT, 0.45)
    s.play(0.002, 0.13, glide(760, 420, 0.11), swell(0.13, 0.8), SOFT, 0.35)
    s.air(0.002, 0.13, 2400, 1, swell(0.13), 0.12)
    for (const [at, hz, level] of [[0.112, 620, 0.8], [0.146, 780, 0.6]] as const) {
      s.strike(at, MODES.tile, level, hz)
      s.puff(at, 3.2 * hz, 0.8, 0.0008, 0.004, 0.36 * level)
    }
  }),

  sound('match-three', 'Match three', 'matchtri', 0.8, 'match, puzzle, casual, tiles, game, clear', (s) => {
    s.play(0.002, 0.12, glide(300, 900, 0.04), hit(0.002, 0.016), SOFT, 0.8)
    s.run(0.03, 0.065, [79, 83, 86], MODES.mallet, 0.13, 0.7)
    s.glitter(0.18, 0.2, 6, 3000, 6000, 0.1)
  }, { room: [0.6, 0.2] }),

  sound('match-four', 'Match four', 'matchfor', 1.4, 'match, puzzle, casual, special, game, bonus', (s) => {
    s.play(0.002, 0.4, glide(170, 70, 0.09), hit(0.003, 0.07), SOFT, 0.8)
    s.run(0.01, 0.06, [74, 79, 83, 86], MODES.mallet, 0.16, 0.6)
    // the four melt into one special piece: a shimmer that closes on a held pair
    s.air(0.15, 0.4, glide(1800, 7000, 0.36), 2.5, swell(0.4, 1.4), 0.22)
    s.strike(0.4, MODES.glass, 0.5, midi(91), 0.28)
    s.strike(0.41, MODES.glass, 0.4, midi(98), 0.24)
    s.glitter(0.42, 0.5, 14, 3000, 7500, 0.12)
  }, { room: [1, 0.24] }),

  combo(0, 'one', 72),
  combo(1, 'two', 74),
  combo(2, 'three', 76),
  combo(3, 'four', 79),

  sound('row-cleared', 'Row cleared', 'rowclear', 1, 'row, line, clear, puzzle, blocks, game', (s) => {
    // ten blocks go from left to right, each a tap and a note of the scale
    for (const [k, note] of [60, 62, 64, 67, 69, 72, 74, 76, 79, 81].entries()) {
      const at = 0.003 + k * 0.034
      s.strike(at, MODES.tile, 0.5, midi(note) * 2, 1.6)
      s.puff(at, 1800 + 260 * k, 0.9, 0.0008, 0.005, 0.22)
    }
    s.air(0.003, 0.42, glide(900, 5200, 0.38), 1.4, swell(0.42, 1.3), 0.25)
    for (const note of [72, 79, 84]) s.strike(0.36, MODES.mallet, 0.45, midi(note), 0.17)
  }, { room: [0.7, 0.2] }),

  sound('bubble-chain', 'Bubble chain', 'bubchain', 1.05, 'bubble, pop, chain, puzzle, shooter, game', (s) => {
    let at = 0.003
    for (let k = 0; k < 9; k++) {
      // the skin bursts with a tick, the air inside rings upwards
      s.puff(at, 3600, 0.8, 0.0004, 0.0022, 0.4)
      s.bubble(at, 380 * 2 ** (k / 6), 0.017, 0.35, 0.9 - 0.03 * k)
      at += 0.125 * 0.91 ** k
    }
  }, { room: [0.35, 0.14] }),

  sound('wrong-move', 'Wrong move', 'wrongmov', 0.42, 'wrong, invalid, denied, puzzle, game', (s) => {
    // a dull knock left and right, as the piece shakes its head
    for (const [at, hz] of [[0.003, 233], [0.12, 196]] as const) {
      s.strike(at, MODES.mallet, 0.9, hz, 0.045)
      s.strike(at, MODES.mallet, 0.5, hz * 1.06, 0.04)
      s.puff(at, 520, 0.8, 0.002, 0.01, 0.35)
    }
  }),

  sound('tile-shuffle', 'Shuffling tiles', 'tileshuf', 1.35, 'shuffle, tiles, mix, puzzle, board game', (s) => {
    for (let k = 0; k < 46; k++) {
      const u = (k + s.rng.next()) / 46
      const force = Math.sin(Math.PI * u ** 0.8) * s.pick(0.25, 1)
      const at = 0.004 + 1.02 * u
      s.strike(at, MODES.tile, 0.55 * force, s.pick(900, 1700), s.pick(0.5, 0.9))
      s.puff(at, s.pick(2200, 4600), 0.9, 0.0006, 0.003, 0.3 * force)
    }
    const push = s.wander(5)
    s.air(0, 1.05, 1500, 0.7, (t) => gate(1.05, 0.1)(t) * push(t), 0.14)
    // squared up against the edge
    for (const at of [1.12, 1.2]) {
      s.strike(at, MODES.tile, 0.7, 640, 1.3)
      s.puff(at, 1500, 0.7, 0.0008, 0.006, 0.5)
    }
  }, {}, 'objects'),

  star(0, 'one', 0.95, [79]),
  star(1, 'two', 1.2, [83, 86]),
  star(2, 'three', 1.9, [79, 86, 91, 95]),

  sound('fire-spell', 'Fire spell', 'firespel', 1.7, 'fire, spell, magic, flame, fireball, fantasy', (s) => {
    // it catches with a soft low blow, roars unevenly, and is gone past the ear
    s.play(0.002, 0.4, glide(140, 48, 0.12), hit(0.012, 0.08), SOFT)
    const lick = s.wander(17)
    const roar: Curve = (t) =>
      Math.min(1, t / 0.09) * fall(1.55, 1.3)(t) * (0.35 + 0.9 * lick(t)) * gate(1.6, 0.02)(t)
    s.air(0.01, 1.6, (t) => 260 + 700 * swell(1.3, 0.8)(t), 0.6, roar, 1.5, 900)
    s.air(0.03, 1.4, glide(1400, 3800, 0.7), 0.8, (t) => roar(t) * swell(1.4, 0.8)(t), 0.24)
    for (let k = 0; k < 26; k++) {
      const u = s.rng.next()
      s.puff(0.08 + 1.35 * u, s.pick(1800, 5500), 1.5, 0.0004, 0.0025, s.pick(0.3, 1.3) * (1 - 0.7 * u))
    }
  }, { room: [0.9, 0.18] }),

  sound('ice-spell', 'Ice spell', 'icespell', 1.8, 'ice, frost, freeze, spell, magic, crystal', (s) => {
    // needles of ice shoot out, closer and closer together, until the sheet cracks
    for (let k = 0; k < 44; k++) {
      const u = (k / 44) ** 0.62
      const hz = s.pick(1900, 3000) * (1 + 1.1 * u)
      s.strike(0.004 + 0.72 * u, MODES.glass, (0.1 + 0.3 * u) * s.pick(0.4, 1), hz, s.pick(0.02, 0.07))
    }
    s.air(0, 0.9, glide(2600, 7500, 0.75), 3, (t) => (t / 0.9) ** 1.5 * gate(0.9, 0.05)(t), 0.28)
    for (const [at, hz, level] of [[0.76, 2400, 1], [0.775, 5200, 0.8], [0.812, 3300, 0.6]] as const)
      s.puff(at, hz, 0.7, 0.0004, 0.007, level)
    for (const hz of [1318, 1976, 2093, 2960]) s.strike(0.765, MODES.glass, 0.24, hz, 0.24)
    s.glitter(0.82, 0.7, 16, 3500, 8000, 0.13)
  }, { room: [1.4, 0.3] }),

  sound('lightning-spell', 'Lightning spell', 'boltspel', 1.6, 'lightning, electric, shock, spell, magic, zap', (s) => {
    // the arc strikes again and again at random, each time through a new path of air
    const buzz = SAW.map((_, k) => 1 / (k + 1) ** 0.6)
    let at = 0.002
    while (at < 0.62) {
      const force = s.pick(0.35, 1) * (1 - at / 0.8)
      const long = s.pick(0.012, 0.06)
      s.puff(at, s.pick(2500, 6000), 0.7, 0.0003, 0.004, 1.1 * force)
      s.play(at, long, s.pick(95, 210), gate(long, 0.001), buzz, 0.32 * force)
      s.air(at, long, s.pick(3000, 6500), 1.2, gate(long, 0.001), 0.4 * force)
      at += long * s.pick(0.5, 1.1)
    }
    // the bolt itself, and the air rolling back
    s.puff(0.002, 2600, 0.5, 0.0005, 0.03, 1.6)
    const roll = s.wander(14)
    s.air(0.03, 1.5, glide(420, 130, 1), 0.7, (t) => hit(0.05, 0.36)(t) * (0.4 + roll(t)), 1.1, 450)
  }, { room: [1.3, 0.22] }),

  sound('healing-wave', 'Healing wave', 'healwave', 2.7, 'heal, wave, health, restore, magic, party', (s) => {
    // one broad wave over everybody: a chord opens like a mouth, foam runs over it and out
    const sea = swell(2.4, 0.72)
    const choir = buffer(2.5, s.sr)
    for (const note of [51, 58, 65, 67, 70])
      for (const detune of [0.997, 1.004]) {
        const centre = midi(note) * detune
        const hz: Curve = (t) => centre * (1 + 0.004 * Math.sin(TAU * 4.6 * t + note))
        mix(choir, tone(choir.length, s.sr, hz, () => 1, SAW.slice(0, 10)), s.sr, 0, 0.2)
      }
    shape(choir, s.sr, sea)
    mix(s.out, svf(choir, s.sr, 'band', (t) => 420 + 900 * sea(t), 1.6), s.sr)
    mix(s.out, svf(choir, s.sr, 'low', 500), s.sr, 0, 0.5)
    s.air(0, 2.4, (t) => 1200 + 3600 * sea(t), 1.2, sea, 0.16)
    for (let k = 0; k < 10; k++)
      s.strike(0.55 + k * 0.12, MODES.glass, 0.1, midi([79, 82, 87, 89, 94][(k * 3) % 5]!), 0.12)
  }, { room: [1.8, 0.35] }),

  sound('poison', 'Poison', 'poison', 1.7, 'poison, toxic, venom, spell, bubbling, status', (s) => {
    // thick bubbles, slow and low, under two sour voices that sink out of tune
    for (let k = 0; k < 15; k++) {
      const u = (k + 0.6 * s.rng.next()) / 15
      const hz = s.pick(170, 420) * (1 - 0.25 * u)
      s.bubble(0.02 + 1.25 * u, hz, s.pick(0.018, 0.034), 0.3, s.pick(0.5, 1) * (1 - 0.6 * u))
    }
    const amp: Curve = (t) => Math.min(1, t / 0.08) * fall(1.6, 1.6)(t)
    for (const [from, wave] of [[233, 5.1], [330, 6.3]] as const) {
      const hz: Curve = (t) => glide(from, from * 0.75, 1.4)(t) * (1 + 0.025 * Math.sin(TAU * wave * t))
      s.fm(0.004, 1.6, hz, 1.41, (t) => 1.8 * fall(1.6)(t), amp, 0.26)
    }
    s.air(0.004, 1.5, glide(5200, 2600, 1.4), 1.2, (t) => amp(t) * swell(1.5, 0.6)(t), 0.2)
  }, { room: [0.8, 0.2] }),

  sound('summon', 'Summon', 'summon', 3.2, 'summon, magic, ritual, portal, creature, fantasy', (s) => {
    // everything is drawn in towards one moment, and then it stands there
    const here = 1.55
    const drawn: Curve = (t) => (0.04 + 0.96 * (t / here) ** 2.4) * gate(here, 0.02)(t)
    for (const hz of [55, 82.6, 110.7])
      s.play(0, here, (t) => hz * (1 + 0.06 * (t / here) ** 3), drawn, SAW, 0.3)
    s.air(0, here, glide(300, 3800, here), 1.8, drawn, 0.6)
    for (let k = 0; k < 9; k++)
      s.strike(0.05 + here * (1 - 0.72 ** k), MODES.glass, 0.06 + 0.03 * k, midi(69 + (k % 3) * 7), 0.09)
    s.play(here, 1.2, glide(150, 41, 0.14), hit(0.003, 0.26), SOFT, 1.5)
    s.puff(here, 700, 0.5, 0.001, 0.05, 0.8)
    for (const [hz, tau] of [[110, 0.5], [164.8, 0.45], [220, 0.4], [329.6, 0.34]] as const)
      s.fm(here, 1.6, hz, 1.5, (t) => 2.4 * Math.exp(-t / 0.3), hit(0.012, tau), 0.32)
  }, { room: [2, 0.32] }),

  sound('potion', 'Potion', 'flask', 2, 'potion, drink, magic, bottle, elixir, fantasy', (s) => {
    // the cork leaves the neck, four swallows empty the flask, the draught takes hold
    s.puff(0.003, 1500, 0.8, 0.0006, 0.004, 0.9)
    s.play(0.003, 0.12, glide(420, 640, 0.02), hit(0.001, 0.016), SOFT, 1.2)
    for (let k = 0; k < 4; k++) {
      const at = 0.24 + k * 0.2
      const hz = 210 + 38 * k
      s.play(at, 0.12, glide(hz, hz * 2.1, 0.1), swell(0.12, 1.2), SOFT, 0.85)
      s.air(at, 0.11, glide(500, 1100, 0.1), 2, swell(0.11), 0.14)
      s.bubble(at + 0.1, 620 + 60 * k, 0.012, 0.2, 0.4)
    }
    s.run(1.04, 0.055, [74, 78, 81, 85, 88], MODES.glass, 0.15, 0.24)
    s.air(1, 0.6, glide(1600, 6500, 0.55), 2.2, swell(0.6, 0.9), 0.13)
    s.glitter(1.2, 0.5, 12, 3000, 7000, 0.09)
  }, { room: [0.9, 0.22] }),

  sound('rune-lights', 'Glowing runes', 'runes', 2.8, 'rune, magic, glow, ancient, stone, puzzle', (s) => {
    // five signs in the stone light up in turn, each a bowed bowl with its own beat
    const bowl = [[1, 0.5], [1.006, 0.35], [2.71, 0.22], [2.726, 0.16], [5.15, 0.07]] as const
    const amp: Curve = (t) => Math.min(1, t / 0.07) ** 2 * Math.exp(-Math.max(0, t - 0.07) / 0.42)
    for (const [k, note] of [50, 57, 60, 64, 69].entries()) {
      const at = 0.01 + k * 0.27
      for (const [ratio, level] of bowl) s.play(at, 2.79 - at, midi(note) * ratio, amp, SINE, level)
      s.air(at, 0.2, glide(1400, 4200, 0.12), 2, swell(0.2, 0.7), 0.1)
    }
  }, { room: [2, 0.35] }),

  sound('locked-chest', 'Locked chest', 'nochest', 0.7, 'chest, locked, rattle, treasure, denied, wood', (s) => {
    // the lid gives as far as the hasp allows and drops back, twice
    for (const [at, level] of [[0.004, 0.8], [0.25, 1]] as const) {
      s.strike(at, MODES.iron, 0.5 * level, s.pick(0.94, 1.06))
      s.puff(at, 2600, 0.8, 0.0006, 0.005, 0.4 * level)
      s.strike(at + 0.085, MODES.wood, 1.1 * level)
      s.puff(at + 0.085, 480, 0.7, 0.001, 0.012, 0.6 * level)
      s.strike(at + 0.098, MODES.iron, 0.35 * level, s.pick(1.1, 1.2), 0.7)
      s.strike(at + 0.135, MODES.wood, 0.25 * level, 1.1, 0.7)
    }
  }, { room: [0.45, 0.16] }, 'objects'),

  sound('item-forged', 'Item forged', 'forged', 2.6, 'craft, forge, anvil, blacksmith, item, game', (s) => {
    // two quick blows on hot iron, dull, each with the hammer's rebound; the third rings free and
    // the finished piece gleams
    for (const [at, level, ring] of [[0.003, 0.55, 0.3], [0.33, 0.6, 0.35], [0.66, 0.9, 0.8]] as const) {
      s.strike(at, MODES.anvil, level, 1, ring)
      s.strike(at, MODES.wood, 0.8, 1.2)
      s.puff(at, 3400, 0.6, 0.0004, 0.005, 0.9 * level)
      s.strike(at + 0.15, MODES.anvil, 0.13, 1.003, 0.5)
    }
    s.run(1.02, 0.07, [81, 88, 93, 97], MODES.glass, 0.24, 0.3)
    s.glitter(1.3, 0.5, 10, 3500, 7500, 0.1)
  }, { room: [1, 0.2] }),

  sound('quest-scroll', 'Quest scroll', 'quest', 2.1, 'quest, scroll, parchment, mission, page, fantasy', (s) => {
    // stiff parchment unrolls in three pulls, crackling, and four low strings say it matters
    const pull: Curve = (t) =>
      swell(0.3, 0.8)(t) + 0.8 * swell(0.3, 0.8)(t - 0.24) + 0.9 * swell(0.36, 0.7)(t - 0.5)
    const fibre = s.wander(140)
    s.air(0.002, 0.88, 2100, 0.6, (t) => pull(t) * fibre(t) ** 3, 0.5)
    for (let k = 0; k < 42; k++) {
      const at = 0.02 + 0.84 * s.rng.next()
      s.puff(at, s.pick(1300, 5200), 1.3, 0.0004, 0.002, s.pick(0.3, 1.2) * pull(at))
    }
    s.run(0.86, 0.08, [50, 57, 65, 69], MODES.string, 0.34, 0.42)
  }, { room: [1.2, 0.24] }),

  sound('board-piece', 'Wooden game piece', 'piece', 0.2, 'board game, piece, place, wood, pawn, move', (s) => {
    // a small beech figure on thick cardboard, an edge first: the board damps it at once
    s.strike(0.003, MODES.beech, 0.45, 1.05)
    s.puff(0.003, 2500, 0.8, 0.0006, 0.002, 0.2)
    s.strike(0.044, MODES.beech, 1)
    s.strike(0.044, MODES.wood, 0.8, 1.3, 0.55)
    s.puff(0.044, 1100, 0.7, 0.0008, 0.005, 0.38)
  }, {}, 'objects'),

  sound('card-dealt', 'Card dealt', 'carddeal', 0.33, 'card, deal, poker, casino, table, game', (s) => {
    // off the deck with a snap of the thumb, through the air, and a short slide on felt
    s.air(0.002, 0.07, glide(2600, 4800, 0.06), 0.8, (t) => (t / 0.07) ** 1.5 * gate(0.07)(t), 0.4)
    s.puff(0.066, 3100, 0.7, 0.0004, 0.003, 1)
    s.strike(0.066, [[640, 0.5, 0.006], [1420, 0.4, 0.004]], 0.7)
    s.air(0.075, 0.1, 1500, 1, swell(0.1), 0.07)
    s.puff(0.168, 1000, 0.6, 0.001, 0.009, 0.6)
    s.strike(0.168, [[190, 0.8, 0.013], [370, 0.4, 0.008]], 0.6)
    s.air(0.172, 0.13, glide(2900, 1700, 0.12), 0.7, fall(0.13, 1.8), 0.24)
  }, {}, 'objects'),

  sound('card-turned', 'Card turned', 'cardturn', 0.36, 'card, flip, turn, reveal, memory game, table', (s) => {
    // a nail lifts the edge, the card bends over its back and slaps down on its cushion of air
    s.puff(0.003, 4200, 1.1, 0.0005, 0.002, 0.45)
    s.air(0.015, 0.2, glide(850, 2700, 0.18), 1.1, swell(0.2, 1.4), 0.17)
    s.puff(0.12, 2300, 1, 0.0005, 0.003, 0.4)
    s.air(0.19, 0.06, glide(1200, 500, 0.05), 1, swell(0.06), 0.3)
    s.puff(0.24, 1700, 0.5, 0.0005, 0.007, 1.2)
    s.puff(0.241, 5000, 0.8, 0.0004, 0.0025, 0.5)
    s.strike(0.24, [[235, 1, 0.016], [520, 0.6, 0.01], [980, 0.3, 0.006]], 0.7)
    s.puff(0.292, 2100, 0.7, 0.0005, 0.004, 0.18)
  }, {}, 'objects'),

  sound('token-stack', 'Stacking tokens', 'tokens', 0.95, 'tokens, chips, stack, poker, casino, bet', (s) => {
    // five clay discs, each landing flat after a short rattle; the pile gets stiffer
    for (const [k, start] of [0.004, 0.17, 0.32, 0.45, 0.565].entries()) {
      let at = start
      for (let j = 0; j < 4; j++) {
        const force = 0.95 * 0.45 ** j
        s.strike(at, MODES.clay, force, (1 + 0.035 * k) * s.pick(0.97, 1.03))
        s.puff(at, 3300, 0.7, 0.0004, 0.002, 0.45 * force)
        at += 0.026 * 0.62 ** j
      }
    }
    for (const at of [0.74, 0.772, 0.79]) s.strike(at, MODES.clay, 0.22, s.pick(1.05, 1.25), 0.7)
  }, { room: [0.25, 0.08] }, 'objects'),

  sound('sand-timer', 'Sand timer turned', 'sandtime', 2.4, 'sand timer, hourglass, turn, time, board game', (s) => {
    // lifted, turned in the air, set down on its wooden foot; then the sand runs through the neck
    s.strike(0.003, MODES.foot, 0.3, 1.2)
    s.air(0.03, 0.3, glide(700, 1500, 0.15), 1, swell(0.3), 0.06)
    s.strike(0.36, MODES.foot, 1)
    s.puff(0.36, 900, 0.7, 0.0008, 0.007, 0.6)
    s.strike(0.363, MODES.glass, 0.14, 2650, 0.05)
    s.strike(0.425, MODES.foot, 0.35, 1.05)
    const grains = s.wander(200)
    const flow: Curve = (t) => Math.min(1, t / 0.15) * fall(2.02, 0.7)(t)
    s.air(0.34, 2.02, 5200, 1, (t) => flow(t) * (0.3 + grains(t)), 0.13)
    for (let k = 0; k < 150; k++) {
      const u = s.rng.next()
      s.puff(0.4 + 1.8 * u, s.pick(4000, 8500), 2, 0.0002, 0.001, s.pick(0.1, 0.4) * flow(1.8 * u))
    }
  }, {}, 'objects'),
]
