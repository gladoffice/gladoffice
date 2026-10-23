// SPDX-License-Identifier: Apache-2.0
/** Flutes: concert flute and the bamboo flutes (docs/spec/music.md, Instrument families). */
import { biquad, fadeIn, highpass1, release, type Voice, type VoiceInput } from './voice'

/** An edge tone with pitch-centred turbulence and a brighter stream of breath. */
function airColumn(v: VoiceInput, harmonics: number[], vibratoDelay: number, chiff = 0) {
  const { f, hold, vel, p, sr, n, rng } = v
  const out = new Float64Array(n)
  const air = new Float64Array(n)
  for (let i = 0; i < n; i++) air[i] = 2 * rng.next() - 1
  const hiss = air.slice()
  biquad(air, 'bandpass', f, Math.SQRT1_2, sr)
  biquad(hiss, 'highpass', 2 * f, Math.SQRT1_2, sr)
  biquad(hiss, 'lowpass', f * (4 + 8 * p.brightness!), Math.SQRT1_2, sr)

  // Leave room for the vibrato excursion when excluding harmonics above Nyquist.
  const excursion = 2 ** (p.vibratoDepth! / 1200)
  const count = Math.min(harmonics.length, Math.ceil(sr / (2 * f * excursion)) - 1)
  const level = 0.45 / Math.sqrt(harmonics.slice(0, count).reduce((sum, a) => sum + a * a, 0))
  const w = (2 * Math.PI * f) / sr
  const cw = Math.cos(w)
  const sw = Math.sin(w)
  const vw = (2 * Math.PI * p.vibratoRate!) / sr
  const vc = Math.cos(vw)
  const vs = Math.sin(vw)
  const attackSamples = p.attack! * sr
  const delaySamples = vibratoDelay * sr
  const vibratoRamp = p.vibratoRate! / sr
  const vibratoAmount = (Math.LN2 * p.vibratoDepth!) / 1200
  const chiffDecay = Math.exp(-1 / attackSamples)
  const breath = p.breath! * (0.5 + 0.5 * vel)
  const brightness = p.brightness!
  // Pitch-scaled filters admit more noise in higher octaves; compensate their bandwidth.
  const airLevel = Math.sqrt(220 / f) / (1 + brightness)
  let transient = chiff * (0.5 + 0.5 * vel)
  let c = 1
  let s = 0
  let vibratoC = 1
  let vibratoS = 0
  for (let i = 0; i < n; i++) {
    // Clenshaw's recurrence sums the sine harmonics with one multiply per partial.
    const twoC = 2 * c
    let next = 0
    let afterNext = 0
    for (let k = count - 1; k >= 0; k--) {
      const current = harmonics[k]! + twoC * next - afterNext
      afterNext = next
      next = current
    }
    const tone = s * next
    const attack = Math.min(1, i / attackSamples)
    const toneEnvelope = attack * attack * (3 - 2 * attack)
    const turbulence = (1 - brightness / 2) * air[i]! + brightness * hiss[i]!
    out[i] =
      level * tone * toneEnvelope +
      airLevel * Math.sqrt(attack) * (breath * turbulence + transient * hiss[i]!)
    transient *= chiffDecay

    let stepC = cw
    let stepS = sw
    if (i > delaySamples && vibratoAmount > 0) {
      const depth = Math.min(1, (i - delaySamples) * vibratoRamp)
      // At 40 cents the cubic exponential is accurate to better than 0.001 cent.
      // Its small angular correction uses a rotation, avoiding per-sample trig.
      const bend = vibratoAmount * depth * vibratoS
      const shift = w * bend * (1 + bend * (0.5 + bend / 6))
      const shift2 = shift * shift
      const shiftS = shift * (1 - shift2 / 6)
      const shiftC = 1 - shift2 / 2 + (shift2 * shift2) / 24
      stepC = cw * shiftC - sw * shiftS
      stepS = sw * shiftC + cw * shiftS
    }
    const nc = c * stepC - s * stepS
    s = s * stepC + c * stepS
    c = nc
    const nextVibratoC = vibratoC * vc - vibratoS * vs
    vibratoS = vibratoS * vc + vibratoC * vs
    vibratoC = nextVibratoC
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.002)
  release(out, sr, hold, p.release!)
  return out
}

