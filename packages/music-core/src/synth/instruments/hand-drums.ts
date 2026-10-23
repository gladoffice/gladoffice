// SPDX-License-Identifier: Apache-2.0
/** Hand drums (docs/spec/music.md, Instrument families). */
import type { Random } from '../prng'
import { biquad, fadeIn, highpass1, release, type Params, type Voice } from './voice'

const MEMBRANE = [1, 1.59, 2.14, 2.3, 2.65, 2.92]
const PANEL = [1, 1.48, 2.42, 3.15]
const T60 = Math.log(1000)

/**
 * Tabla modes, fitted to CC0 Freesound strokes on two tablas (mmiron's tabla bols, pack
 * 8162; subodh3012's dha strokes): the dayan's upper modes sit on harmonics 2-6 of a
 * frequency 12% below its first mode, which is the drum's tuning (Raman found the loaded
 * syahi makes the overtones harmonic; the first mode is tuned sharp of that series). Ratios
 * are to the first mode.
 */
const DAYAN = [1, 1.786, 2.679, 3.598, 4.554, 5.429]
/**
 * Per dayan stroke, each mode's level (dB re the strongest) and T60 (s): the recordings'
 * medians, then moved by a bounded search on the realism score (tools/analyze/score.ts)
 * within the spread of the recordings.
 */
const DAYAN_STROKES = {
  na: { level: [-45, -35, 0, -13, -5.5, -15], t60: [0.7, 2.4, 0.3, 0.2, 0.12, 0.11] },
  tun: { level: [0, -27.5, -23.5, -38.5, -35, -47], t60: [2.3, 1.4, 0.46, 0.29, 0.14, 0.12] },
  dha: { level: [-1.5, -15.5, -3, -6, -10.5, -5], t60: [0.45, 0.8, 0.6, 0.5, 0.4, 0.26] },
}
/**
 * The bayan sounds at 0.326 of the dayan's tuning in the dha recordings, with overtones near
 * 1.85 and 2.9 times its pitch, which falls about 280 cents in the first 0.2 s as the
 * heel's pressure on the head settles. Levels and T60s as for the dayan.
 */
const BAYAN_TO_DAYAN = 0.326
const BAYAN = { ratio: [1, 1.85, 2.9], level: [-3, -13, -10], t60: [1.1, 0.7, 0.3] }

/** A damped mode; pressure relaxes exponentially from a bent frequency to its tuning. */
function addMode(
  out: Float64Array,
  sr: number,
  f: number,
  t60: number,
  level: number,
  bend = 0,
  glide = 0.1,
) {
  const initial = f * 2 ** (bend / 1200)
  if (level === 0 || Math.max(f, initial) >= sr / 2) return
  const n = Math.min(out.length, Math.ceil(t60 * sr))
  const w = (2 * Math.PI * f) / sr
  const loss = Math.exp(-T60 / (t60 * sr))
  let amplitude = level
  if (bend !== 0) {
    const excursion = 2 * Math.PI * (initial - f) * glide
    const pressureLoss = Math.exp(-1 / (glide * sr))
    let pressure = 1
    for (let i = 0; i < n; i++) {
      out[i] = out[i]! + amplitude * Math.sin(w * i + excursion * (1 - pressure))
      amplitude *= loss
      pressure *= pressureLoss
    }
  } else {
    const feedback = 2 * loss * Math.cos(w)
    const lossSquared = loss * loss
    let previous = (-level * Math.sin(w)) / loss
    let current = 0
    for (let i = 0; i < n; i++) {
      out[i] = out[i]! + current
      const next = feedback * current - lossSquared * previous
      previous = current
      current = next
    }
  }
}

/** The higher head modes are quieter and lose energy faster than the fundamental. */
function addHead(
  out: Float64Array,
  sr: number,
  f: number,
  t60: number,
  level: number,
  brightness: number,
  ratios = MEMBRANE,
  bend = 0,
  fundamental = 1,
) {
  const weights = ratios.map((_, k) => (k === 0 ? fundamental : brightness / (1 + 0.6 * k)))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  for (let k = 0; k < ratios.length; k++)
    addMode(
      out,
      sr,
      f * ratios[k]!,
      t60 / (1 + 0.3 * k),
      (level * weights[k]!) / total,
      bend,
      t60 * 0.065,
    )
}

