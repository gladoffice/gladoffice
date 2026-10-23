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

/** The kernel's exact exports, without adding browser DOM types to music-core. */
interface KernelMemory {
  readonly buffer: ArrayBuffer
  grow(pages: number): number
}
interface KernelExports {
  memory: KernelMemory
  render(n: number, out: number, gains: number, ...coefficients: number[]): void
  modes(n: number, out: number, coefficients: number, ...levels: number[]): void
}
declare const WebAssembly: {
  Module: new (bytes: Uint8Array) => unknown
  Instance: new (module: unknown) => { exports: KernelExports }
}

/**
 * Four double-precision bands or modes per pass, as two SIMD pairs. This is executable
 * synthesis code, not audio or model data. Its readable WAT source and regeneration
 * command are in tools/analyze/bands.ts (--kernel-wat).
 * One scratch memory is reused by synchronous renders; every returned stroke owns its
 * buffer. Filter/oscillator state is local to each kernel call and starts at zero.
 */
const KERNEL_CODE =
  'AGFzbQEAAAABHQJgD39/f3x8fHx8fHx8fHx8fABgB39/f3x8fHwAAwMCAAEFAwEAAQcbAwZtZW1vcnkCAAZyZW5kZXIAAAVtb2RlcwABCp8GAuwDAgR/G3sgA/0UIAT9IgEhFiAF/RQgBv0iASEXIAf9FCAI/SIBIRggCf0UIAr9IgEhIiAL/RQgDP0iASEjIA39FCAO/SIBISQDQCAC/QAEACEgICAgH/3xAUQAAAAAAABAQP0U/fMBISEgAv0ABBAhLCAsICv98QFEAAAAAAAAQED9FP3zASEtIA9BIGohECAQIABLBEAgACEQCyAPIREDQCARQQN0IRIgEisDAP0UIRMgFiATIBX98QH98gEgFyAZ/fIB/fEBIBggGv3yAf3xASEdIBYgHSAa/fEB/fIBIBcgG/3yAf3xASAYIBz98gH98QEhHiAZIRogHSEZIBshHCAeIRsgHiAfICEgESAPa0EBarj9FP3yAf3wAf3yASEdICIgEyAV/fEB/fIBICMgJf3yAf3xASAkICb98gH98QEhKSAiICkgJv3xAf3yASAjICf98gH98QEgJCAo/fIB/fEBISogJSEmICkhJSAnISggKiEnICogKyAtIBEgD2tBAWq4/RT98gH98AH98gEhKSAUIRUgEyEUIAEgEmohEiASIBIrAwAgHf0hAKAgHf0hAaAgKf0hAKAgKf0hAaA5AwAgEUEBaiERIBEgEEkNAAsgICEfICwhKyACQSBqIQIgECEPIA8gAEkNAAsLrgICBH8MeyAD/RQgBP0iASELIAX9FCAG/SIBIREDQCAC/QAEACENIAL9AAQQIRMgAv0ABCAhDiAC/QAEMCEUIAL9AARAIQ8gAv0ABFAhFSALIA/98gEhCyAMIA/98gEhDCARIBX98gEhESASIBX98gEhEiAHQSBqIQggCCAASwRAIAAhCAsgByEJA0AgASAJQQN0aiEKIAogCisDACAM/SEAoCAM/SEBoCAS/SEAoCAS/SEBoDkDACALIA398gEgDCAO/fIB/fEBIRAgDCAN/fIBIAsgDv3yAf3wASEMIBAhCyARIBP98gEgEiAU/fIB/fEBIRYgEiAT/fIBIBEgFP3yAf3wASESIBYhESAJQQFqIQkgCSAISQ0ACyACQeAAaiECIAghByAHIABJDQALCw=='
const {
  memory: MEMORY,
  render: RENDER,
  modes: MODES,
} = new WebAssembly.Instance(
  new WebAssembly.Module(Uint8Array.from(atob(KERNEL_CODE), (c) => c.charCodeAt(0))),
).exports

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
 * Prepares four decaying sines per pass. The time axis is stretched, frequency changes once
 * per block, and the complex rotation carries the amplitude and decay together.
 */
