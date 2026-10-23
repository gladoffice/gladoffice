// SPDX-License-Identifier: Apache-2.0
/** Flutes (docs/spec/music-flutes.md): measured concert flute and acoustic edge tones. */
import { SILENT_DB } from '../spectral/format'
import { modelOf } from '../spectral/models'
import { blend, dynamicPosition } from '../spectral/voice'
import { addShapedNoise } from '../spectral/noise'
import { biquad, fadeIn, highpass1, lowpass1, release, type Voice, type VoiceInput } from './voice'

const PERIOD = 512
const SINE = Float64Array.from({ length: PERIOD }, (_, i) => Math.sin((2 * Math.PI * i) / PERIOD))

/** A synthetic period from harmonic amplitudes; no recorded samples enter this table. */
function harmonicTable(harmonics: number[]) {
  const table = new Float64Array(PERIOD + 1)
  for (const [index, amplitude] of harmonics.entries()) {
    if (amplitude === 0) continue
    const k = index + 1
    for (let i = 0; i < PERIOD; i++)
      table[i] = table[i]! + amplitude * SINE[(i * k) & (PERIOD - 1)]!
  }
  table[PERIOD] = table[0]!
  return table
}

function waveAt(table: Float64Array, cycle: number) {
  const at = Math.floor(cycle)
  return table[at]! + (cycle - at) * (table[at + 1]! - table[at]!)
}

function vibratoRatio(t: number, delay: number, depth: number, rate: number) {
  const ramp = Math.max(0, Math.min(1, (t - delay) * rate))
  return 2 ** ((depth * ramp * Math.sin(2 * Math.PI * rate * t)) / 1200)
}

