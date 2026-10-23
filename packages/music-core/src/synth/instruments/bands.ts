// SPDX-License-Identifier: Apache-2.0
/**
 * Noise-band synthesis for cymbals, gongs, drums and other percussion (docs/spec/music.md,
 * Realism). Most of their modes are too many and too close to hear one by one, so a stroke
 * is one white noise through third-octave bandpass filters, each band following the level
 * over time measured in recordings (tools/analyze/bands.ts): the stick's transient, the
 * bloom of a tam-tam, the long hiss of a crash, a snare's wires. The few modes that stand
 * out (a drum head's, with the pitch drop of a hard stroke) are decaying sines on top.
 */
import { dataOf } from '../data'
import type { Random } from '../prng'
import { biquad } from './voice'

/**
 * A measured instrument: band centres (Hz) and the Q of each bandpass section, the times (s) of the level grid, and
 * per variant (a cymbal size, a stroke) per dynamic (pp, mf, ff; one table if it was
 * recorded at one strength only) the level of each band at
 * each time, in dB relative to the band's power for the synthesizer's uniform noise (so a
 * gain of 10^(dB/20) on that noise restores it), the loudest point at 0.
 */
export interface BandModel {
  bands: number[]
  q: number
  times: number[]
  variants: Record<string, number[][][]>
  /**
   * per variant per dynamic, its prominent modes: `[Hz at the stroke, Hz it settles to,
   * seconds the drop takes (time constant), level in the table's dB, t60 in seconds]`
   */
  modes?: Record<string, number[][][]>
}

const parsed = new WeakMap<Uint8Array, BandModel>()

/** The band model in data file `file` (models/), parsed once per loaded copy. */
export function bandModel(file: string): BandModel {
  const bytes = dataOf(file)
  let model = parsed.get(bytes)
  if (!model) {
    model = JSON.parse(new TextDecoder().decode(bytes)) as BandModel
    parsed.set(bytes, model)
  }
  return model
}

/** A mode to render: as in BandModel.modes. */
export type Mode = number[]

/** The velocities the pp, mf and ff analyses play at (tools/analyze/audio.ts). */
const DYNAMICS = [0.3, 0.6, 1]
/** Samples per envelope step; the gain moves linearly within a block. */
const BLOCK = 32
/** Bands this far below the loudest point are left out. */
const FLOOR_DB = -80

/**
 * One band: two RBJ bandpass sections in series (−12 dB per octave outside, so loud
 * neighbours leak less into a quiet band); in place.
 */
export function bandpass(x: Float64Array, f: number, q: number, sr: number) {
  biquad(x, 'bandpass', f, q, sr)
  biquad(x, 'bandpass', f, q, sr)
}

/** Fractional index of `v` in the ascending `grid`, held at both ends. */
function position(grid: number[], v: number) {
  if (v <= grid[0]!) return 0
  const i = grid.findIndex((g) => g >= v)
  if (i < 0) return grid.length - 1
  return i - 1 + (v - grid[i - 1]!) / (grid[i]! - grid[i - 1]!)
}

/**
 * The level table at `vel` between the variants named in `blend` (each with a weight),
 * interpolated in dB: `[band][time]`.
 */
export function bandTable(model: BandModel, blend: [string, number][], vel: number): number[][] {
  const x = position(DYNAMICS, vel)
  const low = Math.floor(x)
  const high = Math.min(DYNAMICS.length - 1, low + 1)
  const t = x - low
  return model.bands.map((_, b) =>
    model.times.map((_, k) =>
      blend.reduce((sum, [name, weight]) => {
        const v = model.variants[name]!
        const [lo, hi] = v.length === 1 ? [v[0]!, v[0]!] : [v[low]!, v[high]!]
        return sum + weight * (lo[b]![k]! * (1 - t) + hi[b]![k]! * t)
      }, 0),
    ),
  )
}

