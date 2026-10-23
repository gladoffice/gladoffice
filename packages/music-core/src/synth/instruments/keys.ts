// SPDX-License-Identifier: Apache-2.0
/** Keys and mallets (docs/spec/music.md, Instrument families). */
import type { Random } from '../prng'
import { biquad, fadeIn, highpass1, pluckedString, release, type Params, type Voice } from './voice'

/** A damped plate or bar mode; the complex rotation includes its exponential decay. */
function mode(out: Float64Array, f: number, sr: number, amplitude: number, t60: number) {
  if (f >= sr / 2 || amplitude === 0) return
  const w = (2 * Math.PI * f) / sr
  const loss = Math.exp(-Math.log(1000) / (t60 * sr))
  const cw = Math.cos(w) * loss
  const sw = Math.sin(w) * loss
  let c = amplitude
  let s = 0
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i]! + s
    const next = c * cw - s * sw
    s = s * cw + c * sw
    c = next
  }
}

/** A short mallet or comb-contact tick; its duration follows the attack parameter. */
function tick(out: Float64Array, sr: number, rng: Random, level: number, attack: number) {
  const length = Math.min(out.length, Math.ceil(attack * sr * 4))
  const loss = Math.exp(-Math.log(1000) / length)
  let a = level
  for (let i = 0; i < length; i++) {
    out[i] = out[i]! + (2 * rng.next() - 1) * a
    a *= loss
  }
}

const seconds = (p: Params, hold: number) => Math.min(hold, p.decay!) + p.release!

/** Reserve headroom for the upper modes as brightness rises. */
const modalLevel = (p: Params) => p.level! / (1 + p.brightness! ** 2)

function finish(out: Float64Array, sr: number, hold: number, p: Params, t60 = p.decay!) {
  highpass1(out, 20, sr)
  fadeIn(out, sr, p.attack ?? 0.002)
  release(out, sr, Math.min(hold, t60), p.release!)
  return out
}

/** The band-limited triangular displacement made by a quill near a string's end. */
function quill(f: number, sr: number, position: number, level: number) {
  const excitation = new Float64Array(Math.round(sr / f))
  const scale = level / (Math.PI * Math.PI * position * (1 - position))
  for (let k = 1; k * f < sr / 2; k++) {
    const amplitude = (scale * Math.sin(Math.PI * k * position)) / (k * k)
    mode(excitation, k * f, sr, amplitude, Infinity)
  }
  return excitation
}

