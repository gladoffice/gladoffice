// SPDX-License-Identifier: Apache-2.0
/** Synthesizers (docs/spec/music.md, Instrument families). */
import { biquad, decay, fadeIn, highpass1, lowpass1, release, type Voice } from './voice'

/** PolyBLEP removes the saw's discontinuity over one sample on either side. */
function saw(phase: number, step: number): number {
  let correction = 0
  if (phase < step) {
    const x = phase / step
    correction = 2 * x - x * x - 1
  } else if (phase > 1 - step) {
    const x = (phase - 1) / step
    correction = x * x + 2 * x + 1
  }
  return 2 * phase - 1 - correction
}

/** An RBJ lowpass whose cutoff falls exponentially from four times its sustain value. */
function filterEnvelope(
  out: Float64Array,
  cutoff: number,
  q: number,
  seconds: number,
  vel: number,
  sr: number,
) {
  let envelope = 3 * vel
  const fall = Math.exp(-1 / (seconds * sr))
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < out.length; i++) {
    const w = (2 * Math.PI * Math.min(cutoff * (1 + envelope), sr * 0.45)) / sr
    const c = Math.cos(w)
    const a = Math.sin(w) / (2 * q)
    const b = (1 - c) / 2
    const x = out[i]!
    const y = (b * (x + 2 * x1 + x2) + 2 * c * y1 - (1 - a) * y2) / (1 + a)
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    out[i] = y
    envelope *= fall
  }
}

