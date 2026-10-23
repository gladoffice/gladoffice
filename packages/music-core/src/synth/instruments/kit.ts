// SPDX-License-Identifier: Apache-2.0
/** Drum-kit extras and small percussion (docs/spec/music.md, Instrument families). */
import type { Random } from '../prng'
import { biquad, fadeIn, highpass1, release, type Voice } from './voice'

const TAU = 2 * Math.PI
const T60 = Math.log(1000)

/** A damped mode, using a rotation recurrence and omitting modes above Nyquist. */
function mode(out: Float64Array, sr: number, f: number, amp: number, seconds: number) {
  if (f >= sr / 2) return
  const c = Math.cos((TAU * f) / sr)
  const s = Math.sin((TAU * f) / sr)
  const loss = Math.exp(-T60 / (seconds * sr))
  let re = 1
  let im = 0
  let a = amp
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i]! + a * im
    const next = re * c - im * s
    im = im * c + re * s
    re = next
    a *= loss
  }
}

function noise(n: number, rng: Random) {
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) out[i] = 2 * rng.next() - 1
  return out
}

/** A narrow metal resonance driven by noise, with a zero at DC and Nyquist. */
function metalNoise(out: Float64Array, source: Float64Array, sr: number, f: number, q: number) {
  const w = (TAU * f) / sr
  const r = Math.exp(-w / (2 * q))
  const feedback = 2 * r * Math.cos(w)
  const loss = r * r
  const gain = 0.7 * (1 - r)
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < out.length; i++) {
    const y = gain * (source[i]! - (i >= 2 ? source[i - 2]! : 0)) + feedback * y1 - loss * y2
    out[i] = out[i]! + y
    y2 = y1
    y1 = y
  }
}

/** A grain swells to its peak, then loses 60 dB over its decay. */
function grain(out: Float64Array, sr: number, attack: number, seconds: number) {
  const rise = Math.max(1, Math.round(attack * sr))
  const loss = Math.exp(-T60 / (seconds * sr))
  let a = 1
  const end = Math.min(out.length, rise + Math.ceil(4 * seconds * sr))
  for (let i = 0; i < end; i++) {
    out[i] = out[i]! * (i < rise ? i / rise : a)
    if (i >= rise) a *= loss
  }
  out.fill(0, end)
}

/** Repeated contacts followed by a decaying room or metal tail. */
function rattle(
  out: Float64Array,
  sr: number,
  spread: number,
  strokes: number,
  seconds: number,
  burstLength: number,
  burstGain: number,
  tailGain: number,
) {
  const interval = Math.round(spread * sr)
  const last = (Math.round(strokes) - 1) * interval
  const burstLoss = Math.exp(-T60 / (spread * burstLength * sr))
  const tailLoss = Math.exp(-T60 / (seconds * sr))
  for (let hit = 0; hit < Math.round(strokes) - 1; hit++) {
    let burst = burstGain
    const start = hit * interval
    for (let i = start; i < start + interval; i++) {
      out[i] = out[i]! * burst
      burst *= burstLoss
    }
  }
  let burst = burstGain
  let tail = tailGain
  for (let i = last; i < out.length; i++) {
    out[i] = out[i]! * (burst + tail)
    burst = burst > 1e-12 ? burst * burstLoss : 0
    tail *= tailLoss
  }
}

function finish(out: Float64Array, sr: number, level: number) {
  highpass1(out, 20, sr)
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * level
  fadeIn(out, sr, 0.001)
  // Leave one millisecond of exact silence after the terminal fade.
  release(out, sr, out.length / sr - 0.01, 0.009)
  return out
}