function prepareModes(modes: Mode[], stretch: number, sr: number, n: number): ModeBatch[] {
  const batches: ModeBatch[] = []
  const active = modes.filter(([start, , , db]) => start! < sr * 0.45 && 10 ** (db! / 20) > 1e-6)
  if (!active.length) return batches
  for (let mode = 0; mode < active.length; mode += 4) {
    const coeff = new Float64Array(Math.ceil(n / BLOCK) * 12)
    const levels = [0, 0, 0, 0]
    let samples = 0
    for (let side = 0; side < 4 && mode + side < active.length; side++) {
      const [start, end, glide, db, t60] = active[mode + side]!
      const loss = Math.exp(-Math.log(1000) / (t60! * stretch * sr))
      const settle = Math.exp(-BLOCK / (Math.max(1e-4, glide!) * stretch * sr))
      const a = 10 ** (db! / 20)
      levels[side] = a
      const count = Math.min(
        Math.ceil(n / BLOCK),
        Math.ceil(Math.log(1e-6 / a) / Math.log(loss) / BLOCK),
      )
      samples = Math.max(samples, Math.min(n, count * BLOCK))
      let offset = start! - end!
      let frequency = NaN
      let c = 0
      let s = 0
      for (let block = 0; block < count; block++) {
        const w = (2 * Math.PI * (end! + offset)) / sr
        if (w !== frequency) {
          frequency = w
          c = Math.cos(w) * loss
          s = Math.sin(w) * loss
        }
        coeff[block * 12 + side] = c
        coeff[block * 12 + side + 4] = s
        coeff[block * 12 + side + 8] = 1
        offset = end! + offset === end! ? 0 : offset * settle
      }
    }
    batches.push({
      samples,
      levels,
      coefficients: coeff.subarray(0, Math.ceil(samples / BLOCK) * 12),
    })
  }
  return batches
}

/** Seconds until every band of `table` is `FLOOR_DB` below the loudest, times `stretch`. */
export function tableSeconds(model: BandModel, table: number[][], stretch: number) {
  let last = 0
  for (const row of table) {
    for (let k = 0; k < row.length; k++) if (row[k]! > FLOOR_DB) last = Math.max(last, k)
  }
  return model.times[Math.min(model.times.length - 1, last + 1)]! * stretch
}

interface BandBatch {
  samples: number
  coefficients: number[]
  gains: Float64Array
}
interface ModeBatch {
  samples: number
  levels: number[]
  coefficients: Float64Array
}
interface PreparedStroke {
  model: BandModel
  table: number[][]
  modes: Mode[]
  stretch: number
  sr: number
  n: number
  bands: BandBatch[]
  rotations: ModeBatch[]
}

// Retain one stroke's coefficients, never its audio. A different stroke replaces the
// entry and releases the previous arrays; a score cannot accumulate cached instruments.
let prepared: PreparedStroke | undefined

function sameRows(a: number[][], b: number[][]) {
  return (
    a.length === b.length &&
    a.every((row, i) => row.length === b[i]!.length && row.every((value, k) => value === b[i]![k]))
  )
}

