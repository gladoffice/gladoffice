// SPDX-License-Identifier: Apache-2.0
/**
 * Measures cymbals, gongs and other dense metal for noise-band synthesis
 * (src/synth/instruments/bands.ts, docs/spec/music.md, Realism): every corpus note goes
 * through the synthesizer's own third-octave bandpass filters and each band's power is
 * averaged around the times of a logarithmic grid. A variant is the recording's name
 * before its dynamic (`18crash.stick.normal`, `hihat.footclose`); several strokes of one
 * variant at one dynamic (`cowbell.mf.1`, `cowbell.mf.2`) are averaged. Building rumble below
 * `--highpass` Hz is removed first, and each note is measured from its attack (the first
 * millisecond above 200 Hz within 20 dB of the loudest). With `--modes`, that many
 * prominent spectral peaks below `--max-hz` (a drum head's modes) are found in each
 * variant's loudest stroke and followed in all its strokes: frequency at the stroke and
 * settled, level and decay; the band table is then fitted around them.
 *
 *   bun tools/analyze/bands.ts <instrument> <model name> [--highpass 40] [--modes 0]
 *     [--max-hz 1500] [--prominence 6]
 *
 * writes `models/bands-<model name>.json` (a BandModel).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  bandpass,
  renderBands,
  tableSeconds,
  type BandModel,
  type Mode,
} from '../../src/synth/instruments/bands'
import { mulberry32 } from '../../src/synth/prng'
import { biquad } from '../../src/synth/instruments/voice'
import { SR, corpusAudio, corpusIndex } from './audio'
import { fft, hann } from './dsp'

/**
 * The SIMD kernel embedded in instruments/bands.ts. To regenerate without a web build:
 *   bun tools/analyze/bands.ts --kernel-wat > /absolute/scratch/kernel.wat
 *   bunx --package=wabt wat2wasm /absolute/scratch/kernel.wat -o /absolute/scratch/kernel.wasm
 *   base64 -w0 /absolute/scratch/kernel.wasm
 * Paste the result into KERNEL_CODE. No sample or parameter data enters this module.
 */