/** Iowa's partial and breath envelopes, with the existing attack and air controls. */
function concertFlute(v: VoiceInput) {
  const model = modelOf(v.p.embouchure! === 0 ? 'flute-straight' : 'flute')
  const attackScale = v.p.attack! / 0.045
  const noiseDb = 20 * Math.log10((1.8 * v.p.breath!) / 0.12)
  const note = blend(model, v.midi, dynamicPosition(model, v.vel, v.p.brightness!))
  if (v.p.embouchure! > 0 && v.p.embouchure! < 1) {
    const straight = modelOf('flute-straight')
    const focused = blend(straight, v.midi, dynamicPosition(straight, v.vel, v.p.brightness!))
    const mix = (a: number, b: number) =>
      10 * Math.log10(v.p.embouchure! * 10 ** (a / 10) + (1 - v.p.embouchure!) * 10 ** (b / 10))
    const ks = [...new Set([...note.partials, ...focused.partials].map((partial) => partial.k))]
    note.partials = ks.map((k) => {
      const a = note.partials.find((partial) => partial.k === k)
      const b = focused.partials.find((partial) => partial.k === k)
      return {
        ...(a ?? b)!,
        env: Float64Array.from(model.grid, (_, j) =>
          mix(a?.env[j] ?? SILENT_DB, b?.env[j] ?? SILENT_DB),
        ),
      }
    })
    note.noise = note.noise.map((env, band) =>
      env.map((db, j) => mix(db, focused.noise[band]![j]!)),
    )
  }
  const grid = model.grid
    .slice(0, note.sustain + 1)
    .map((ms) => ((ms <= 160 ? ms * attackScale : ms + 160 * (attackScale - 1)) * v.sr) / 1000)
  // An open air column has harmonic modes. Tabulate each measured envelope point,
  // then interpolate the two neighbouring periods: cost no longer scales per sample
  // with the partial count. This stores synthetic periods only for this render.
  const partials = note.partials.filter((partial) => partial.k * v.f < v.sr * 0.46)
  const tables = grid.map((_, j) => {
    const harmonics = new Array<number>(Math.max(...partials.map((partial) => partial.k))).fill(0)
    for (const partial of partials) harmonics[partial.k - 1] = 1.8 * 10 ** (partial.env[j]! / 20)
    return harmonicTable(harmonics)
  })
  const out = new Float64Array(v.n)
  let cycle = v.rng.next() * PERIOD
  let step = (v.f * PERIOD) / v.sr
  const vibratoDelay = v.p.attack! + 1 / v.p.vibratoRate!
  let from = 0
  for (let segment = 0; segment < grid.length; segment++) {
    const next = Math.min(segment + 1, grid.length - 1)
    const to = next === segment ? v.n : Math.min(v.n, Math.ceil(grid[next]!))
    const leftTable = tables[segment]!
    const rightTable = tables[next]!
    const mixStep = next === segment ? 0 : 1 / (grid[next]! - grid[segment]!)
    let mix = next === segment ? 0 : (from - grid[segment]!) * mixStep
    for (let i = from; i < to; i++) {
      const left = waveAt(leftTable, cycle)
      out[i] = left + mix * (waveAt(rightTable, cycle) - left)
      mix += mixStep
      if ((i & 63) === 0 && v.p.vibratoDepth! > 0)
        step =
          ((v.f * PERIOD) / v.sr) *
          vibratoRatio(i / v.sr, vibratoDelay, v.p.vibratoDepth!, v.p.vibratoRate!)
      cycle += step
      if (cycle >= PERIOD) cycle -= PERIOD
    }
    from = to
    if (from === v.n) break
  }
  // The breath residual needs less bandwidth than the pitched sound. Render it at
  // half rate, compensate linear interpolation's response, then return to the host rate.
  const noise = new Float64Array(Math.ceil(v.n / 2))
  const noiseBands = model.bands.filter((hz) => hz < v.sr / 4)
  const noiseCompensation = noiseBands.map(
    (hz) => -10 * Math.log10(2) - 40 * Math.log10(Math.cos((Math.PI * hz) / v.sr)),
  )
  const cursors = noiseBands.map(() => 0)
  addShapedNoise(
    noise,
    noiseBands,
    v.sr / 2,
    (band, sample) => {
      sample *= 2
      let at = cursors[band]!
      while (at + 1 < grid.length && sample >= grid[at + 1]!) at++
      cursors[band] = at
      const next = Math.min(at + 1, grid.length - 1)
      const mix = next === at ? 0 : Math.max(0, (sample - grid[at]!) / (grid[next]! - grid[at]!))
      const env = note.noise[band]!
      return env[at]! + mix * (env[next]! - env[at]!) + noiseDb + noiseCompensation[band]!
    },
    noise.length,
    v.rng,
  )
  for (let i = 0; i + 1 < noise.length; i++) {
    out[2 * i] = out[2 * i]! + noise[i]!
    out[2 * i + 1] = out[2 * i + 1]! + 0.5 * (noise[i]! + noise[i + 1]!)
  }
  const last = 2 * (noise.length - 1)
  out[last] = out[last]! + noise[noise.length - 1]!
  if (last + 1 < v.n) out[last + 1] = out[last + 1]! + 0.5 * noise[noise.length - 1]!
  if (v.p.chiff! > 0) {
    const chiff = new Float64Array(Math.min(v.n, Math.ceil(8 * v.p.attack! * v.sr)))
    for (let i = 0; i < chiff.length; i++) chiff[i] = 2 * v.rng.next() - 1
    biquad(chiff, 'highpass', 2 * v.f, Math.SQRT1_2, v.sr)
    biquad(chiff, 'lowpass', 8000, Math.SQRT1_2, v.sr)
    const fall = Math.exp(-1 / (v.sr * v.p.attack!))
    let level = 0.1 * v.p.chiff!
    for (let i = 0; i < chiff.length; i++) {
      out[i] = out[i]! + level * chiff[i]!
      level *= fall
    }
  }
  fadeIn(out, v.sr, 0.002)
  release(out, v.sr, v.hold, v.p.release!)
  return out
}

/**
 * An open air column: higher modes build after the fundamental; broadband jet noise
 * has a bore-coloured component and a high-frequency component outside the bore.
 * Numerical gains below are voicing choices, not measurements from the cited papers.
 */
