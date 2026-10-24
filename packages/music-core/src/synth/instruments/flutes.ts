// SPDX-License-Identifier: Apache-2.0
/** Flutes (docs/spec/music-flutes.md): measured harmonic and breath envelopes. */
import { SILENT_DB, type SpectralModel } from '../spectral/format'
import { modelOf } from '../spectral/models'
import { blend, dynamicPosition, renderSpectral, type BlendedNote } from '../spectral/voice'
import { addShapedNoise } from '../spectral/noise'
import { biquad, fadeIn, release, type Voice, type VoiceInput } from './voice'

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

/** Half-rate jet noise, with the same interpolation-response correction as concert flute. */
function measuredBreath(
  out: Float64Array,
  model: SpectralModel,
  note: BlendedNote,
  v: VoiceInput,
  gain: number,
) {
  if (gain === 0) return
  const noise = new Float64Array(Math.ceil(v.n / 2))
  const bands = model.bands.filter((hz) => hz < v.sr / 4)
  const compensation = bands.map(
    (hz) =>
      20 * Math.log10(gain) - 10 * Math.log10(2) - 40 * Math.log10(Math.cos((Math.PI * hz) / v.sr)),
  )
  const grid = model.grid.slice(0, note.sustain + 1).map((ms) => (ms * v.sr) / 1000)
  const cursors = bands.map(() => 0)
  addShapedNoise(
    noise,
    bands,
    v.sr / 2,
    (band, sample) => {
      sample *= 2
      let at = cursors[band]!
      while (at + 1 < grid.length && sample >= grid[at + 1]!) at++
      cursors[band] = at
      const next = Math.min(at + 1, grid.length - 1)
      const mix = next === at ? 0 : Math.max(0, (sample - grid[at]!) / (grid[next]! - grid[at]!))
      const env = note.noise[band]!
      return env[at]! + mix * (env[next]! - env[at]!) + compensation[band]!
    },
    noise.length,
    v.rng,
  )
  for (let i = 0; i < noise.length; i++) {
    const at = 2 * i
    out[at] = out[at]! + noise[i]!
    if (at + 1 < v.n) out[at + 1] = out[at + 1]! + 0.5 * (noise[i]! + (noise[i + 1] ?? 0))
  }
}

/** Single-dynamic CC0 envelopes: brightness tilts harmonics, breath scales the residual. */
function measuredFlute(
  name: 'dizi' | 'shakuhachi' | 'quena' | 'ney',
  v: VoiceInput,
  defaults: { attack: number; brightness: number; breath: number },
) {
  const model = modelOf(`flutes-${name}`)
  const note = blend(model, v.midi, 0)
  const tilt = 8 * (v.p.brightness! - defaults.brightness) + 2 * (v.vel - 0.6)
  for (const partial of note.partials) {
    const membrane = name === 'dizi' && partial.k >= 3 && partial.k % 2 ? v.p.buzz! / 0.75 : 1
    const db = tilt * Math.log2(partial.k) + 20 * Math.log10(membrane)
    partial.env = partial.env.map((level) =>
      level <= SILENT_DB ? level : Math.max(-160, level + db),
    )
  }
  const attackScale = v.p.attack! / defaults.attack
  const grid = model.grid.map((ms) => (ms <= 160 ? ms * attackScale : ms + 160 * (attackScale - 1)))
  // A single noise/tonal field follows the held envelope; the release control fades both.
  const pitch = new Float64Array(Math.ceil(v.n / 64) + 1)
  const delay = v.p.vibratoDelay ?? v.p.attack! + 1 / v.p.vibratoRate!
  for (let block = 0; block < pitch.length; block++) {
    const t = (block * 64) / v.sr
    // synthtodd's phrase has meri/kari motion: a falling breath approaches the centre
    // before the delayed yuri. Depth 0 remains exactly in equal temperament.
    const bend = name === 'shakuhachi' ? -1.4 * v.p.vibratoDepth! * Math.exp(-t / 0.23) : 0
    pitch[block] = vibratoRatio(t, delay, v.p.vibratoDepth!, v.p.vibratoRate!) * 2 ** (bend / 1200)
  }
  const shaped = { ...model, grid }
  const out = renderSpectral(
    shaped,
    { ...v, hold: v.n / v.sr },
    Infinity,
    name === 'ney' ? 0 : v.p.breath! / defaults.breath,
    {
      note,
      pitchRatios: pitch,
    },
  )
  if (name === 'ney') measuredBreath(out, shaped, note, v, v.p.breath! / defaults.breath)
  fadeIn(out, v.sr, v.p.attack!)
  release(out, v.sr, v.hold, v.p.release!)
  let peak = 0
  for (const sample of out) peak = Math.max(peak, Math.abs(sample))
  const gain = Math.min(1.8, 0.9 / peak)
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * gain
  return out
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
    source: 'Hypnotriod, Freesound CC0 dizi natural notes G4–D6 (five notes)',
    data: ['flutes-dizi.bin'],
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
    render: (v) => measuredFlute('dizi', v, { attack: 0.02, brightness: 0.65, breath: 0.16 }),
  },
  shakuhachi: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    source:
      '--DeletedUser--, Commons CC0 Shakuhachi-flute-440Hz; synthtodd CC0 phrase (pitch motion only)',
    data: ['flutes-shakuhachi.bin'],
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
    render: (v) => measuredFlute('shakuhachi', v, { attack: 0.14, brightness: 0.18, breath: 0.7 }),
  },
  quena: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    source: 'MarleneAyni, Freesound CC0 #569392, unprocessed reed quena G scale',
    data: ['flutes-quena.bin'],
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
    render: (v) => measuredFlute('quena', v, { attack: 0.055, brightness: 0.55, breath: 0.35 }),
  },
  ney: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    source: 'avnonsen, Freesound CC0 #440817, Ney Melody_09 (stable single-note cuts)',
    data: ['flutes-ney.bin'],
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
    render: (v) => measuredFlute('ney', v, { attack: 0.1, brightness: 0.22, breath: 0.6 }),
  },
} satisfies Record<string, Voice>