const KERNEL_WAT = `(module
  (memory (export "memory") 1)
  (func (export "render") (param $n i32) (param $out i32) (param $gains i32)
    (param $b0al f64) (param $b0ar f64)
    (param $a1al f64) (param $a1ar f64)
    (param $a2al f64) (param $a2ar f64)
    (param $b0bl f64) (param $b0br f64)
    (param $a1bl f64) (param $a1br f64)
    (param $a2bl f64) (param $a2br f64)
    (local $start i32) (local $to i32) (local $i i32) (local $at i32)
    (local $x v128) (local $x1 v128) (local $x2 v128)
    (local $b0a v128)
    (local $a1a v128)
    (local $a2a v128)
    (local $y1a v128)
    (local $y2a v128)
    (local $z1a v128)
    (local $z2a v128)
    (local $ya v128)
    (local $za v128)
    (local $gaina v128)
    (local $nexta v128)
    (local $stepa v128)
    (local $b0b v128)
    (local $a1b v128)
    (local $a2b v128)
    (local $y1b v128)
    (local $y2b v128)
    (local $z1b v128)
    (local $z2b v128)
    (local $yb v128)
    (local $zb v128)
    (local $gainb v128)
    (local $nextb v128)
    (local $stepb v128)
    (local.set $b0a (f64x2.replace_lane 1 (f64x2.splat (local.get $b0al)) (local.get $b0ar)))
    (local.set $a1a (f64x2.replace_lane 1 (f64x2.splat (local.get $a1al)) (local.get $a1ar)))
    (local.set $a2a (f64x2.replace_lane 1 (f64x2.splat (local.get $a2al)) (local.get $a2ar)))
    (local.set $b0b (f64x2.replace_lane 1 (f64x2.splat (local.get $b0bl)) (local.get $b0br)))
    (local.set $a1b (f64x2.replace_lane 1 (f64x2.splat (local.get $a1bl)) (local.get $a1br)))
    (local.set $a2b (f64x2.replace_lane 1 (f64x2.splat (local.get $a2bl)) (local.get $a2br)))
    (loop $blocks
      (local.set $nexta (v128.load offset=0 (local.get $gains)))
      (local.set $stepa (f64x2.div (f64x2.sub (local.get $nexta) (local.get $gaina)) (f64x2.splat (f64.const 32))))
      (local.set $nextb (v128.load offset=16 (local.get $gains)))
      (local.set $stepb (f64x2.div (f64x2.sub (local.get $nextb) (local.get $gainb)) (f64x2.splat (f64.const 32))))
      (local.set $to (i32.add (local.get $start) (i32.const 32)))
      (if (i32.gt_u (local.get $to) (local.get $n)) (then (local.set $to (local.get $n))))
      (local.set $i (local.get $start))
      (loop $samples
        (local.set $at (i32.shl (local.get $i) (i32.const 3)))
        (local.set $x (f64x2.splat (f64.load (local.get $at))))
        (local.set $ya (f64x2.sub
          (f64x2.sub (f64x2.mul (local.get $b0a) (f64x2.sub (local.get $x) (local.get $x2))) (f64x2.mul (local.get $a1a) (local.get $y1a)))
          (f64x2.mul (local.get $a2a) (local.get $y2a))))
        (local.set $za (f64x2.sub
          (f64x2.sub (f64x2.mul (local.get $b0a) (f64x2.sub (local.get $ya) (local.get $y2a))) (f64x2.mul (local.get $a1a) (local.get $z1a)))
          (f64x2.mul (local.get $a2a) (local.get $z2a))))
        (local.set $y2a (local.get $y1a)) (local.set $y1a (local.get $ya))
        (local.set $z2a (local.get $z1a)) (local.set $z1a (local.get $za))
        (local.set $ya (f64x2.mul (local.get $za)
          (f64x2.add (local.get $gaina) (f64x2.mul (local.get $stepa)
            (f64x2.splat (f64.convert_i32_u (i32.add (i32.sub (local.get $i) (local.get $start)) (i32.const 1))))))))
        (local.set $yb (f64x2.sub
          (f64x2.sub (f64x2.mul (local.get $b0b) (f64x2.sub (local.get $x) (local.get $x2))) (f64x2.mul (local.get $a1b) (local.get $y1b)))
          (f64x2.mul (local.get $a2b) (local.get $y2b))))
        (local.set $zb (f64x2.sub
          (f64x2.sub (f64x2.mul (local.get $b0b) (f64x2.sub (local.get $yb) (local.get $y2b))) (f64x2.mul (local.get $a1b) (local.get $z1b)))
          (f64x2.mul (local.get $a2b) (local.get $z2b))))
        (local.set $y2b (local.get $y1b)) (local.set $y1b (local.get $yb))
        (local.set $z2b (local.get $z1b)) (local.set $z1b (local.get $zb))
        (local.set $yb (f64x2.mul (local.get $zb)
          (f64x2.add (local.get $gainb) (f64x2.mul (local.get $stepb)
            (f64x2.splat (f64.convert_i32_u (i32.add (i32.sub (local.get $i) (local.get $start)) (i32.const 1))))))))
        (local.set $x2 (local.get $x1)) (local.set $x1 (local.get $x))
        (local.set $at (i32.add (local.get $out) (local.get $at)))
        (f64.store (local.get $at) (f64.add (f64.add (f64.add (f64.add (f64.load (local.get $at)) (f64x2.extract_lane 0 (local.get $ya))) (f64x2.extract_lane 1 (local.get $ya))) (f64x2.extract_lane 0 (local.get $yb))) (f64x2.extract_lane 1 (local.get $yb))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br_if $samples (i32.lt_u (local.get $i) (local.get $to))))
      (local.set $gaina (local.get $nexta))
      (local.set $gainb (local.get $nextb))
      (local.set $gains (i32.add (local.get $gains) (i32.const 32)))
      (local.set $start (local.get $to))
      (br_if $blocks (i32.lt_u (local.get $start) (local.get $n)))))
  (func (export "modes") (param $n i32) (param $out i32) (param $coeff i32)
    (param $l0 f64) (param $l1 f64) (param $l2 f64) (param $l3 f64)
    (local $start i32) (local $to i32) (local $i i32) (local $at i32)
    (local $rea v128)
    (local $ima v128)
    (local $ca v128)
    (local $sa v128)
    (local $maska v128)
    (local $nexta v128)
    (local $reb v128)
    (local $imb v128)
    (local $cb v128)
    (local $sb v128)
    (local $maskb v128)
    (local $nextb v128)
    (local.set $rea (f64x2.replace_lane 1 (f64x2.splat (local.get $l0)) (local.get $l1)))
    (local.set $reb (f64x2.replace_lane 1 (f64x2.splat (local.get $l2)) (local.get $l3)))
    (loop $blocks
      (local.set $ca (v128.load offset=0 (local.get $coeff)))
      (local.set $cb (v128.load offset=16 (local.get $coeff)))
      (local.set $sa (v128.load offset=32 (local.get $coeff)))
      (local.set $sb (v128.load offset=48 (local.get $coeff)))
      (local.set $maska (v128.load offset=64 (local.get $coeff)))
      (local.set $maskb (v128.load offset=80 (local.get $coeff)))
      (local.set $rea (f64x2.mul (local.get $rea) (local.get $maska)))
      (local.set $ima (f64x2.mul (local.get $ima) (local.get $maska)))
      (local.set $reb (f64x2.mul (local.get $reb) (local.get $maskb)))
      (local.set $imb (f64x2.mul (local.get $imb) (local.get $maskb)))
      (local.set $to (i32.add (local.get $start) (i32.const 32)))
      (if (i32.gt_u (local.get $to) (local.get $n)) (then (local.set $to (local.get $n))))
      (local.set $i (local.get $start))
      (loop $samples
        (local.set $at (i32.add (local.get $out) (i32.shl (local.get $i) (i32.const 3))))
        (f64.store (local.get $at) (f64.add (f64.add (f64.add (f64.add (f64.load (local.get $at)) (f64x2.extract_lane 0 (local.get $ima))) (f64x2.extract_lane 1 (local.get $ima))) (f64x2.extract_lane 0 (local.get $imb))) (f64x2.extract_lane 1 (local.get $imb))))
        (local.set $nexta (f64x2.sub (f64x2.mul (local.get $rea) (local.get $ca)) (f64x2.mul (local.get $ima) (local.get $sa))))
        (local.set $ima (f64x2.add (f64x2.mul (local.get $ima) (local.get $ca)) (f64x2.mul (local.get $rea) (local.get $sa))))
        (local.set $rea (local.get $nexta))
        (local.set $nextb (f64x2.sub (f64x2.mul (local.get $reb) (local.get $cb)) (f64x2.mul (local.get $imb) (local.get $sb))))
        (local.set $imb (f64x2.add (f64x2.mul (local.get $imb) (local.get $cb)) (f64x2.mul (local.get $reb) (local.get $sb))))
        (local.set $reb (local.get $nextb))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br_if $samples (i32.lt_u (local.get $i) (local.get $to))))
      (local.set $coeff (i32.add (local.get $coeff) (i32.const 96)))
      (local.set $start (local.get $to))
      (br_if $blocks (i32.lt_u (local.get $start) (local.get $n))))))`

