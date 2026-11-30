// SPDX-License-Identifier: Apache-2.0
/** Hand drums (docs/spec/music.md, Instrument families). */
import type { Random } from '../prng'
import { bandModel, bandTable, modeList, renderBands } from './bands'
import { biquad, fadeIn, highpass1, release, type Params, type Voice } from './voice'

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
  ratios: number[],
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

/** A fitted mode: frequency ratio to the drum's pitch, level (dB re the strongest), T60 (s). */
type Mode = readonly [ratio: number, db: number, t60: number]

/**
 * Fitted modes whose amplitudes add up to `level`; `lift` raises the upper ones (index k by
 * lift^(k/2)) without raising the total, `stretch` scales the decays.
 */
function addModes(
  out: Float64Array,
  sr: number,
  pitch: number,
  modes: readonly Mode[],
  level: number,
  lift: number,
  stretch: number,
) {
  const amplitudes = modes.map(([, db], k) => 10 ** (db / 20) * lift ** (k / 2))
  const total = amplitudes.reduce((sum, a) => sum + a, 0)
  modes.forEach(([ratio, , t60], k) =>
    addMode(out, sr, pitch * ratio, t60 * stretch, (level * amplitudes[k]!) / total),
  )
}

/**
 * Djembe strokes fitted to CC0/public-domain Wikimedia Commons recordings (Michi Henning,
 * "Djembe accompaniment"; Freddythehat, "Djembe"): the mean spectrum of each stroke's first
 * 90 ms, its eight strongest peaks as ratios to the tone's head mode, and each peak's T60.
 * The goblet's Helmholtz resonance (0.24) carries the bass; the slap moves the energy to
 * the higher head modes (1.59, 2.35, 2.97).
 */
const DJEMBE: Record<'bass' | 'tone' | 'slap', readonly Mode[]> = {
  bass: [
    [0.24, 0, 0.9],
    [0.795, -24, 0.32],
    [1, -17, 0.23],
    [1.24, -23, 0.38],
    [2.04, -28, 0.23],
    [2.52, -29, 0.32],
    [3.73, -34, 0.41],
  ],
  tone: [
    [0.24, -9, 0.63],
    [0.41, -12, 0.23],
    [1, 0, 0.2],
    [1.59, -10, 0.4],
    [2.35, -18, 0.34],
    [2.52, -17, 0.23],
    [2.97, -21, 0.46],
    [3.59, -20, 0.59],
  ],
  slap: [
    [0.24, -12, 0.93],
    [0.41, -15, 0.22],
    [1.035, -6, 0.33],
    [1.59, 0, 0.36],
    [2.04, -12, 0.27],
    [2.35, -6, 0.35],
    [2.97, -8, 0.44],
    [3.59, -12, 0.65],
  ],
}

/**
 * Bongo strokes fitted to a CC0 Wikimedia Commons recording (MarleneAyni, "Bongo sound",
 * from Freesound): ratios to the hembra's main mode, as for the djembe.
 */
const BONGOS: Record<'hembra' | 'macho', readonly Mode[]> = {
  hembra: [
    [0.81, -4, 0.11],
    [1, 0, 0.14],
    [1.59, -14, 0.35],
    [1.97, -25, 0.1],
    [2.21, -29, 0.36],
    [2.53, -25, 0.34],
    [3.4, -34, 0.25],
    [4.24, -34, 0.16],
  ],
  macho: [
    [1.68, -11, 0.08],
    [1.97, -9, 0.08],
    [2.5, 0, 0.2],
    [3.71, -13, 0.11],
    [4.24, -17, 0.2],
    [4.84, -16, 0.12],
  ],
}

/**
 * The cajón's bass stroke fitted to a CC0 Wikimedia Commons recording (Santiago Sánchez
 * Cifuentes, bulerías with palmas and cajón): the box's air and front-panel modes.
 */
const CAJON_BASS: readonly Mode[] = [
  [1, 0, 0.51],
  [2.59, -21, 0.11],
  [11.6, -28, 0.11],
  [12.4, -28, 0.12],
  [13.3, -29, 0.11],
]

