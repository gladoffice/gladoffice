// SPDX-License-Identifier: Apache-2.0
/** Measured modal and diffuse envelopes for percussion; no recorded waveforms. */
import { dataOf } from '../data'
import { renderBands, type BandModel } from './bands'
import { fadeIn, highpass1, mtof, release, type VoiceInput } from './voice'

export interface PercussionNote {
  midi: number
  velocity: number
  /** Each mode: frequency / played frequency, followed by its dB envelope. */
  modes: number[][]
  noise: number[][]
  /** RMS of the diffuse component over its first half second. */
  noiseRms: number
}
export interface PercussionModel {
  times: number[]
  bands: number[]
  noiseTimes: number[]
  q: number
  notes: PercussionNote[]
}
interface StoredPercussionModel extends Omit<PercussionModel, 'notes'> {
  notes: {
    midi: number
    velocity: number
    modes: number[]
    levels: string
    noise: string
    noiseRms: number
  }[]
}

/** Half-dB envelope bytes, offset by 100 dB; these are parameters, never PCM. */
function unpack(text: string): number[] {
  return Array.from(atob(text), (c) => c.charCodeAt(0) / 2 - 100)
}

const parsed = new WeakMap<Uint8Array, PercussionModel>()
export function percussionModel(file: string): PercussionModel {
  const bytes = dataOf(file)
  let model = parsed.get(bytes)
  if (!model) {
    const stored = JSON.parse(new TextDecoder().decode(bytes)) as StoredPercussionModel
    model = {
      ...stored,
      notes: stored.notes.map((note) => {
        const levels = unpack(note.levels)
        const noise = unpack(note.noise)
        return {
          ...note,
          modes: note.modes.map((ratio, i) => [
            ratio,
            ...levels.slice(i * stored.times.length, (i + 1) * stored.times.length),
          ]),
          noise: stored.bands.map((_, b) =>
            noise.slice(b * stored.noiseTimes.length, (b + 1) * stored.noiseTimes.length),
          ),
        }
      }),
    }
    parsed.set(bytes, model)
  }
  return model
}

// One transposed grid per source; changing pitch replaces the old grid.
const pitched = new WeakMap<BandModel, { ratio: number; model: BandModel }>()
export function pitchedBands(source: BandModel, ratio: number): BandModel {
  let entry = pitched.get(source)
  if (!entry || entry.ratio !== ratio) {
    entry = { ratio, model: { ...source, bands: source.bands.map((hz) => hz * ratio) } }
    pitched.set(source, entry)
  }
  return entry.model
}
const noiseGrids = new WeakMap<PercussionModel, BandModel>()
function noiseGrid(source: PercussionModel): BandModel {
  let model = noiseGrids.get(source)
  if (!model) {
    model = { bands: source.bands, q: source.q, times: source.noiseTimes, variants: {} }
    noiseGrids.set(source, model)
  }
  return model
}

/** Two neighbouring values, with interpolation weights, held at either end. */
function neighbours(grid: number[], value: number): [number, number][] {
  if (value <= grid[0]!) return [[grid[0]!, 1]]
  const high = grid.findIndex((v) => v >= value)
  if (high < 0) return [[grid.at(-1)!, 1]]
  const lo = grid[high - 1]!
  const hi = grid[high]!
  const t = (value - lo) / (hi - lo)
  return [
    [lo, 1 - t],
    [hi, t],
  ]
}

/** Measured pitch/dynamic neighbours; dB envelopes blend, frequencies stay modal. */
function blend(model: PercussionModel, midi: number, velocity: number) {
  const pitches = [...new Set(model.notes.map((n) => n.midi))].sort((a, b) => a - b)
  return neighbours(pitches, midi).flatMap(([pitch, pw]) => {
    const notes = model.notes.filter((n) => n.midi === pitch)
    return neighbours(
      notes.map((n) => n.velocity).sort((a, b) => a - b),
      velocity,
    ).map(([vel, vw]) => [notes.find((n) => n.velocity === vel)!, pw * vw] as const)
  })
}

/** Envelope-driven sinusoid, with exponential gain segments and a rotation recurrence. */
export function percussionMode(
  out: Float64Array,
  f: number,
  sr: number,
  times: number[],
  levels: number[],
) {
  if (f >= sr * 0.45) return
  const c = 2 * Math.cos((2 * Math.PI * f) / sr)
  let previous = -Math.sin((2 * Math.PI * f) / sr)
  let current = 0
  let from = 0
  let gain = 10 ** (levels[0]! / 20)
  for (let k = 1; k < times.length && from < out.length; k++) {
    const to = Math.min(out.length, Math.round(times[k]! * sr))
    const count = Math.max(1, Math.round((times[k]! - times[k - 1]!) * sr))
    const step = 10 ** ((levels[k]! - levels[k - 1]!) / (20 * count))
    for (let i = from; i < to; i++) {
      out[i] = out[i]! + gain * current
      const next = c * current - previous
      previous = current
      current = next
      gain *= step
    }
    from = to
  }
}