if (process.argv[2] === '--kernel-wat') {
  console.log(KERNEL_WAT)
  process.exit(0)
}

const MODELS = join(import.meta.dirname, '../../models')
const BANDS = Array.from({ length: 27 }, (_, k) => Math.round(40 * 2 ** (k / 3)))
/** two sections of this Q pass a third of an octave between the −3 dB points */
const Q = 2.78
const TIMES = [0, 0.002, 0.005, 0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 5.12, 7.5]
const DYNAMICS = ['pp', 'mf', 'ff'] as const
const FLOOR = -90
/** Corrections of a table by measuring its own render (leakage between bands). */
const PASSES = 4

/** Each band's power for the synthesizer's uniform noise in [−1, 1). */
const NOISE = BANDS.map((f) => {
  const rng = mulberry32(7)
  const x = Float64Array.from({ length: 4 * SR }, () => 2 * rng.next() - 1)
  bandpass(x, f, Q, SR)
  let s = 0
  for (let i = SR; i < x.length; i++) s += x[i]! * x[i]!
  return s / (x.length - SR)
})

/** Removes everything below `hz` (fourth order) from a copy of `x`. */
function highpass(x: Float64Array, hz: number) {
  const y = x.slice()
  biquad(y, 'highpass', hz, Math.SQRT1_2, SR)
  biquad(y, 'highpass', hz, Math.SQRT1_2, SR)
  return y
}