export const HAND_DRUMS = {
  /** Congas: MIDI % 12 = 0–3 open tone, 4–7 slap, 8–11 muted. */
  congas: {
    group: 'percussion',
    author: 'GPT 6.1 Sol xhigh',
    source:
      'FreePats World Percussion (2020-09-05), Versilian Studios conga recordings (CC0); slap modeled from open/muted strokes',
    data: ['modes-congas.json'],
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 164, min: 100, max: 330, step: 1, unit: 'Hz' },
      decay: { default: 1.1, min: 0.3, max: 3, step: 0.05, unit: 's' },
      brightness: { default: 0.55, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.15, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.0015, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.035, min: 0.01, max: 0.15, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      // The open head rings around 164 Hz, the coupled cavity around 80 Hz.
      // Both are measured, rather than the unloaded circular-membrane ratios.
      // FreePats has no labeled slap: that stroke uses a damped head and a
      // stronger short high-frequency hand transient; it is not a recording fit.
      const model = bandModel('modes-congas.json')
      const stroke = (['open', 'slap', 'muted'] as const)[Math.floor((midi % 12) / 4)]!
      const blend: [string, number][] = [[stroke, 1]]
      const ratio = p.pitch! / 164
      // The measured drum has little energy above 10 kHz. Half-rate synthesis
      // keeps the noise filters cheap; compensate their doubled band power.
      const rate = sr > 32_000 ? sr / 2 : sr
      const noise = 20 * Math.log10(Math.max(0.00001, p.noise! / 0.3)) + 10 * Math.log10(rate / sr)
      const colour = 6 * (p.brightness! - 0.55)
      const table = bandTable(model, blend, vel).map((row, b) =>
        row.map((db) => db + noise + colour * Math.log2(model.bands[b]! / 1000)),
      )
      const modes = modeList(model, blend, vel, [ratio]).map((mode) => {
        const m = [...mode]
        if (m[1]! < p.pitch! * 0.7) m[3] = m[3]! + 20 * Math.log10(Math.max(0.00001, p.body! / 0.4))
        else m[3] = m[3]! + colour * Math.max(0, Math.log2(m[1]! / p.pitch!))
        return m
      })
      const tuned = { ...model, bands: model.bands.map((hz) => hz * ratio) }
      // A muted palm stroke is quieter than an open tone at the same velocity;
      // retain its measured decay rather than speeding up the entire recording.
      const level = stroke === 'muted' ? 0.48 : 0.9
      const signal = renderBands(
        tuned,
        table,
        modes,
        p.decay! / 1.1,
        rate,
        Math.ceil((n * rate) / sr),
        rng,
        level,
      )
      const out = new Float64Array(n)
      for (let i = 0; i < n; i++) {
        const at = (i * rate) / sr
        const j = Math.floor(at)
        out[i] = signal[j]! * (1 - (at - j)) + (signal[j + 1] ?? 0) * (at - j)
      }
      return finish(out, sr, p)
    },
  },

  /** Bongos: MIDI % 12 = 0–5 hembra (low), 6–11 macho (high). */
  bongos: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source: 'Wikimedia Commons CC0 recording: "Bongo sound" by MarleneAyni',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 345, min: 200, max: 550, step: 1, unit: 'Hz' },
      decay: { default: 0.7, min: 0.2, max: 2, step: 0.05, unit: 's' },
      brightness: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.001, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.025, min: 0.01, max: 0.1, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const high = midi % 12 >= 6
      const modes = BONGOS[high ? 'macho' : 'hembra']
      // the score preferred the fitted decays 0.58 times as long, at the default decay of 0.7 s;
      // brightness and velocity lift the upper modes
      const lift = ((0.6 + p.brightness!) * (0.6 + 0.4 * vel)) / 0.84
      addModes(out, sr, p.pitch!, modes, 0.62, lift, p.decay! / 1.2)
      // the shell under the heads
      addMode(out, sr, p.pitch! * 0.61, 0.1 * (p.decay! / 1.2), p.body! * 0.15)
      addNoise(
        out,
        sr,
        rng,
        p.noise! * (0.23 + 0.3 * vel),
        0.04,
        p.pitch! * (high ? 7 : 5) * (0.5 + p.brightness!),
      )
      return finish(out, sr, p)
    },
  },
  /** Djembe: MIDI % 12 = 0–3 bass, 4–7 tone, 8–11 slap. */
  djembe: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source:
      'Wikimedia Commons recordings: "Djembe accompaniment" by Michi Henning (CC0), "Djembe" by Freddythehat (public domain)',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 312, min: 180, max: 450, step: 1, unit: 'Hz' },
      decay: { default: 1.3, min: 0.3, max: 3, step: 0.05, unit: 's' },
      brightness: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      noise: { default: 0.8, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.002, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.04, min: 0.01, max: 0.15, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const stroke = (['bass', 'tone', 'slap'] as const)[Math.floor((midi % 12) / 4)]!
      // body scales the goblet's air resonance, the first mode of every stroke
      const air = 20 * Math.log10(Math.max(0.001, p.body! / 0.4))
      const modes = DJEMBE[stroke].map(([r, db, t60], k): Mode => [r, k === 0 ? db + air : db, t60])
      const lift = ((0.4 + p.brightness!) * (0.6 + 0.4 * vel)) / 0.84
      // the fitted decays belong to decay 1.3 s
      addModes(out, sr, p.pitch!, modes, 0.75, lift, p.decay! / 1.3)
      const hand = { bass: [0.08, 0.04, 1500], tone: [0.3, 0.04, 3000], slap: [0.65, 0.06, 4500] }[
        stroke
      ]
      addNoise(
        out,
        sr,
        rng,
        1.25 * p.noise! * hand[0]! * (0.3 + 0.7 * vel),
        hand[1]!,
        hand[2]! * (0.5 + p.brightness!),
      )
      return finish(out, sr, p)
    },
  },
  /** Cajon: MIDI % 12 = 0–5 bass, 6–11 slap with snare wires. */
  cajon: {
    group: 'percussion',
    author: 'Claude Opus 5.5 medium',
    source:
      'Wikimedia Commons CC0 recording: bulerías with palmas and cajón by Santiago Sánchez Cifuentes (bass stroke only)',
    range: [0, 127],
    drum: true,
    params: {
      pitch: { default: 129, min: 55, max: 200, step: 1, unit: 'Hz' },
      decay: { default: 0.9, min: 0.25, max: 2, step: 0.05, unit: 's' },
      brightness: { default: 0.8, min: 0, max: 1, step: 0.01, unit: '' },
      buzz: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      attack: { default: 0.0015, min: 0.001, max: 0.003, step: 0.0005, unit: 's' },
      release: { default: 0.03, min: 0.01, max: 0.15, step: 0.005, unit: 's' },
    },
    seconds: (p) => p.decay! + p.release!,
    render({ midi, vel, p, sr, n, rng }) {
      const out = new Float64Array(n)
      const slap = midi % 12 >= 6
      const lift = ((0.4 + p.brightness!) * (0.6 + 0.4 * vel)) / 0.84
      if (!slap) {
        // the fitted bass stroke; its decays belong to decay 0.9 s
        addModes(out, sr, p.pitch!, CAJON_BASS, 0.75, lift, p.decay! / 0.9)
        addNoise(out, sr, rng, p.buzz! * 0.6 * (0.3 + 0.7 * vel), 0.25, 2500)
        return finish(out, sr, p)
      }
      // no recorded slap without palmas: the front-panel modes near the edge and the wires
      const t60 = p.decay! * 0.42
      addHead(
        out,
        sr,
        p.pitch! * 1.81,
        t60,
        0.57 * (1 - 0.5 * p.buzz!),
        p.brightness! * (0.6 + 0.4 * vel),
        PANEL,
      )
      addMode(out, sr, p.pitch! * 0.51, p.decay! * 0.65, p.body! * 0.07)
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
    author: 'Claude Opus 5.5 medium',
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