export const KEYS = {
  harpsichord: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [29, 89],
    params: {
      brightness: { default: 0.8, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 3, min: 0.4, max: 7, step: 0.1, unit: 's' },
      release: { default: 0.04, min: 0.01, max: 0.3, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.1, min: 0.03, max: 0.3, step: 0.01, unit: '' },
      body: { default: 0.25, min: 0, max: 1, step: 0.01, unit: '' },
      coupler: { default: 0.2, min: 0, max: 0.5, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds,
    render({ f, hold, p, sr, n }) {
      // Two quill-plucked strings (8' and optional 4') through a thin wooden box.
      const out = new Float64Array(n)
      const loss = (1 - p.brightness!) * 0.08
      pluckedString(out, f, sr, quill(f, sr, p.pluckPosition!, p.level!), p.decay!, loss)
      if (p.coupler! > 0 && 2 * f < sr / 2)
        pluckedString(
          out,
          2 * f,
          sr,
          quill(2 * f, sr, p.pluckPosition!, p.level! * p.coupler!),
          p.decay! / 2,
          loss,
        )
      biquad(out, 'peak', 700, 0.8, sr, p.body! * 4)
      biquad(out, 'peak', 1800, 1, sr, p.body! * 2)
      return finish(out, sr, hold, p)
    },
  },
  celesta: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [60, 108],
    params: {
      attack: { default: 0.008, min: 0.002, max: 0.03, step: 0.001, unit: 's' },
      decay: { default: 3.2, min: 0.4, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.18, min: 0.02, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.12, min: 0, max: 0.4, step: 0.01, unit: '' },
      inharmonicity: { default: 6.8, min: 5, max: 9, step: 0.1, unit: '' },
      damping: { default: 1.4, min: 0.5, max: 3, step: 0.1, unit: '' },
      level: { default: 0.62, min: 0.1, max: 0.8, step: 0.01, unit: '' },
    },
    seconds,
    render({ f, hold, vel, p, sr, n }) {
      // Felt-struck steel plate: a resonator-led fundamental and a faint free plate mode.
      const out = new Float64Array(n)
      const bright = p.brightness! * (0.5 + 0.5 * vel)
      const level = modalLevel(p)
      mode(out, f, sr, level, p.decay!)
      mode(out, f * 4, sr, level * bright, p.decay! / 4 ** p.damping!)
      mode(
        out,
        f * p.inharmonicity!,
        sr,
        level * bright * bright,
        p.decay! / p.inharmonicity! ** p.damping!,
      )
      return finish(out, sr, hold, p)
    },
  },
  musicBox: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [60, 108],
    params: {
      attack: { default: 0.001, min: 0.001, max: 0.01, step: 0.001, unit: 's' },
      decay: { default: 4.5, min: 0.5, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.22, min: 0.02, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.3, min: 0, max: 0.6, step: 0.01, unit: '' },
      damping: { default: 1.6, min: 0.5, max: 3, step: 0.1, unit: '' },
      noise: { default: 0.025, min: 0, max: 0.15, step: 0.005, unit: '' },
      level: { default: 0.62, min: 0.1, max: 0.75, step: 0.01, unit: '' },
    },
    seconds,
    render({ f, hold, vel, p, sr, n, rng }) {
      // Plucked comb teeth, with quickly fading inharmonic tines and a contact tick.
      const out = new Float64Array(n)
      const bright = p.brightness! * (0.8 + 0.2 * vel)
      const level = modalLevel(p)
      mode(out, f, sr, level, p.decay!)
      mode(out, f * 5.4, sr, level * bright, p.decay! / 5.4 ** p.damping!)
      mode(out, f * 8.9, sr, level * bright * bright, p.decay! / 8.9 ** p.damping!)
      tick(out, sr, rng, p.noise! * level, p.attack!)
      return finish(out, sr, hold, p)
    },
  },
  vibraphone: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [53, 89],
    params: {
      attack: { default: 0.008, min: 0.001, max: 0.03, step: 0.001, unit: 's' },
      decay: { default: 6, min: 1, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.18, min: 0.02, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.22, min: 0, max: 0.6, step: 0.01, unit: '' },
      tremolo: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
      tremoloRate: { default: 5.5, min: 0.5, max: 12, step: 0.1, unit: 'Hz' },
      level: { default: 0.65, min: 0.1, max: 0.8, step: 0.01, unit: '' },
    },
    seconds,
    render({ f, hold, vel, p, sr, n }) {
      // Aluminium bar over a resonator: 1:4:10 modes and rotating motor shutters.
      const out = new Float64Array(n)
      const bright = p.brightness! * (0.4 + 0.6 * vel)
      const level = modalLevel(p)
      mode(out, f, sr, level, p.decay!)
      mode(out, f * 4, sr, level * bright, p.decay! / 4)
      mode(out, f * 10, sr, level * bright * bright, p.decay! / 10)
      const w = (2 * Math.PI * p.tremoloRate!) / sr
      const cw = Math.cos(w)
      const sw = Math.sin(w)
      let c = 1
      let s = 0
      for (let i = 0; i < n; i++) {
        out[i] = out[i]! * (1 - (p.tremolo! * (1 - c)) / 2)
        const next = c * cw - s * sw
        s = s * cw + c * sw
        c = next
      }
      return finish(out, sr, hold, p)
    },
  },
  marimba: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [45, 96],
    params: {
      attack: { default: 0.006, min: 0.002, max: 0.03, step: 0.001, unit: 's' },
      decay: { default: 3.2, min: 0.4, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.09, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
      brightness: { default: 0.22, min: 0, max: 0.6, step: 0.01, unit: '' },
      damping: { default: 1, min: 0.1, max: 2, step: 0.1, unit: '' },
      body: { default: 0.75, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.65, min: 0.1, max: 0.8, step: 0.01, unit: '' },
    },
    seconds,
    render({ f, midi, hold, vel, p, sr, n }) {
      // Rosewood 1:4:10 modes; the tube reinforces the fundamental, short treble bars die sooner.
      const out = new Float64Array(n)
      const t60 = p.decay! * 2 ** ((-Math.max(0, midi - 45) * p.damping!) / 60)
      const bright = p.brightness! * (0.2 + 0.8 * vel * vel)
      const level = modalLevel(p)
      mode(out, f, sr, level * (0.7 + 0.3 * p.body!), t60)
      mode(out, f * 4, sr, level * bright, t60 / 4 ** p.damping!)
      mode(out, f * 10, sr, level * bright * bright, t60 / 10 ** p.damping!)
      return finish(out, sr, hold, p, t60)
    },
  },
  xylophone: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [65, 108],
    params: {
      attack: { default: 0.001, min: 0.001, max: 0.01, step: 0.001, unit: 's' },
      decay: { default: 1.25, min: 0.3, max: 3, step: 0.05, unit: 's' },
      release: { default: 0.035, min: 0.01, max: 0.3, step: 0.005, unit: 's' },
      brightness: { default: 0.65, min: 0, max: 0.85, step: 0.01, unit: '' },
      damping: { default: 1, min: 0.5, max: 3, step: 0.1, unit: '' },
      noise: { default: 0.06, min: 0, max: 0.2, step: 0.01, unit: '' },
      level: { default: 0.62, min: 0.1, max: 0.8, step: 0.01, unit: '' },
    },
    seconds,
    render({ f, hold, vel, p, sr, n, rng }) {
      // Dry hard-mallet bar, tuned to the third harmonic rather than the marimba's fourth.
      const out = new Float64Array(n)
      const bright = p.brightness! * (0.4 + 0.6 * vel)
      const level = modalLevel(p)
      mode(out, f, sr, level, p.decay!)
      mode(out, f * 3, sr, level * bright, p.decay! / 3 ** p.damping!)
      mode(out, f * 6, sr, level * bright * bright * 0.5, p.decay! / 6 ** p.damping!)
      tick(out, sr, rng, level * p.noise! * vel, p.attack!)
      return finish(out, sr, hold, p)
    },
  },
  glockenspiel: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [79, 108],
    params: {
      attack: { default: 0.001, min: 0.001, max: 0.01, step: 0.001, unit: 's' },
      decay: { default: 5.5, min: 1, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.3, min: 0.02, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.16, min: 0, max: 0.6, step: 0.01, unit: '' },
      damping: { default: 1.4, min: 0.5, max: 3, step: 0.1, unit: '' },
      noise: { default: 0.04, min: 0, max: 0.15, step: 0.01, unit: '' },
      level: { default: 0.62, min: 0.1, max: 0.75, step: 0.01, unit: '' },
    },
    seconds,
    render({ f, hold, vel, p, sr, n, rng }) {
      // Steel bar with the inharmonic bending modes that give a hard mallet its ping.
      const out = new Float64Array(n)
      const bright = p.brightness! * (0.5 + 0.5 * vel)
      const level = modalLevel(p)
      mode(out, f, sr, level, p.decay!)
      mode(out, f * 2.76, sr, level * bright, p.decay! / 2.76 ** p.damping!)
      mode(out, f * 5.4, sr, level * bright * 0.6, p.decay! / 5.4 ** p.damping!)
      mode(out, f * 8.9, sr, level * bright * 0.3, p.decay! / 8.9 ** p.damping!)
      tick(out, sr, rng, level * p.noise! * vel, p.attack!)
      return finish(out, sr, hold, p)
    },
  },
} satisfies Record<string, Voice>