function airColumn(
  v: VoiceInput,
  harmonics: number[],
  vibratoDelay: number,
  chiff = 0,
  halfRate = false,
) {
  const { f, hold, vel, p, rng } = v
  const sr = halfRate ? v.sr / 2 : v.sr
  const n = halfRate ? Math.ceil(v.n / 2) : v.n
  const out = new Float64Array(n)
  const air = new Float64Array(n)
  // As in the spectral noise engine, one event RNG draw seeds the faster noise stream.
  let noiseState = ((rng.next() * 4294967296) >>> 0) | 1
  for (let i = 0; i < n; i++) {
    noiseState ^= noiseState << 13
    noiseState ^= noiseState >>> 17
    noiseState ^= noiseState << 5
    air[i] = (noiseState >>> 0) / 2147483648 - 1
  }
  const hiss = air.slice()
  biquad(air, 'bandpass', f, Math.SQRT1_2, sr)
  highpass1(hiss, 700, sr)
  lowpass1(hiss, 4500 + 5000 * p.brightness!, sr)

  // Leave room for the vibrato excursion when excluding harmonics above Nyquist.
  const excursion = 2 ** (p.vibratoDepth! / 1200)
  const count = Math.min(harmonics.length, Math.ceil(sr / (2 * f * excursion)) - 1)
  const audible = harmonics.slice(0, count)
  const level =
    0.45 /
    Math.max(
      Math.sqrt(audible.reduce((sum, a) => sum + a * a, 0)),
      0.75 * audible.reduce((sum, a) => sum + Math.abs(a), 0),
    )
  const baseStep = (f * PERIOD) / sr
  let step = baseStep
  const attackSamples = p.attack! * sr
  const chiffDecay = Math.exp(-1 / attackSamples)
  const breath = p.breath! * (0.5 + 0.5 * vel)
  const brightness = p.brightness!
  // Pitch-scaled filters admit more noise in higher octaves; compensate their bandwidth.
  const airLevel = (0.65 * Math.sqrt((220 / f) * (sr / v.sr))) / (1 + brightness)
  let transient = chiff * (0.5 + 0.5 * vel)
  const held = harmonicTable(audible)
  const onset = harmonicTable(audible.map((amplitude, k) => amplitude * 0.4 ** k))
  let cycle = rng.next() * PERIOD
  for (let i = 0; i < n; i++) {
    const attack = Math.min(1, i / attackSamples)
    const toneEnvelope = attack * attack * (3 - 2 * attack)
    const core = attack < 1 ? waveAt(onset, cycle) : 0
    const tone =
      attack < 1 ? core + toneEnvelope * (waveAt(held, cycle) - core) : waveAt(held, cycle)
    const turbulence = 0.18 * air[i]! + (0.25 + 0.75 * brightness) * hiss[i]!
    out[i] =
      level * tone * toneEnvelope +
      airLevel * Math.sqrt(attack) * (breath * turbulence + transient * hiss[i]!)
    transient *= chiffDecay

    if ((i & 63) === 0 && p.vibratoDepth! > 0)
      step = baseStep * vibratoRatio(i / sr, vibratoDelay, p.vibratoDepth!, p.vibratoRate!)
    cycle += step
    if (cycle >= PERIOD) cycle -= PERIOD
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.002)
  release(out, sr, hold, p.release!)
  if (!halfRate) return out
  const result = new Float64Array(v.n)
  for (let i = 0; i < result.length; i++) {
    const at = i >> 1
    result[i] = i & 1 ? 0.5 * (out[at]! + (out[at + 1] ?? 0)) : out[at]!
  }
  return result
}