/** The sample where the stroke starts: 1 ms above 200 Hz within 20 dB of the loudest. */
function attack(x: Float64Array) {
  const y = highpass(x, 200)
  const w = Math.round(0.001 * SR)
  const power: number[] = []
  for (let i = 0; i + w <= y.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += y[j]! * y[j]!
    power.push(s)
  }
  const top = Math.max(...power)
  return Math.max(0, (power.findIndex((p) => p >= top / 100) - 1) * w)
}

interface Measured {
  /** `[band][time]` dB of power per unit noise power, the loudest point at 0 */
  table: number[][]
  /** the loudest point before levelling, dB */
  top: number
  /** the recording from its attack, rumble removed */
  x: Float64Array
}

/** The recording's band levels over time. */
export function measure(recording: Float64Array, hz: number): Measured {
  const clean = hz > 0 ? highpass(recording, hz) : recording
  const x = clean.subarray(attack(clean))
  const table = BANDS.map((f, b) => {
    const y = x.slice()
    bandpass(y, f, Q, SR)
    const noise = NOISE[b]!
    return TIMES.map((t) => {
      const half = Math.max(0.001, 0.3 * t)
      const from = Math.max(0, Math.round((t - half) * SR))
      const to = Math.min(y.length, Math.round((t + half) * SR))
      if (to <= from) return -Infinity
      let s = 0
      for (let i = from; i < to; i++) s += y[i]! * y[i]!
      return 10 * Math.log10(s / (to - from) / noise + 1e-30)
    })
  })
  const top = Math.max(...table.flat())
  return { table: table.map((row) => row.map((v) => Math.max(FLOOR, Math.round(v - top)))), top, x }
}

/** The mean (dB) of several strokes' measurements, with the loudest stroke's signal. */
function average(list: Measured[]): Measured {
  const loudest = list.reduce((a, b) => (b.top > a.top ? b : a))
  if (list.length === 1) return loudest
  const table = loudest.table.map((row, b) =>
    row.map((_, k) => Math.round(list.reduce((s, m) => s + m.table[b]![k]!, 0) / list.length)),
  )
  return { table, top: list.reduce((s, m) => s + m.top, 0) / list.length, x: loudest.x }
}

const FRAME = 4096
const HOP = 256

/** Magnitude spectra (dB of a sine's amplitude) of Hann frames centred every HOP from 0. */
function frames(x: Float64Array, seconds: number) {
  const w = hann(FRAME)
  const out: Float64Array[] = []
  for (let c = 0; c < Math.min(x.length, seconds * SR); c += HOP) {
    const re = new Float64Array(FRAME)
    const im = new Float64Array(FRAME)
    for (let i = 0; i < FRAME; i++) re[i] = (x[c - FRAME / 2 + i] ?? 0) * w[i]!
    fft(re, im)
    // a sine of amplitude A peaks at A·FRAME/4 under a Hann window
    out.push(
      Float64Array.from(
        { length: FRAME / 2 },
        (_, k) => 20 * Math.log10((4 * Math.hypot(re[k]!, im[k]!)) / FRAME + 1e-12),
      ),
    )
  }
  return out
}

/** The peak near bin `bin` (within `half` bins): fractional bin and dB, by a parabola. */
function peakNear(db: Float64Array, bin: number, half: number) {
  let best = Math.max(1, Math.round(bin - half))
  for (let k = best; k <= Math.min(db.length - 2, Math.round(bin + half)); k++)
    if (db[k]! > db[best]!) best = k
  const [a, b, c] = [db[best - 1]!, db[best]!, db[best + 1]!]
  const d = a - 2 * b + c
  const shift = d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0
  return { bin: best + shift, db: b - 0.25 * (a - c) * shift }
}