/** Estimated centre-to-edge weights of the fitted membrane and body modes. */
function positionGain(index: number, strike: number) {
  // Only the centre was recorded. Normal-position weights estimate mode-shape changes
  // while keeping the tuned principal audible (Fletcher & Rossing, The Physics of Musical Instruments).
  if (index === 0) return 1 + 6 * Math.sin(Math.PI * strike) ** 2
  // The first overtone has a nodal circle about a quarter of the way out: past it the
  // estimate would turn negative (NaN in decibels), so it stays a faint -60 dB there.
  if (index === 1) return Math.max(1e-3, 1 - 1.8 * Math.sin(Math.PI * strike) ** 2)
  if (index < 5) return 1 + 1.2 * Math.sin(Math.PI * strike) ** 2
  return Math.max(0.12, Math.cos((Math.PI * strike) / 2) ** 2)
}

interface PercussionOptions {
  stretch: number
  brightness: number
  noise: number
  noiseDecay?: number
  body: number
  level: number
  attack: number
  release: number
  stop: number
  strike?: number
}

export function percussionNote(v: VoiceInput, model: PercussionModel, o: PercussionOptions) {
  const { midi, f, vel, sr, n, rng } = v
  const mix = blend(model, midi, vel)
  const mean = (get: (note: PercussionNote) => number) =>
    mix.reduce((s, [note, w]) => s + w * get(note), 0)
  const table = model.bands.map((hz, b) =>
    model.noiseTimes.map(
      (_, k) =>
        mean((note) => note.noise[b]![k]!) + 6 * (o.brightness - 0.5) * Math.log2(hz / 1000),
    ),
  )
  const pitchRatio = f / mean((note) => mtof(note.midi))
  const noiseModel = pitchedBands(noiseGrid(model), pitchRatio)
  // The pan's contact noise is over 200 dB down after half a second. Keep the full
  // RMS calibration window, then omit inaudible filtering work on its modal tail.
  const noiseSamples = o.noiseDecay ? Math.min(n, Math.ceil(0.5 * sr)) : n
  const noise = renderBands(noiseModel, table, [], o.stretch, sr, noiseSamples, rng, 1)
  const out = noiseSamples === n ? noise : new Float64Array(n)
  if (out !== noise) out.set(noise)
  const length = Math.min(n, Math.round(0.5 * sr))
  let power = 0
  for (let i = 0; i < length; i++) power += out[i]! ** 2
  const contact = o.strike === undefined ? 1 : 1 - 0.7 * Math.sin(Math.PI * o.strike) ** 2
  const noiseGain =
    (mean((note) => note.noiseRms) * o.noise * contact) / Math.sqrt(power / length || 1)
  const contactEnd = Math.round(0.04 * sr)
  const contactLoss = o.noiseDecay ? Math.exp(-Math.log(1000) / (o.noiseDecay * sr)) : 1
  let envelope = 1
  for (let i = 0; i < n; i++) {
    if (i > contactEnd) envelope *= contactLoss
    out[i] = out[i]! * noiseGain * envelope
  }
  const times = model.times.map((t) => t * o.stretch)
  for (let m = 0; m < mix[0]![0].modes.length; m++) {
    if (m > 0 && o.body === 0) continue
    const ratio = mean((note) => note.modes[m]![0]!)
    const position = o.strike === undefined ? 1 : positionGain(m, o.strike)
    const colour = 6 * (o.brightness - 0.5) * Math.log2(Math.max(1, ratio))
    const gain = 20 * Math.log10(position * (m === 0 ? 1 : o.body)) + colour
    const levels = model.times.map((_, k) => {
      const measured = mean((note) => note.modes[m]![k + 1]!)
      // A pan's weak fundamental can be masked by its octave at a hard strike.
      // Keep the intended note audible while preserving each measured decay shape.
      const fundamental =
        m === 0 && o.strike === undefined
          ? Math.max(
              measured,
              ...mix[0]![0].modes
                .slice(1)
                .map((_, mode) => mean((note) => note.modes[mode + 1]![k + 1]!) - 6),
            )
          : measured
      return fundamental + gain
    })
    percussionMode(out, f * ratio, sr, times, levels)
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, o.attack)
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!))
  const gain = peak > 0 ? o.level / peak : 0
  for (let i = 0; i < n; i++) out[i] = out[i]! * gain
  release(out, sr, o.stop, o.release)
  return out
}
