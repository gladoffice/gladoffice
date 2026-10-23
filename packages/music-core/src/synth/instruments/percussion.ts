// SPDX-License-Identifier: Apache-2.0
/** Taiko, timpani, gong and steelpan (docs/spec/music.md, Instrument families). */
import type { Random } from '../prng'
import { biquad, decay, fadeIn, highpass1, lowpass1, release, type Voice } from './voice'

/** A damped membrane or metal mode, using a two-sample resonator recurrence. */
function mode(
  out: Float64Array,
  f: number,
  sr: number,
  amplitude: number,
  t60: number,
  envelope?: Float64Array,
) {
  if (f >= sr / 2 || amplitude === 0) return
  const w = (2 * Math.PI * f) / sr
  const loss = Math.exp(-Math.log(1000) / (t60 * sr))
  const feedback = 2 * Math.cos(w) * loss
  const lossSquared = loss * loss
  let previous = (-amplitude * Math.sin(w)) / loss
  let current = 0
  const attackEnd = envelope?.length ?? 0
  let i = 0
  for (; i < attackEnd; i++) {
    out[i] = out[i]! + envelope![i]! * current
    const next = feedback * current - lossSquared * previous
    previous = current
    current = next
  }
  for (; i < out.length; i++) {
    out[i] = out[i]! + current
    const next = feedback * current - lossSquared * previous
    previous = current
    current = next
  }
}

/** Modes share their squared exponential rise; it reaches unity at machine precision. */
function bloom(n: number, sr: number, seconds: number) {
  const out = new Float64Array(Math.min(n, Math.ceil(36 * seconds * sr)))
  const rate = Math.exp(-1 / (seconds * sr))
  let up = 1
  for (let i = 0; i < out.length; i++) {
    out[i] = (1 - up) ** 2
    up *= rate
  }
  return out
}

/** A seeded comb resonator supplies many metal modes at once, with a fixed T60. */
function metal(out: Float64Array, f: number, sr: number, t60: number, rng: Random) {
  const line = new Float64Array(Math.round(sr / f))
  for (let i = 0; i < line.length; i++) line[i] = 2 * rng.next() - 1
  const loss = Math.exp((-Math.log(1000) * line.length) / (t60 * sr))
  let pos = 0
  for (let i = 0; i < out.length; i++) {
    const value = line[pos]!
    out[i] = out[i]! + value
    line[pos] = value * loss
    if (++pos === line.length) pos = 0
  }
}

/** A filtered, short noise burst models the stick or mallet contacting the surface. */
function strike(
  out: Float64Array,
  sr: number,
  rng: Random,
  amplitude: number,
  cutoff: number,
  t60: number,
) {
  const noise = new Float64Array(Math.min(out.length, Math.ceil(t60 * sr)))
  for (let i = 0; i < noise.length; i++) noise[i] = 2 * rng.next() - 1
  lowpass1(noise, cutoff, sr)
  decay(noise, sr, Math.log(1000) / t60)
  for (let i = 0; i < noise.length; i++) out[i] = out[i]! + amplitude * noise[i]!
}

function gain(out: Float64Array, level: number) {
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * level
}