export const FLUTES = {
  flute: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    source: 'University of Iowa MIS, Sonja Feig, concert flute',
    data: ['flute.bin', 'flute-straight.bin'],
    range: [60, 96],
    params: {
      attack: { default: 0.045, min: 0.005, max: 0.5, step: 0.005, unit: 's' },
      release: { default: 0.16, min: 0.03, max: 1.5, step: 0.01, unit: 's' },
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      embouchure: { default: 1, min: 0, max: 1, step: 0.01, unit: '' },
      breath: { default: 0.12, min: 0, max: 1, step: 0.01, unit: '' },
      chiff: { default: 0, min: 0, max: 1, step: 0.01, unit: '' },
      vibratoDepth: { default: 9, min: 0, max: 40, step: 1, unit: 'cents' },
      vibratoRate: { default: 5, min: 1, max: 8, step: 0.1, unit: 'Hz' },
    },
    seconds: (p, hold) => hold + p.release!,
    render: concertFlute,
  },
  dizi: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    source: 'published acoustics: Chen-Gia Tsai; Tsai, Wolfe and Smith',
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
      // Tsai, JASA 131 (2012), doi:10.1121/1.4708325: membrane harmonics at 4–7 kHz.
      // Tsai, Wolfe & Smith, SMAC 2003: odd modes dominate in the second register.
      // https://www.speech.kth.se/smac03/abs05_link.html
      const harmonics = Array.from({ length: 24 }, (_, index) => {
        const k = index + 1
        if (k === 1) return 1
        const hz = k * v.f
        const formant = Math.exp(-0.5 * ((hz - 5500) / 1500) ** 2)
        const membrane = k % 2 ? buzz * (0.35 / Math.sqrt(k) + 0.3 * formant) : 0
        return (b * 0.28) / k ** 1.4 + membrane
      })
      return airColumn(v, harmonics, v.p.attack! + 1 / v.p.vibratoRate!)
    },
  },
  shakuhachi: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    source: 'published acoustics: Michele Castellengo; Joe Wolfe and John Smith',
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
      // Castellengo (1993), flute timbre: persistent high-frequency breath, harmonics
      // established about 125 ms after a strong attack. Wolfe & Smith (ASA 2000):
      // face baffling colours an open bore, not an odd-only stopped pipe.
      // https://phys.unsw.edu.au/jw/ASA.html
      const register = Math.max(0, Math.min(1, (v.midi - 55) / 29))
      const strength = b * (0.7 + register)
      return airColumn(
        v,
        [1, 0.55 * strength, 0.7 * strength, 0.28 * strength, 0.24 * strength, 0.12 * strength],
        v.p.vibratoDelay!,
        0.3 * v.p.breath!,
        true,
      )
    },
  },
  quena: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    source: 'published acoustics: Aldo Diaz and Rafael Mendes',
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
      // Diaz & Mendes, DAFx 2015: a pseudo-periodic harmonic sound with 1/f residual.
      // https://dafx.de/paper-archive/2015/DAFx-15_submission_74_v3.pdf
      // The open notched bore supports both even and odd modes, strengthening with jet pressure.
      const register = 0.2 + (0.8 * (v.midi - 55)) / (88 - 55)
      const b = v.p.brightness! * register * (0.5 + 0.5 * v.vel)
      const harmonics = Array.from({ length: 12 }, (_, i) =>
        i === 0 ? 1 : (1.8 * b) / (i + 1) ** (1.35 + 0.4 * (1 - b)),
      )
      return airColumn(v, harmonics, v.p.vibratoDelay!, 0.12 * v.p.breath!, true)
    },
  },
  ney: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    source: 'published acoustics: Emmanouil Benetos and Andre Holzapfel',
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
      // Benetos & Holzapfel, JASA 138 (2015), section III A:
      // https://doi.org/10.1121/1.4930187 — the end-blown ney has a large noise component.
      // Its open air column supports even modes as well as the stronger odd modes.
      const register = Math.max(0, Math.min(1, (v.midi - 55) / 29))
      const strength = b * (0.6 + 1.2 * register)
      return airColumn(
        v,
        [1, 0.16 * strength, 0.65 * strength, 0.08 * strength, 0.23 * strength, 0.04 * strength],
        v.p.vibratoDelay!,
        0.2 * v.p.breath!,
      )
    },
  },
} satisfies Record<string, Voice>