/**
 * Two neighbours of `value` among measured sizes `sizes` (ascending, one per variant name
 * in `names`) with their weights.
 */
export function sizeBlend(names: string[], sizes: number[], value: number): [string, number][] {
  const x = position(sizes, value)
  const i = Math.min(sizes.length - 2, Math.floor(x))
  if (sizes.length < 2) return [[names[0]!, 1]]
  return [
    [names[i]!, 1 - (x - i)],
    [names[i + 1]!, x - i],
  ]
}

/**
 * The modes at `vel` of the variants in `blend`: each variant's modes interpolated
 * between its dynamics, quieter by its weight, their frequencies times `ratios[i]` for
 * the i-th variant (retuning a drum).
 */
export function modeList(
  model: BandModel,
  blend: [string, number][],
  vel: number,
  ratios: number[] = [],
): Mode[] {
  const x = position(DYNAMICS, vel)
  const low = Math.floor(x)
  const high = Math.min(DYNAMICS.length - 1, low + 1)
  const t = x - low
  return blend.flatMap(([name, weight], i) => {
    const modes = model.modes?.[name]
    if (!modes || weight <= 0) return []
    const ratio = ratios[i] ?? 1
    const [lo, hi] = modes.length === 1 ? [modes[0]!, modes[0]!] : [modes[low]!, modes[high]!]
    return lo.map((a, m) => {
      const b = hi[m]!
      const mode = a.map((v, k) => v * (1 - t) + b[k]! * t)
      mode[0] = mode[0]! * ratio
      mode[1] = mode[1]! * ratio
      mode[3] = mode[3]! + 20 * Math.log10(weight)
      return mode
    })
  })
}

/**
 * Adds decaying sines, their time axis times `stretch`; the frequency moves once per
 * block, the phase by rotation.
 */
function renderModes(out: Float64Array, modes: Mode[], stretch: number, sr: number) {
  for (const [start, end, glide, db, t60] of modes) {
    if (start! >= sr * 0.45) continue
    const loss = Math.exp(-Math.log(1000) / (t60! * stretch * sr))
    const settle = Math.exp(-BLOCK / (Math.max(1e-4, glide!) * stretch * sr))
    let a = 10 ** (db! / 20)
    let offset = start! - end!
    let re = 1
    let im = 0
    for (let from = 0; from < out.length && a > 1e-6; from += BLOCK) {
      const w = (2 * Math.PI * (end! + offset)) / sr
      const c = Math.cos(w) * loss
      const s = Math.sin(w) * loss
      const to = Math.min(out.length, from + BLOCK)
      for (let i = from; i < to; i++) {
        out[i] = out[i]! + a * im
        const next = re * c - im * s
        im = im * c + re * s
        re = next
      }
      // the rotation carries the decay; renormalize once per block against drift
      const norm = Math.hypot(re, im)
      a *= norm
      re /= norm
      im /= norm
      offset *= settle
    }
  }
}

/** Seconds until every band of `table` is `FLOOR_DB` below the loudest, times `stretch`. */
export function tableSeconds(model: BandModel, table: number[][], stretch: number) {
  let last = 0
  for (const row of table) {
    for (let k = 0; k < row.length; k++) if (row[k]! > FLOOR_DB) last = Math.max(last, k)
  }
  return model.times[Math.min(model.times.length - 1, last + 1)]! * stretch
}

/**
 * Renders `n` samples of the stroke whose levels are `table` with its `modes`, its time
 * axis stretched by `stretch` (and the last segment's slope continued), peak `level`. A
 * band stops once it has fallen for good below the floor.
 */