function prepareStroke(
  model: BandModel,
  table: number[][],
  modes: Mode[],
  stretch: number,
  sr: number,
  n: number,
) {
  if (
    prepared &&
    prepared.model === model &&
    prepared.stretch === stretch &&
    prepared.sr === sr &&
    prepared.n === n &&
    sameRows(prepared.table, table) &&
    sameRows(prepared.modes, modes)
  )
    return prepared
  const batches: BandBatch[] = []
  const times = model.times.map((t) => t * stretch)
  const last = times.length - 1
  const floor = Math.max(...table.map((row) => Math.max(...row))) + FLOOR_DB
  const active = table
    .map((row, b) => ({ row, f: model.bands[b]! }))
    .filter(({ row, f }) => f < sr * 0.45 && Math.max(...row) >= floor)
  for (let band = 0; band < active.length; band += 4) {
    const gains = new Float64Array(Math.ceil(n / BLOCK) * 4)
    const coeff = Array<number>(12).fill(0)
    let samples = 0
    for (let side = 0; side < 4 && band + side < active.length; side++) {
      const { row, f } = active[band + side]!
      const w = (2 * Math.PI * f) / sr
      const alpha = Math.sin(w) / (2 * model.q)
      coeff[6 * Math.floor(side / 2) + (side % 2)] = alpha / (1 + alpha)
      coeff[6 * Math.floor(side / 2) + (side % 2) + 2] = (-2 * Math.cos(w)) / (1 + alpha)
      coeff[6 * Math.floor(side / 2) + (side % 2) + 4] = (1 - alpha) / (1 + alpha)
      // after the last grid point above the floor the band only falls (or the slope goes on)
      let audible = last
      while (audible > 0 && row[audible]! < floor) audible--
      const ends = audible < last ? times[audible + 1]! : Infinity
      let k = 0
      let gain = 0
      let count = 0
      // A dB-linear segment is a geometric gain sequence: one power per segment,
      // then multiplication at block rate. Restart at each measured breakpoint.
      let segment = -1
      let slope = 0
      let ratio = 1
      let amplitude = 0
      for (let start = 0; start < n; start += BLOCK) {
        const t = (start + BLOCK) / sr
        while (k + 1 < last && times[k + 1]! < t) k++
        if (k !== segment) {
          segment = k
          slope = (row[k + 1]! - row[k]!) / (times[k + 1]! - times[k]!)
          ratio = 10 ** ((slope * BLOCK) / (sr * 20))
          amplitude = 10 ** ((row[k]! + slope * (t - times[k]!)) / 20)
        } else amplitude *= ratio
        const db = t <= times[0]! ? row[0]! : row[k]! + slope * (t - times[k]!)
        const next = db < floor ? 0 : amplitude
        if (next === 0 && gain === 0 && (t > ends || (t > times[last]! && slope <= 0))) break
        gains[4 * count++ + side] = next
        gain = next
      }
      samples = Math.max(samples, Math.min(n, count * BLOCK))
    }
    if (samples)
      batches.push({
        samples,
        coefficients: coeff,
        gains: gains.subarray(0, Math.ceil(samples / BLOCK) * 4),
      })
  }
  prepared = {
    model,
    table: table.map((row) => row.slice()),
    modes: modes.map((mode) => mode.slice()),
    stretch,
    sr,
    n,
    bands: batches,
    rotations: prepareModes(modes, stretch, sr, n),
  }
  return prepared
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
  const blocks = Math.ceil(n / BLOCK)
  const bytes = (2 * n + (modes.length ? 12 : 4) * blocks) * 8
  if (bytes > MEMORY.buffer.byteLength)
    MEMORY.grow(Math.ceil((bytes - MEMORY.buffer.byteLength) / 65536))
  const source = new Float64Array(MEMORY.buffer, 0, n)
  for (let i = 0; i < n; i++) source[i] = 2 * rng.next() - 1
  const out = new Float64Array(MEMORY.buffer, n * 8, n)
  out.fill(0)
  const plan = prepareStroke(model, table, modes, stretch, sr, n)
  const coefficients = new Float64Array(MEMORY.buffer, 2 * n * 8, (modes.length ? 12 : 4) * blocks)
  for (const batch of plan.bands) {
    coefficients.set(batch.gains)
    RENDER(batch.samples, n * 8, 2 * n * 8, ...batch.coefficients)
  }
  for (const batch of plan.rotations) {
    coefficients.set(batch.coefficients)
    MODES(batch.samples, n * 8, 2 * n * 8, ...batch.levels)
  }
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!))
  const scale = peak > 0 ? level / peak : 0
  const result = new Float64Array(n)
  for (let i = 0; i < n; i++) result[i] = out[i]! * scale
  return result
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