export const SYNTHS = {
  sawLead: {
    group: 'synth',
    author: 'GPT 6 Astra high',
    range: [36, 96],
    params: {
      cutoff: { default: 2600, min: 200, max: 10000, step: 10, unit: 'Hz' },
      resonance: { default: 0.8, min: 0.5, max: 1.5, step: 0.01, unit: '' },
      decay: { default: 0.22, min: 0.02, max: 2, step: 0.01, unit: 's' },
      attack: { default: 0.008, min: 0.002, max: 0.5, step: 0.001, unit: 's' },
      release: { default: 0.14, min: 0.05, max: 1.5, step: 0.01, unit: 's' },
      vibratoDepth: { default: 5, min: 0, max: 30, step: 1, unit: 'cents' },
      vibratoRate: { default: 5, min: 1, max: 9, step: 0.1, unit: 'Hz' },
    },
    seconds: (p, hold) => hold + p.release!,
    render({ f, hold, vel, p, sr, n }) {
      const out = new Float64Array(n)
      let phase = 0.5
      const vibrato = (2 * Math.PI * p.vibratoRate!) / sr
      for (let i = 0; i < n; i++) {
        const step = (f / sr) * 2 ** ((p.vibratoDepth! / 1200) * Math.sin(vibrato * i))
        out[i] = 0.62 * saw(phase, step)
        phase += step
        if (phase >= 1) phase -= 1
      }
      filterEnvelope(out, p.cutoff!, p.resonance!, p.decay!, vel, sr)
      highpass1(out, 20, sr)
      fadeIn(out, sr, p.attack!)
      release(out, sr, hold, p.release!)
      return out
    },
  },
  supersaw: {
    group: 'synth',
    author: 'GPT 6 Astra high',
    range: [36, 96],
    params: {
      voices: { default: 7, min: 1, max: 7, step: 1, unit: '' },
      detune: { default: 18, min: 0, max: 40, step: 1, unit: 'cents' },
      cutoff: { default: 6500, min: 500, max: 12000, step: 10, unit: 'Hz' },
      body: { default: 45, min: 20, max: 150, step: 1, unit: 'Hz' },
      attack: { default: 0.025, min: 0.002, max: 1, step: 0.001, unit: 's' },
      release: { default: 0.25, min: 0.05, max: 2, step: 0.01, unit: 's' },
      level: { default: 0.85, min: 0.2, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => hold + p.release!,
    render({ f, hold, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const voices = Math.round(p.voices!)
      for (let v = 0; v < voices; v++) {
        const offset = voices === 1 ? 0 : (2 * v) / (voices - 1) - 1
        const step = (f / sr) * 2 ** ((p.detune! * offset) / 1200)
        let phase = rng.next()
        for (let i = 0; i < n; i++) {
          out[i] = out[i]! + (p.level! / voices) * saw(phase, step)
          phase += step
          if (phase >= 1) phase -= 1
        }
      }
      biquad(out, 'lowpass', p.cutoff!, Math.SQRT1_2, sr)
      highpass1(out, p.body!, sr)
      fadeIn(out, sr, p.attack!)
      release(out, sr, hold, p.release!)
      return out
    },
  },
  sub808: {
    group: 'synth',
    author: 'GPT 6 Astra high',
    range: [24, 60],
    params: {
      glide: { default: 12, min: 0, max: 24, step: 1, unit: '' },
      glideTime: { default: 0.035, min: 0.005, max: 0.2, step: 0.005, unit: 's' },
      decay: { default: 3.5, min: 0.5, max: 8, step: 0.1, unit: 's' },
      drive: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.003, min: 0.001, max: 0.03, step: 0.001, unit: 's' },
      release: { default: 0.12, min: 0.05, max: 1, step: 0.01, unit: 's' },
      level: { default: 0.75, min: 0.2, max: 0.9, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render({ f, hold, vel, p, sr, n }) {
      const out = new Float64Array(n)
      let phase = 0
      let glide = p.glide!
      const fall = Math.exp(-1 / (p.glideTime! * sr))
      const drive = p.drive! * vel
      for (let i = 0; i < n; i++) {
        const s = Math.sin(phase)
        // Cubic saturation adds only a third harmonic, below Nyquist across this range.
        out[i] = (p.level! * (s - (drive * s * s * s) / 3)) / (1 - drive / 3)
        phase += (2 * Math.PI * f * 2 ** (glide / 12)) / sr
        if (phase >= 2 * Math.PI) phase -= 2 * Math.PI
        glide *= fall
      }
      decay(out, sr, Math.log(1000) / p.decay!)
      highpass1(out, 20, sr)
      fadeIn(out, sr, p.attack!)
      release(out, sr, Math.min(hold, p.decay!), p.release!)
      return out
    },
  },
  fmBass: {
    group: 'synth',
    author: 'GPT 6 Astra high',
    range: [24, 60],
    params: {
      ratio: { default: 2, min: 1, max: 6, step: 1, unit: '' },
      index: { default: 2.2, min: 0, max: 5, step: 0.1, unit: '' },
      damping: { default: 0.12, min: 0.02, max: 0.8, step: 0.01, unit: 's' },
      decay: { default: 2.2, min: 0.4, max: 7, step: 0.1, unit: 's' },
      attack: { default: 0.003, min: 0.001, max: 0.03, step: 0.001, unit: 's' },
      release: { default: 0.12, min: 0.05, max: 1, step: 0.01, unit: 's' },
      level: { default: 0.72, min: 0.2, max: 0.9, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render({ f, hold, vel, p, sr, n }) {
      const out = new Float64Array(n)
      const step = (2 * Math.PI * f) / sr
      let index = p.index! * vel
      const fall = Math.exp(-1 / (p.damping! * sr))
      // Integer ratios keep a harmonic bass; the index envelope removes the initial bark.
      for (let i = 0; i < n; i++) {
        const phase = step * i
        out[i] = p.level! * Math.sin(phase + index * Math.sin(p.ratio! * phase))
        index *= fall
      }
      decay(out, sr, Math.log(1000) / p.decay!)
      highpass1(out, 20, sr)
      fadeIn(out, sr, p.attack!)
      release(out, sr, Math.min(hold, p.decay!), p.release!)
      return out
    },
  },
  choir: {
    group: 'synth',
    author: 'GPT 6 Astra high',
    // a choir's standard range: the basses down to E2 (classical imports, 2026-12-11)
    range: [40, 84],
    params: {
      attack: { default: 0.22, min: 0.02, max: 1.5, step: 0.01, unit: 's' },
      release: { default: 0.45, min: 0.08, max: 2, step: 0.01, unit: 's' },
      detune: { default: 6, min: 0, max: 15, step: 1, unit: 'cents' },
      vibratoDepth: { default: 7, min: 0, max: 30, step: 1, unit: 'cents' },
      vibratoRate: { default: 5.2, min: 2, max: 8, step: 0.1, unit: 'Hz' },
      breath: { default: 0.025, min: 0, max: 0.15, step: 0.005, unit: '' },
      tone: { default: 1, min: 0.75, max: 1.4, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => hold + p.release!,
    render({ f, hold, p, sr, n, rng }) {
      const out = new Float64Array(n)
      // Three softened glottal saw pulses through adult ah vowel resonances.
      for (let v = -1; v <= 1; v++) {
        let phase = 0.5 + rng.next() * 0.03
        const base = (f / sr) * 2 ** ((p.detune! * v) / 1200)
        const vibrato = (2 * Math.PI * p.vibratoRate!) / sr
        const depth = (Math.LN2 * p.vibratoDepth!) / 1200
        const cw = Math.cos(vibrato)
        const sw = Math.sin(vibrato)
        let c = Math.cos(v)
        let s = Math.sin(v)
        for (let i = 0; i < n; i++) {
          // First-order cents conversion differs by less than 0.3 cent at maximum depth.
          const step = base * (1 + depth * s)
          out[i] = out[i]! + saw(phase, step) / 3
          phase += step
          if (phase >= 1) phase -= 1
          const next = c * cw - s * sw
          s = s * cw + c * sw
          c = next
        }
      }
      for (let i = 0; i < n; i++) out[i] = out[i]! + p.breath! * (2 * rng.next() - 1)
      lowpass1(out, 2600 * p.tone!, sr)
      biquad(out, 'peak', 700 * p.tone!, 3, sr, 16)
      biquad(out, 'peak', 1220 * p.tone!, 4, sr, 16)
      biquad(out, 'peak', 2600 * p.tone!, 8, sr, 8)
      for (let i = 0; i < n; i++) out[i] = out[i]! * 0.26
      highpass1(out, 20, sr)
      fadeIn(out, sr, p.attack!)
      release(out, sr, hold, p.release!)
      return out
    },
  },
} satisfies Record<string, Voice>