/** Finite odd-harmonic series: square-like metal without aliased discontinuities. */
function square(
  out: Float64Array,
  sr: number,
  f: number,
  amp: number,
  seconds: number,
  count: number,
) {
  const modes = Math.min(count, Math.ceil((sr / (2 * f) - 1) / 2))
  const cw = Math.cos((TAU * f) / sr)
  const sw = Math.sin((TAU * f) / sr)
  const loss = Math.exp(-T60 / (seconds * sr))
  let c = 1
  let s = 0
  let envelope = 1
  for (let i = 0; i < out.length; i++) {
    const twoC = 2 * (c * c - s * s)
    let previous = -s
    let current = s
    let gain = envelope
    let sum = 0
    for (let k = 0; k < modes; k++) {
      sum += (current * gain) / (2 * k + 1)
      const next = twoC * current - previous
      previous = current
      current = next
      gain *= envelope * envelope
    }
    out[i] = out[i]! + amp * sum
    const next = c * cw - s * sw
    s = s * cw + c * sw
    c = next
    envelope *= loss
  }
}

export const KIT = {
  clap: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 1250, min: 700, max: 2500, step: 10, unit: 'Hz' },
      spread: { default: 0.01, min: 0.006, max: 0.025, step: 0.001, unit: 's' },
      decay: { default: 0.24, min: 0.08, max: 0.8, step: 0.01, unit: 's' },
      body: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      resonance: { default: 0.8, min: 0.4, max: 2, step: 0.05, unit: '' },
      stroke: { default: 3, min: 2, max: 5, step: 1, unit: '' },
      level: { default: 1.2, min: 0.1, max: 1.5, step: 0.01, unit: '' },
    },
    seconds: (p) => (p.stroke! - 1) * p.spread! + p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // Separate palms make quick noise bursts; the final burst excites the room tail.
      const out = noise(n, rng)
      biquad(out, 'bandpass', p.tone! * (0.85 + 0.15 * vel), p.resonance!, sr)
      rattle(out, sr, p.spread!, p.stroke!, p.decay!, 0.7, 1, p.body!)
      return finish(out, sr, p.level!)
    },
  },
  shaker: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 6500, min: 3000, max: 10000, step: 100, unit: 'Hz' },
      attack: { default: 0.025, min: 0.005, max: 0.1, step: 0.001, unit: 's' },
      decay: { default: 0.16, min: 0.06, max: 0.5, step: 0.01, unit: 's' },
      resonance: { default: 0.8, min: 0.4, max: 2, step: 0.05, unit: '' },
      level: { default: 0.85, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => p.attack! + p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // The grains gather into a high-frequency swish before falling away.
      const out = noise(n, rng)
      biquad(out, 'bandpass', p.tone! * (0.85 + 0.15 * vel), p.resonance!, sr)
      grain(out, sr, p.attack!, p.decay!)
      return finish(out, sr, p.level!)
    },
  },
  tambourine: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 4300, min: 2500, max: 6500, step: 100, unit: 'Hz' },
      spread: { default: 0.014, min: 0.008, max: 0.04, step: 0.001, unit: 's' },
      decay: { default: 0.75, min: 0.2, max: 2, step: 0.01, unit: 's' },
      resonance: { default: 8, min: 3, max: 20, step: 0.1, unit: '' },
      stroke: { default: 3, min: 2, max: 5, step: 1, unit: '' },
      noise: { default: 0.3, min: 0, max: 0.7, step: 0.01, unit: '' },
      level: { default: 1.2, min: 0.1, max: 1.5, step: 0.01, unit: '' },
    },
    seconds: (p) => (p.stroke! - 1) * p.spread! + p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // Four metal resonances colour a rattling noise excitation from loose zils.
      const source = noise(n, rng)
      const out = new Float64Array(n)
      for (const ratio of [1, 1.32, 1.71, 2.03])
        metalNoise(out, source, sr, p.tone! * ratio, p.resonance!)
      highpass1(source, p.tone!, sr)
      for (let i = 0; i < n; i++) out[i] = out[i]! + source[i]! * p.noise! * vel
      rattle(out, sr, p.spread!, p.stroke!, p.decay!, 2, 0.6, 0.5)
      return finish(out, sr, p.level!)
    },
  },
  toms: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 110, min: 55, max: 260, step: 1, unit: 'Hz' },
      bend: { default: 0.25, min: 0, max: 0.8, step: 0.01, unit: '' },
      decay: { default: 0.75, min: 0.2, max: 2, step: 0.01, unit: 's' },
      body: { default: 0.22, min: 0, max: 0.6, step: 0.01, unit: '' },
      noise: { default: 0.15, min: 0, max: 0.5, step: 0.01, unit: '' },
      attack: { default: 0.002, min: 0.001, max: 0.01, step: 0.001, unit: 's' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // A relaxing membrane fundamental, its 1.59 mode, and a brief stick tap.
      const tapSource = noise(Math.min(n, Math.ceil(p.attack! * 32 * sr)), rng)
      biquad(tapSource, 'bandpass', p.pitch! * 24, 0.7, sr)
      const out = new Float64Array(n)
      const loss = Math.exp(-T60 / (p.decay! * sr))
      const bendLoss = Math.exp(-1 / (p.decay! * 0.06 * sr))
      const tapLoss = Math.exp(-T60 / (p.attack! * 8 * sr))
      let a = 1
      let bend = p.bend!
      let tap = p.noise! * vel
      let phase = 0
      for (let i = 0; i < n; i++) {
        out[i] =
          a * Math.sin(phase) +
          p.body! * a * a * Math.sin(phase * 1.59) +
          (i < tapSource.length ? tapSource[i]! * tap : 0)
        phase += (TAU * p.pitch! * (1 + bend)) / sr
        a *= loss
        bend *= bendLoss
        tap = tap > 1e-12 ? tap * tapLoss : 0
      }
      fadeIn(out, sr, p.attack!)
      return finish(out, sr, p.level!)
    },
  },
  crash: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 210, min: 120, max: 400, step: 1, unit: 'Hz' },
      decay: { default: 2, min: 0.5, max: 5, step: 0.1, unit: 's' },
      attack: { default: 0.012, min: 0.002, max: 0.05, step: 0.001, unit: 's' },
      brightness: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.8, min: 0, max: 1, step: 0.01, unit: '' },
      harmonics: { default: 6, min: 3, max: 8, step: 1, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => p.attack! + p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // A cluster of inharmonic plate modes under a swelling broadband wash.
      const out = new Float64Array(n)
      const ratios = [1, 1.342, 1.823, 2.436, 3.172, 4.197, 4.891, 5.613]
      for (let k = 0; k < Math.round(p.harmonics!); k++)
        mode(out, sr, p.tone! * 6 * ratios[k]!, 0.22 / Math.sqrt(k + 1), p.decay! / (1 + k * 0.2))
      highpass1(out, p.tone! * 5, sr)
      const wash = noise(n, rng)
      highpass1(wash, 1500 + 5000 * p.brightness! * vel, sr)
      grain(wash, sr, p.attack!, p.decay!)
      fadeIn(out, sr, p.attack!)
      for (let i = 0; i < n; i++) out[i] = out[i]! + wash[i]! * p.noise!
      return finish(out, sr, p.level!)
    },
  },
  ride: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 1800, min: 800, max: 3200, step: 10, unit: 'Hz' },
      decay: { default: 1.5, min: 0.4, max: 4, step: 0.1, unit: 's' },
      body: { default: 0.65, min: 0.2, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.22, min: 0, max: 0.6, step: 0.01, unit: '' },
      stroke: { default: 0.3, min: 0, max: 1, step: 0.01, unit: '' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.65, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // A bell ping with progressively shorter upper modes over quiet shimmer.
      const out = new Float64Array(n)
      const ratios = [1, 1.483, 2.117, 2.71]
      for (let k = 0; k < ratios.length; k++)
        mode(out, sr, p.tone! * ratios[k]!, p.body! / (k + 1), p.decay! / (1 + k * 0.25))
      const shimmer = noise(n, rng)
      highpass1(shimmer, p.tone! * (1 + p.brightness! * 2), sr)
      const loss = Math.exp(-T60 / (p.decay! * sr))
      const tickLoss = Math.exp(-T60 / (0.006 * sr))
      let a = p.noise!
      let tick = p.stroke! * vel
      for (let i = 0; i < n; i++) {
        out[i] = out[i]! + shimmer[i]! * (a + tick)
        a *= loss
        tick = tick > 1e-12 ? tick * tickLoss : 0
      }
      return finish(out, sr, p.level!)
    },
  },
  cowbell: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 540, min: 350, max: 800, step: 1, unit: 'Hz' },
      ratio: { default: 1.4815, min: 1.2, max: 1.8, step: 0.0001, unit: '' },
      decay: { default: 0.3, min: 0.1, max: 0.8, step: 0.01, unit: 's' },
      harmonics: { default: 5, min: 2, max: 8, step: 1, unit: '' },
      resonance: { default: 0.7, min: 0.4, max: 2, step: 0.05, unit: '' },
      level: { default: 0.9, min: 0.1, max: 1.2, step: 0.01, unit: '' },
    },
    seconds: (p) => p.decay! + 0.01,
    render({ p, sr, n, vel }) {
      // Two band-limited square-like tones through the hollow bell's broad resonance.
      const out = new Float64Array(n)
      for (const ratio of [1, p.ratio!])
        square(out, sr, p.tone! * ratio, 0.48, p.decay!, Math.round(p.harmonics!))
      biquad(out, 'bandpass', p.tone! * Math.sqrt(p.ratio!) * (0.9 + 0.1 * vel), p.resonance!, sr)
      return finish(out, sr, p.level!)
    },
  },
  woodblock: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 1400, min: 800, max: 2400, step: 10, unit: 'Hz' },
      decay: { default: 0.12, min: 0.04, max: 0.3, step: 0.01, unit: 's' },
      body: { default: 0.35, min: 0, max: 0.6, step: 0.01, unit: '' },
      ratio: { default: 1.47, min: 1.2, max: 2.2, step: 0.01, unit: '' },
      noise: { default: 0.08, min: 0, max: 0.4, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // Two strongly damped wooden cavity modes and a brief mallet click.
      const out = noise(n, rng)
      biquad(out, 'bandpass', p.tone! * 2, 0.7, sr)
      grain(out, sr, 0.001, p.decay! * 0.1)
      for (let i = 0; i < n; i++) out[i] = out[i]! * p.noise! * vel
      mode(out, sr, p.tone!, 0.75, p.decay!)
      mode(out, sr, p.tone! * p.ratio!, p.body!, p.decay! * 0.65)
      return finish(out, sr, p.level!)
    },
  },
  triangle: {
    group: 'percussion',
    author: 'GPT 6 Astra high',
    range: [0, 127],
    drum: true,
    params: {
      tone: { default: 3000, min: 1800, max: 5000, step: 10, unit: 'Hz' },
      decay: { default: 2.8, min: 0.8, max: 6, step: 0.1, unit: 's' },
      body: { default: 0.35, min: 0, max: 0.7, step: 0.01, unit: '' },
      ratio: { default: 1.47, min: 1.3, max: 1.8, step: 0.01, unit: '' },
      stroke: { default: 0.15, min: 0, max: 0.6, step: 0.01, unit: '' },
      level: { default: 0.8, min: 0.1, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p) => p.decay! + 0.01,
    render({ p, sr, n, rng, vel }) {
      // A long high steel mode, inharmonic companions, and a hard beater ping.
      const out = noise(n, rng)
      highpass1(out, p.tone!, sr)
      grain(out, sr, 0.001, 0.006)
      for (let i = 0; i < n; i++) out[i] = out[i]! * p.stroke! * vel
      mode(out, sr, p.tone!, 0.64, p.decay!)
      const ratios = [p.ratio!, p.ratio! ** 2, p.ratio! ** 2 + 0.7]
      for (let k = 0; k < ratios.length; k++)
        mode(out, sr, p.tone! * ratios[k]!, p.body! / (k + 2), p.decay! / (1.3 + k * 0.3))
      return finish(out, sr, p.level!)
    },
  },
} satisfies Record<string, Voice>