/** A band-passed hand impact or snare-wire burst, with its own short decay. */
function addNoise(
  out: Float64Array,
  sr: number,
  rng: Random,
  level: number,
  t60: number,
  cutoff: number,
) {
  if (level === 0) return
  const burst = new Float64Array(Math.min(out.length, Math.ceil(t60 * sr)))
  const loss = Math.exp(-T60 / (t60 * sr))
  let amplitude = level
  for (let i = 0; i < burst.length; i++) {
    burst[i] = amplitude * (2 * rng.next() - 1)
    amplitude *= loss
  }
  biquad(burst, 'bandpass', cutoff, 0.7, sr)
  for (let i = 0; i < burst.length; i++) out[i] = out[i]! + burst[i]!
}

function finish(out: Float64Array, sr: number, p: Params) {
  highpass1(out, 20, sr)
  fadeIn(out, sr, p.attack!)
  const releaseStart = Math.max(0, out.length - 1 - Math.round(p.release! * sr))
  release(out, sr, releaseStart / sr, p.release!)
  return out
}

export const HAND_DRUMS = {
  /** Congas: MIDI % 12 = 0–3 open tone, 4–7 slap, 8–11 muted. */
  congas: {
    group: 'percussion',
    author: 'GPT 6.1 Sol xhigh',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 180, min: 100, max: 330, step: 1, unit: 'Hz' },
      decay: { default: 1.1, min: 0.3, max: 3, step: 0.05, unit: 's' },
      brightness: { default: 0.55, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.3, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.0015, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.035, min: 0.01, max: 0.15, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const stroke = Math.floor((midi % 12) / 4)
      const slap = stroke === 1
      const muted = stroke === 2
      const t60 = p.decay! * (muted ? 0.16 : slap ? 0.5 : 1)
      // A circular head and a lower shell resonance; the palm damps a muted stroke.
      addHead(
        out,
        sr,
        p.pitch! * (slap ? 1.24 : 1),
        t60,
        0.8 * (slap ? 1 - 0.5 * p.noise! : 1),
        p.brightness! * (slap ? 2 : 0.65) * (0.6 + 0.4 * vel),
      )
      addMode(out, sr, p.pitch! * 0.52, t60 * 0.55, p.body! * (muted ? 0.05 : 0.17))
      addNoise(
        out,
        sr,
        rng,
        p.noise! * (slap ? 0.65 : 0.24) * (0.4 + 0.6 * vel),
        t60 * (slap ? 0.3 : 0.12),
        1500 + 4500 * p.brightness!,
      )
      return finish(out, sr, p)
    },
  },
  /** Bongos: MIDI % 12 = 0–5 hembra (low), 6–11 macho (high). */
  bongos: {
    group: 'percussion',
    author: 'GPT 6.1 Sol xhigh',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 330, min: 200, max: 550, step: 1, unit: 'Hz' },
      decay: { default: 0.7, min: 0.2, max: 2, step: 0.05, unit: 's' },
      brightness: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.2, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.3, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.001, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.025, min: 0.01, max: 0.1, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const high = midi % 12 >= 6
      const f = p.pitch! * (high ? 1 : 0.68)
      const t60 = p.decay! * (high ? 0.78 : 1)
      // Two small circular heads, with a short fingertip transient on the tighter macho.
      addHead(out, sr, f, t60, 0.85, p.brightness! * (0.6 + 0.4 * vel))
      addMode(out, sr, f * 0.61, t60 * 0.45, p.body! * 0.15)
      addNoise(out, sr, rng, p.noise! * (0.2 + 0.25 * vel), t60 * 0.12, f * (5 + p.brightness! * 5))
      return finish(out, sr, p)
    },
  },
  /** Djembe: MIDI % 12 = 0–3 bass, 4–7 tone, 8–11 slap. */
  djembe: {
    group: 'percussion',
    author: 'GPT 6.1 Sol xhigh',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 170, min: 100, max: 280, step: 1, unit: 'Hz' },
      decay: { default: 1.3, min: 0.3, max: 3, step: 0.05, unit: 's' },
      brightness: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.002, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.04, min: 0.01, max: 0.15, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const stroke = Math.floor((midi % 12) / 4)
      const bass = stroke === 0
      const slap = stroke === 2
      const f = p.pitch! * (bass ? 0.47 : slap ? 1.55 : 1)
      const t60 = p.decay! * (bass ? 1 : slap ? 0.3 : 0.7)
      // A goblet's low air resonance under a head excited at the centre or rim.
      addHead(
        out,
        sr,
        f,
        t60,
        0.76 * (slap ? 1 - 0.5 * p.noise! : 1),
        p.brightness! * (bass ? 0.12 : slap ? 2 : 0.8) * (0.6 + 0.4 * vel),
      )
      addMode(out, sr, p.pitch! * 0.43, t60 * 0.7, p.body! * (bass ? 0.22 : slap ? 0.025 : 0.1))
      addNoise(
        out,
        sr,
        rng,
        p.noise! * (bass ? 0.08 : slap ? 0.65 : 0.3) * (0.3 + 0.7 * vel),
        t60 * (slap ? 0.45 : 0.15),
        1800 + 5000 * p.brightness!,
      )
      return finish(out, sr, p)
    },
  },
  /** Cajon: MIDI % 12 = 0–5 bass, 6–11 slap with snare wires. */
  cajon: {
    group: 'percussion',
    author: 'GPT 6.1 Sol xhigh',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 90, min: 55, max: 160, step: 1, unit: 'Hz' },
      decay: { default: 0.9, min: 0.25, max: 2, step: 0.05, unit: 's' },
      brightness: { default: 0.55, min: 0, max: 1, step: 0.01, unit: '' },
      buzz: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.0015, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.03, min: 0.01, max: 0.15, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const slap = midi % 12 >= 6
      const t60 = p.decay! * (slap ? 0.42 : 1)
      // Rectangular front-panel modes, a box resonance and a noisy snare-wire tail.
      addHead(
        out,
        sr,
        p.pitch! * (slap ? 2.6 : 1),
        t60,
        slap ? 0.57 * (1 - 0.5 * p.buzz!) : 0.73,
        p.brightness! * (0.6 + 0.4 * vel),
        PANEL,
      )
      addMode(out, sr, p.pitch! * 0.73, p.decay! * 0.65, p.body! * (slap ? 0.07 : 0.22))
      if (slap)
        addNoise(
          out,
          sr,
          rng,
          p.buzz! * (0.3 + 0.4 * vel),
          p.decay! * 0.55,
          2000 + 4500 * p.brightness!,
        )
      return finish(out, sr, p)
    },
  },
  /** Tabla: MIDI % 12 = 0–1 na, 2–3 tin, 4 ge, 5 ke (dry), 6–11 dha (both). */
  tabla: {
    group: 'percussion',
    author: 'Claude Opus 5.5',
    source:
      'Freesound CC0 recordings: tabla bols by mmiron (pack 8162), dha strokes by subodh3012, na by Ninad_P',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 305, min: 160, max: 400, step: 1, unit: 'Hz' },
      decay: { default: 2.8, min: 0.4, max: 3, step: 0.05, unit: 's' },
      brightness: { default: 0.7, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      bend: { default: 280, min: -600, max: 600, step: 10, unit: 'cents' },
      attack: { default: 0.0015, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.04, min: 0.01, max: 0.15, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const stroke = midi % 12
      const both = stroke >= 6
      const dayan = stroke < 4 || both
      const dry = stroke === 5
      // the T60s were fitted at decay 2.3 s; the score preferred them 20% longer (the default)
      const stretch = p.decay! / 2.3
      // brightness and velocity lift the upper modes
      const lift = ((0.5 + p.brightness!) * (0.6 + 0.4 * vel)) / (1.2 * 0.84)
      // both drums at once share the headroom
      const gain = both ? 0.17 : 0.27
      if (dayan) {
        const { level, t60 } = DAYAN_STROKES[stroke < 2 ? 'na' : both ? 'dha' : 'tun']
        DAYAN.forEach((ratio, k) =>
          addMode(
            out,
            sr,
            p.pitch! * ratio,
            t60[k]! * stretch,
            gain * 10 ** (level[k]! / 20) * lift ** (k / 2),
          ),
        )
      }
      if (!dayan || both)
        BAYAN.ratio.forEach((ratio, k) =>
          addMode(
            out,
            sr,
            p.pitch! * BAYAN_TO_DAYAN * ratio,
            BAYAN.t60[k]! * stretch * (dry ? 0.075 : 1),
            (both ? 0.33 : 0.6) * 10 ** (BAYAN.level[k]! / 20) * lift ** (k / 2),
            dry ? 0 : p.bend!,
            0.08,
          ),
        )
      addNoise(
        out,
        sr,
        rng,
        p.noise! * (dry ? 1.28 : dayan ? 0.42 : 0.26) * (0.3 + 0.7 * vel),
        dry ? 0.05 : 0.11,
        dry ? 500 + 600 * p.brightness! : (dayan ? 2200 : 700) + 3000 * p.brightness!,
      )
      return finish(out, sr, p)
    },
  },
} satisfies Record<string, Voice>