export const PERCUSSION = {
  taiko: {
    group: 'percussion',
    author: 'GPT 6 Astra xhigh',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 65, min: 50, max: 80, step: 1, unit: 'Hz' },
      decay: { default: 3.8, min: 1, max: 7.5, step: 0.1, unit: 's' },
      brightness: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.25, min: 0, max: 0.6, step: 0.01, unit: '' },
      body: { default: 0.2, min: 0, max: 0.5, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
      release: { default: 0.12, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ p, vel, sr, n, rng }) {
      const out = new Float64Array(n)
      // A deep membrane, its weaker circular modes, skin slap and three room reflections.
      mode(out, p.pitch!, sr, 1, p.decay!)
      let weight = 1 + p.noise!
      for (const ratio of [1.593, 2.136, 2.917]) {
        const amplitude = p.body! / ratio
        mode(out, p.pitch! * ratio, sr, amplitude, p.decay! / ratio)
        weight += amplitude
      }
      strike(out, sr, rng, p.noise! * vel, p.pitch! * (4 + 40 * p.brightness!), p.decay! / 32)
      const direct = out.slice()
      let roomWeight = 1
      for (const spacing of [2, 3, 5]) {
        const delay = Math.round((spacing * sr) / p.pitch!)
        const amplitude = p.body! / spacing
        for (let i = delay; i < n; i++) out[i] = out[i]! + amplitude * direct[i - delay]!
        roomWeight += amplitude
      }
      gain(out, p.level! / (weight * roomWeight))
      highpass1(out, 20, sr)
      fadeIn(out, sr, 0.002)
      release(out, sr, p.decay!, p.release!)
      return out
    },
  },
  timpani: {
    group: 'percussion',
    author: 'GPT 6 Astra xhigh',
    range: [40, 60],
    params: {
      attack: { default: 0.004, min: 0.001, max: 0.02, step: 0.001, unit: 's' },
      decay: { default: 4.8, min: 1, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.15, min: 0.03, max: 0.6, step: 0.01, unit: 's' },
      brightness: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.12, min: 0, max: 0.25, step: 0.01, unit: '' },
      noise: { default: 0.1, min: 0, max: 0.4, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render({ f, hold, p, vel, sr, n, rng }) {
      const out = new Float64Array(n)
      // The principal dominates: quiet half-integer modes colour the kettle without an octave drop.
      let weight = p.noise!
      for (const ratio of [1, 1.5, 2, 2.5, 3]) {
        const amplitude =
          ratio === 1
            ? 1
            : (Number.isInteger(ratio) ? (p.brightness! * (1 + vel)) / 2 : p.body!) / ratio
        mode(out, f * ratio, sr, amplitude, p.decay! / Math.sqrt(ratio))
        weight += amplitude
      }
      strike(out, sr, rng, p.noise! * vel, f * (2 + 8 * p.brightness!), p.attack! * 12)
      gain(out, p.level! / weight)
      highpass1(out, 20, sr)
      fadeIn(out, sr, p.attack!)
      release(out, sr, Math.min(hold, p.decay!), p.release!)
      return out
    },
  },
  gong: {
    group: 'percussion',
    author: 'GPT 6 Astra xhigh',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 85, min: 50, max: 150, step: 1, unit: 'Hz' },
      decay: { default: 8, min: 3, max: 8.5, step: 0.1, unit: 's' },
      attack: { default: 0.4, min: 0.15, max: 1, step: 0.01, unit: 's' },
      brightness: { default: 0.65, min: 0.1, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.12, min: 0, max: 0.4, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
      release: { default: 0.4, min: 0.1, max: 0.5, step: 0.01, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ p, vel, sr, n, rng }) {
      const out = new Float64Array(n)
      // Low plate modes and four inharmonically spaced combs bloom into a dense metal shimmer.
      const mallet = bloom(n, sr, p.attack! / 40)
      const shimmer = bloom(n, sr, p.attack!)
      const ring = new Float64Array(n)
      const brightness = (p.brightness! * (1 + vel)) / 2
      let weight = p.noise! + brightness
      for (const ratio of [1, 1.43, 1.98, 2.62, 3.77, 4.91]) {
        const amplitude = 1 / ratio
        mode(out, p.pitch! * ratio, sr, amplitude, p.decay!, mallet)
        weight += amplitude
      }
      const spacings = [3.17, 4.73, 6.89, 8.37]
      for (const ratio of spacings) metal(ring, p.pitch! * ratio, sr, p.decay!, rng)
      biquad(ring, 'highpass', p.pitch! * 24, Math.SQRT1_2, sr)
      lowpass1(ring, p.pitch! * (40 + 80 * p.brightness!), sr)
      for (let i = 0; i < n; i++)
        out[i] = out[i]! + (ring[i]! * brightness * (shimmer[i] ?? 1)) / spacings.length
      strike(out, sr, rng, p.noise! * vel, p.pitch! * 4, p.attack!)
      gain(out, p.level! / weight)
      highpass1(out, 20, sr)
      fadeIn(out, sr, 0.003)
      release(out, sr, p.decay!, p.release!)
      return out
    },
  },
  steelpan: {
    group: 'percussion',
    author: 'GPT 6 Astra xhigh',
    range: [60, 89],
    params: {
      attack: { default: 0.003, min: 0.001, max: 0.02, step: 0.001, unit: 's' },
      decay: { default: 3, min: 0.5, max: 6, step: 0.1, unit: 's' },
      release: { default: 0.12, min: 0.02, max: 0.6, step: 0.01, unit: 's' },
      brightness: { default: 0.7, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.16, min: 0, max: 0.5, step: 0.01, unit: '' },
      noise: { default: 0.08, min: 0, max: 0.3, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render({ f, hold, p, vel, sr, n, rng }) {
      const out = new Float64Array(n)
      // Tuned octave and twelfth modes with a faint, short flexural ring and a soft-stick tap.
      let weight = p.noise!
      for (const ratio of [1, 2, 3, 4.8]) {
        const amplitude =
          ratio === 1
            ? 1
            : ratio === 4.8
              ? p.body! / ratio
              : (p.brightness! * (1 + vel)) / (2 * Math.sqrt(ratio))
        mode(out, f * ratio, sr, amplitude, p.decay! / Math.sqrt(ratio))
        weight += amplitude
      }
      strike(out, sr, rng, p.noise! * vel, f * (1 + p.brightness!), p.attack! * 12)
      gain(out, p.level! / weight)
      highpass1(out, 20, sr)
      fadeIn(out, sr, p.attack!)
      release(out, sr, Math.min(hold, p.decay!), p.release!)
      return out
    },
  },
} satisfies Record<string, Voice>