export function renderBands(
  model: BandModel,
  table: number[][],
  modes: Mode[],
  stretch: number,
  sr: number,
  n: number,
  rng: Random,
  level: number,
): Float64Array {
  const source = new Float64Array(n)
  for (let i = 0; i < n; i++) source[i] = 2 * rng.next() - 1
  const out = new Float64Array(n)
  const times = model.times.map((t) => t * stretch)
  const last = times.length - 1
  const floor = Math.max(...table.map((row) => Math.max(...row))) + FLOOR_DB
  table.forEach((row, b) => {
    const f = model.bands[b]!
    if (f >= sr * 0.45 || Math.max(...row) < floor) return
    // the two bandpass sections of `bandpass`, inline
    const w = (2 * Math.PI * f) / sr
    const alpha = Math.sin(w) / (2 * model.q)
    const b0 = alpha / (1 + alpha)
    const a1 = (-2 * Math.cos(w)) / (1 + alpha)
    const a2 = (1 - alpha) / (1 + alpha)
    let x1 = 0
    let x2 = 0
    let y1 = 0
    let y2 = 0
    let z1 = 0
    let z2 = 0
    // after the last grid point above the floor the band only falls (or the slope goes on)
    let audible = last
    while (audible > 0 && row[audible]! < floor) audible--
    const ends = audible < last ? times[audible + 1]! : Infinity
    let k = 0
    let gain = 0
    for (let start = 0; start < n; start += BLOCK) {
      const t = (start + BLOCK) / sr
      while (k + 1 < last && times[k + 1]! < t) k++
      const slope = (row[k + 1]! - row[k]!) / (times[k + 1]! - times[k]!)
      const db = t <= times[0]! ? row[0]! : row[k]! + slope * (t - times[k]!)
      const next = db < floor ? 0 : 10 ** (db / 20)
      if (next === 0 && gain === 0 && (t > ends || (t > times[last]! && slope <= 0))) break
      const end = Math.min(n, start + BLOCK)
      const step = (next - gain) / BLOCK
      for (let i = start; i < end; i++) {
        const x = source[i]!
        const y = b0 * (x - x2) - a1 * y1 - a2 * y2
        const z = b0 * (y - y2) - a1 * z1 - a2 * z2
        x2 = x1
        x1 = x
        y2 = y1
        y1 = y
        z2 = z1
        z1 = z
        out[i] = out[i]! + z * (gain + step * (i - start + 1))
      }
      gain = next
    }
  })
  renderModes(out, modes, stretch, sr)
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!))
  const scale = peak > 0 ? level / peak : 0
  for (let i = 0; i < n; i++) out[i] = out[i]! * scale
  return out
}

/** Seconds a stroke of `blend` in data file `file` lasts at full velocity, time axis × `decay`. */
export const strokeSeconds = (file: string, blend: [string, number][], decay: number) =>
  tableSeconds(bandModel(file), bandTable(bandModel(file), blend, 1), decay) + 0.01

/** `table` tilted by `slope` dB per octave from 1 kHz. */
export function tilt(model: BandModel, table: number[][], slope: number) {
  return table.map((row, b) => {
    const db = slope * Math.log2(model.bands[b]! / 1000)
    return row.map((v) => v + db)
  })
}

/**
 * A measured stroke: the band noise and modes of `blend` in data file `file` at `vel`,
 * peak 1. `brightness` 0.5 is the recording, each 0.5 more or less tilts by 3 dB per octave
 * from 1 kHz; a variant recorded at one strength only leans the same way from mf to ff or
 * pp (an estimate, not a measurement). `ratios` retune each variant's modes (bands.ts
 * `modeList`), `decay` stretches the time axis.
 */
export function stroke(
  file: string,
  blend: [string, number][],
  vel: number,
  brightness: number,
  decay: number,
  sr: number,
  n: number,
  rng: Random,
  ratios: number[] = [],
): Float64Array {
  const model = bandModel(file)
  const lean = model.variants[blend[0]![0]]!.length === 1 ? (vel - 0.6) / 0.4 : 0
  const table = tilt(model, bandTable(model, blend, vel), (brightness - 0.5) * 6 + 3 * lean)
  return renderBands(model, table, modeList(model, blend, vel, ratios), decay, sr, n, rng, 1)
}