export const FLUTES = {
  flute: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [60, 96],
    params: {
      attack: { default: 0.045, min: 0.005, max: 0.5, step: 0.005, unit: 's' },
      release: { default: 0.16, min: 0.03, max: 1.5, step: 0.01, unit: 's' },
      brightness: { default: 0.22, min: 0, max: 1, step: 0.01, unit: '' },
      breath: { default: 0.12, min: 0, max: 1, step: 0.01, unit: '' },
      chiff: { default: 0.18, min: 0, max: 1, step: 0.01, unit: '' },
      vibratoDepth: { default: 9, min: 0, max: 40, step: 1, unit: 'cents' },
      vibratoRate: { default: 5, min: 1, max: 8, step: 0.1, unit: 'Hz' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      const b = v.p.brightness! * (0.5 + 0.5 * v.vel)
      // The flute's weak second and third partials follow a soft tongued onset.
      // Vibrato waits for the attack plus one breath cycle, then grows for a cycle.
      return airColumn(v, [1, 0.22 * b, 0.16 * b], v.p.attack! + 1 / v.p.vibratoRate!, v.p.chiff!)
    },
  },
  dizi: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [67, 96],
    params: {
      attack: { default: 0.02, min: 0.005, max: 0.5, step: 0.005, unit: 's' },
      release: { default: 0.1, min: 0.03, max: 1.5, step: 0.01, unit: 's' },
      brightness: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      breath: { default: 0.16, min: 0, max: 1, step: 0.01, unit: '' },
      buzz: { default: 0.75, min: 0, max: 1, step: 0.01, unit: '' },
      vibratoDepth: { default: 8, min: 0, max: 40, step: 1, unit: 'cents' },
      vibratoRate: { default: 5.5, min: 1, max: 8, step: 0.1, unit: 'Hz' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      const b = v.p.brightness! * (0.5 + 0.5 * v.vel)
      const buzz = b * v.p.buzz!
      // The dimo membrane adds strong odd partials without waveshaping aliases.
      return airColumn(
        v,
        [
          1,
          0.15 * b,
          0.1 * b + 0.6 * buzz,
          0.08 * b,
          0.38 * buzz,
          0.04 * b,
          0.24 * buzz,
          0.02 * b,
          0.16 * buzz,
        ],
        v.p.attack! + 1 / v.p.vibratoRate!,
      )
    },
  },
  shakuhachi: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [55, 84],
    params: {
      attack: { default: 0.14, min: 0.005, max: 0.5, step: 0.005, unit: 's' },
      release: { default: 0.3, min: 0.03, max: 1.5, step: 0.01, unit: 's' },
      brightness: { default: 0.18, min: 0, max: 1, step: 0.01, unit: '' },
      breath: { default: 0.7, min: 0, max: 1, step: 0.01, unit: '' },
      vibratoDepth: { default: 18, min: 0, max: 40, step: 1, unit: 'cents' },
      vibratoRate: { default: 3.2, min: 1, max: 8, step: 0.1, unit: 'Hz' },
      vibratoDelay: { default: 0.35, min: 0, max: 2, step: 0.01, unit: 's' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      const b = v.p.brightness! * (0.5 + 0.5 * v.vel)
      // A dark bamboo bore emerges from an airy attack with slow pitch vibrato.
      return airColumn(v, [1, 0.12 * b, 0.42 * b, 0.03 * b, 0.12 * b], v.p.vibratoDelay!)
    },
  },
  quena: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [55, 88],
    params: {
      attack: { default: 0.055, min: 0.005, max: 0.5, step: 0.005, unit: 's' },
      release: { default: 0.18, min: 0.03, max: 1.5, step: 0.01, unit: 's' },
      brightness: { default: 0.55, min: 0, max: 1, step: 0.01, unit: '' },
      breath: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
      vibratoDepth: { default: 12, min: 0, max: 40, step: 1, unit: 'cents' },
      vibratoRate: { default: 4.5, min: 1, max: 8, step: 0.1, unit: 'Hz' },
      vibratoDelay: { default: 0.2, min: 0, max: 2, step: 0.01, unit: 's' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      // The notched jet gains upper harmonics as the player overblows the register.
      const register = 0.2 + (0.8 * (v.midi - 55)) / (88 - 55)
      const b = v.p.brightness! * register * (0.5 + 0.5 * v.vel)
      return airColumn(v, [1, b, b / 2, b / 4, b / 8], v.p.vibratoDelay!)
    },
  },
  ney: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [55, 84],
    params: {
      attack: { default: 0.1, min: 0.005, max: 0.5, step: 0.005, unit: 's' },
      release: { default: 0.28, min: 0.03, max: 1.5, step: 0.01, unit: 's' },
      brightness: { default: 0.22, min: 0, max: 1, step: 0.01, unit: '' },
      breath: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      vibratoDepth: { default: 16, min: 0, max: 40, step: 1, unit: 'cents' },
      vibratoRate: { default: 3.7, min: 1, max: 8, step: 0.1, unit: 'Hz' },
      vibratoDelay: { default: 0.25, min: 0, max: 2, step: 0.01, unit: 's' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      const b = v.p.brightness! * (0.5 + 0.5 * v.vel)
      // Weak even partials leave a hollow reed-flute core under the breath.
      return airColumn(
        v,
        [1, 0.04 * b, 0.85 * b, 0.02 * b, 0.3 * b, 0.01 * b, 0.12 * b],
        v.p.vibratoDelay!,
      )
    },
  },
} satisfies Record<string, Voice>