/**
 * The `count` loudest spectral peaks below `maxHz` over 20-250 ms that stand at least
 * `prominence` dB above the spectrum's median around them (a sixth of an octave, at least
 * eight bins either side).
 */
function findModes(x: Float64Array, count: number, maxHz: number, prominence: number): number[] {
  const spectra = frames(x, 0.25).slice(Math.round((0.02 * SR) / HOP))
  const mean = Float64Array.from(spectra[0]!, (_, k) => {
    let s = 0
    for (const f of spectra) s += 10 ** (f[k]! / 10)
    return 10 * Math.log10(s / spectra.length)
  })
  const hz = (bin: number) => (bin * SR) / FRAME
  const found: { f: number; db: number }[] = []
  for (let k = 2; hz(k) < maxHz; k++) {
    if (mean[k]! < mean[k - 1]! || mean[k]! < mean[k + 1]!) continue
    const lo = Math.max(1, Math.min(k - 8, Math.round(k * 2 ** (-1 / 6))))
    const hi = Math.max(k + 9, Math.round(k * 2 ** (1 / 6)) + 1)
    const around = [...mean.slice(lo, hi)].sort((a, b) => a - b)
    if (mean[k]! - around[around.length >> 1]! < prominence) continue
    const p = peakNear(mean, k, 1)
    found.push({ f: hz(p.bin), db: p.db })
  }
  found.sort((a, b) => b.db - a.db)
  const kept: number[] = []
  for (const m of found)
    if (kept.length < count && kept.every((f) => Math.abs(Math.log2(m.f / f)) > 1 / 12))
      kept.push(m.f)
  return kept.sort((a, b) => a - b)
}

/**
 * One mode near `f` in `x`: as in BandModel.modes, its level in the table's dB; null if
 * it cannot be followed for 30 ms. A drum's pitch only falls after the stroke.
 */
function trackMode(x: Float64Array, f: number, top: number): Mode | null {
  const spectra = frames(x, 2)
  const times = spectra.map((_, i) => (i * HOP) / SR)
  const bin = (f * FRAME) / SR
  const track = spectra.map((s) => {
    const p = peakNear(s, bin * 1.03, Math.max(1, bin * 0.08))
    return { f: (p.bin * SR) / FRAME, db: p.db }
  })
  const loudest = Math.max(...track.map((t) => t.db))
  let end = track.findIndex((t, i) => times[i]! > 0.03 && t.db < loudest - 40)
  if (end < 0) end = track.length
  const fitted = track
    .slice(0, end)
    .map((t, i) => ({ t: times[i]!, ...t }))
    .filter((p) => p.t >= 0.03)
  if (fitted.length < 4) return null
  const n = fitted.length
  const st = fitted.reduce((s, p) => s + p.t, 0)
  const sd = fitted.reduce((s, p) => s + p.db, 0)
  const stt = fitted.reduce((s, p) => s + p.t * p.t, 0)
  const std = fitted.reduce((s, p) => s + p.t * p.db, 0)
  const slope = (n * std - st * sd) / (n * stt - st * st)
  const t60 = Math.min(30, Math.max(0.02, -60 / Math.min(-1e-3, slope)))
  const db0 = Math.min(loudest + 6, (sd - slope * st) / n)
  const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? f
  const early = track.filter((_, i) => times[i]! >= 0.005 && times[i]! <= 0.03).map((t) => t.f)
  const late = fitted.slice(fitted.length >> 1).map((p) => p.f)
  const settled = median(late.length ? late : early)
  const start = Math.max(settled, median(early))
  // the time constant of the drop that fits the tracked frequency best
  let glide = 0.05
  let best = Infinity
  for (const tau of [0.01, 0.02, 0.04, 0.08, 0.16]) {
    let err = 0
    for (const p of fitted) err += (p.f - (settled + (start - settled) * Math.exp(-p.t / tau))) ** 2
    if (err < best) [best, glide] = [err, tau]
  }
  return [round(start, 1), round(settled, 1), glide, Math.round(db0 - top), round(t60, 3)]
}

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits

/**
 * The table whose render (with `modes`) measures as `target`: band filters overlap, so a
 * quiet band also hears its loud neighbours and the modes; each pass moves the table by
 * what its render missed.
 */
function fit(target: number[][], modes: Mode[]): number[][] {
  const model: BandModel = { bands: BANDS, q: Q, times: TIMES, variants: {} }
  let table = target.map((row) => row.slice())
  for (let pass = 0; pass < PASSES; pass++) {
    const seconds = Math.max(0.5, tableSeconds(model, table, 1))
    const render = renderBands(
      model,
      table,
      modes,
      1,
      SR,
      Math.round(seconds * SR),
      mulberry32(1),
      0.5,
    )
    const got = measure(render, 0).table
    table = table.map((row, b) =>
      row.map((v, k) => Math.max(FLOOR, Math.min(20, v + target[b]![k]! - got[b]![k]!))),
    )
  }
  return table.map((row) => row.map(Math.round))
}

function main(argv: string[]) {
  const [instrument, name] = argv
  if (!instrument || !name)
    throw new Error('usage: bands.ts <instrument> <model name> [--highpass 40] [--modes 0] …')
  const option = (flag: string, fallback: number) => {
    const at = argv.indexOf(flag)
    return at < 0 ? fallback : Number(argv[at + 1])
  }
  const hz = option('--highpass', 40)
  const count = option('--modes', 0)
  const maxHz = option('--max-hz', 1500)
  const prominence = option('--prominence', 6)
  const variants: Record<string, number[][][]> = {}
  const modes: Record<string, number[][][]> = {}
  const notes = corpusIndex(instrument)
  const keys = [...new Set(notes.map((n) => n.source.split(`.${n.dynamic}`)[0]!))]
  for (const key of keys) {
    const mine = notes.filter((n) => n.source.startsWith(`${key}.`))
    // a missing dynamic takes the nearest one measured
    // one table for a variant recorded at one strength; else a missing dynamic takes mf
    const recorded = DYNAMICS.filter((d) => mine.some((n) => n.dynamic === d))
    // several strokes of one variant and dynamic are averaged (in dB); the loudest one
    // carries the modes
    const measured = (recorded.length === 1 ? recorded : DYNAMICS).map((dynamic) => {
      const exact = mine.filter((n) => n.dynamic === dynamic)
      const strokes = exact.length ? exact : mine.filter((n) => n.dynamic === 'mf')
      return average(
        (strokes.length ? strokes : mine).map((n) => measure(corpusAudio(instrument, n), hz)),
      )
    })
    // the modes are found in the loudest stroke and followed in the others
    const frequencies = count ? findModes(measured.at(-1)!.x, count, maxHz, prominence) : []
    const tracked = measured.map((m) => frequencies.map((f) => trackMode(m.x, f, m.top)))
    // a mode is kept if every dynamic follows it, and once if two follow the same peak
    const kept = frequencies.flatMap((_, i) => {
      const all = tracked.map((list) => list[i])
      if (all.some((mode) => !mode)) return []
      const settled = all.at(-1)![1]!
      const twin = frequencies.slice(0, i).some((__, j) => {
        const other = tracked.at(-1)![j]
        return other && tracked.every((list) => list[j]) && Math.abs(other[1]! / settled - 1) < 0.02
      })
      return twin ? [] : [i]
    })
    modes[key] = tracked.map((list) => kept.map((i) => list[i]!))
    variants[key] = measured.map((m, d) => fit(m.table, modes[key]![d]!))
    console.log(
      `${key}: modes at ${modes[key]!.at(-1)!
        .map((m) => m[1]!.toFixed(0))
        .join(', ')} Hz`,
    )
  }
  const model: BandModel = {
    bands: BANDS,
    q: Q,
    times: TIMES,
    variants,
    ...(count ? { modes } : {}),
  }
  const path = join(MODELS, `bands-${name}.json`)
  writeFileSync(path, JSON.stringify(model) + '\n')
  console.log(`${path}: ${keys.join(', ')}`)
}

if (process.argv[1]?.endsWith('bands.ts')) main(process.argv.slice(2))
