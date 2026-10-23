// SPDX-License-Identifier: Apache-2.0
/** Harmonic spectral resynthesis for reeds, with tables at the analysed envelope knots. */
import type { VoiceInput } from './voice'
import { NOISE_RANGE_DB, PARTIAL_RANGE_DB, SILENT_DB, type SpectralModel } from '../spectral/format'
import { blend, dynamicPosition } from '../spectral/voice'
import { addShapedNoise, fft } from '../spectral/noise'

const SIZE = 512
const TAU = 2 * Math.PI
// Tables contain synthesized cycles, never recordings. Repeated notes reuse their
// deterministic reed phase; breath and vibrato still come from each event's rng.
const tableCache = new WeakMap<
  SpectralModel,
  Map<string, { tables: Float64Array[]; gain: number }>
>()

/** Linear interpolation in dB, holding the last measured sustain level. */
function level(grid: number[], values: Float64Array, t: number, last = grid.length - 1): number {
  if (t >= grid[last]!) return values[last]!
  if (t <= grid[0]!) return values[0]!
  let hi = 1
  while (hi < last && grid[hi]! < t) hi++
  const lo = hi - 1
  const u = (t - grid[lo]!) / (grid[hi]! - grid[lo]!)
  return values[lo]! + u * (values[hi]! - values[lo]!)
}

/**
 * Reeds are harmonic oscillators. Their analysed spectra become one-cycle tables;
 * crossfading adjacent envelope knots avoids running every partial at every sample.
 * The stochastic residual uses the shared spectral noise engine at the output rate.
 */
export function renderWind(model: SpectralModel, v: VoiceInput): Float64Array {
  const { f, midi, vel, hold, p, sr, n, rng } = v
  const note = blend(model, midi, dynamicPosition(model, vel, p.brightness))
  const out = new Float64Array(n)
  const holdMs = hold * 1000
  const sustain = note.sustain
  const endMs = (n * 1000) / sr
  const times = [...model.grid.filter((t) => t < Math.min(holdMs, model.grid[sustain]!))]
  if (model.grid[sustain]! < holdMs) times.push(model.grid[sustain]!)
  times.push(holdMs)
  for (const t of model.releaseGrid) if (t > 0 && holdMs + t < endMs) times.push(holdMs + t)
  times.push(endMs)

  const vibrato = note.vibratoCents * (p.vibrato ?? 1)
  const rate = vibrato ? note.vibratoHz * (0.95 + 0.1 * rng.next()) : 0
  const lfoPhase = vibrato ? TAU * rng.next() : 0
  let cached = tableCache.get(model)
  if (!cached) tableCache.set(model, (cached = new Map()))
  const key = `${midi}:${f}:${vel}:${p.brightness}:${hold}:${sr}:${n}`
  let entry = cached.get(key)
  if (entry) {
    cached.delete(key)
    cached.set(key, entry)
  } else {
    const tables = times.map((t) => {
      const re = new Float64Array(SIZE)
      const im = new Float64Array(SIZE)
      let sounding = false
      note.partials.forEach((partial) => {
        if (partial.k * f >= sr * 0.47) return
        let db = level(model.grid, partial.env, Math.min(t, holdMs), sustain)
        if (t > holdMs) db += level(model.releaseGrid, partial.release!, t - holdMs)
        if (db <= note.floor || t === endMs) return
        sounding = true
        const amplitude = 0.5 * 10 ** (db / 20)
        const k = partial.k
        im[k] = -amplitude
        im[SIZE - k] = -im[k]!
      })
      if (sounding) fft(re, im, true)
      return re
    })
    // Match the analysis RMS over the first half second, regardless of note duration:
    // normalizing a staccato note by its quiet attack alone would amplify that attack.
    const noiseWidth = model.bands.map(() => 0)
    for (let k = 1; k < 256; k++) {
      const hz = (k * sr) / 512
      let band = 0
      while (
        band + 1 < model.bands.length &&
        hz > Math.sqrt(model.bands[band]! * model.bands[band + 1]!)
      )
        band++
      noiseWidth[band]! += 2 / 512
    }
    let power = 0
    for (let t = 5; t < 500; t += 10) {
      for (const partial of note.partials) {
        if (partial.k * f >= sr * 0.47) continue
        const db = level(model.grid, partial.env, t, sustain)
        if (db > note.floor) power += 0.5 * 10 ** (db / 10)
      }
      note.noise.forEach((env, band) => {
        const db = level(model.grid, env, t, sustain)
        if (db > note.floor + PARTIAL_RANGE_DB - NOISE_RANGE_DB)
          power += noiseWidth[band]! * 10 ** (db / 10)
      })
    }
    entry = { tables, gain: 0.13 / Math.sqrt(power / 50) }
    cached.set(key, entry)
    // Reclaim the least recently used set rather than retaining every score's pitches.
    if (cached.size > 16) cached.delete(cached.keys().next().value!)
  }
  const { tables, gain } = entry

  let phase = 0
  let step = ((SIZE * f) / sr) % SIZE
  let segment = 0
  for (let i = 0; i < n; i++) {
    const ms = (1000 * i) / sr
    while (segment + 2 < times.length && ms > times[segment + 1]!) segment++
    const u = (ms - times[segment]!) / (times[segment + 1]! - times[segment]!)
    const k = Math.floor(phase)
    const next = (k + 1) & (SIZE - 1)
    const fraction = phase - k
    const a = tables[segment]!
    const b = tables[segment + 1]!
    const left = a[k]! + fraction * (a[next]! - a[k]!)
    const right = b[k]! + fraction * (b[next]! - b[k]!)
    out[i] = gain * (left + u * (right - left))
    if (vibrato && i % 64 === 0) {
      const t = i / sr
      const ramp = Math.max(0, Math.min(1, (t - 0.15) / 0.35))
      step =
        ((SIZE * f * 2 ** ((vibrato * ramp * Math.sin(TAU * rate * t + lfoPhase)) / 1200)) / sr) %
        SIZE
    }
    phase += step
    if (phase >= SIZE) phase -= SIZE
  }

  const floor = note.floor + PARTIAL_RANGE_DB - NOISE_RANGE_DB
  const gainDb = 20 * Math.log10(gain)
  addShapedNoise(
    out,
    model.bands,
    sr,
    (band, at) => {
      const ms = (1000 * at) / sr
      const db =
        level(model.grid, note.noise[band]!, Math.min(ms, holdMs), sustain) -
        (60 * Math.max(0, ms - holdMs)) / (1000 * p.release!)
      return db > floor && db > SILENT_DB ? db + gainDb : -Infinity
    },
    n,
    rng,
  )
  const fadeIn = Math.round(0.001 * sr)
  const fadeOut = Math.round(0.01 * sr)
  for (let i = 0; i < Math.min(n, fadeIn); i++) out[i] = out[i]! * (i / fadeIn)
  for (let i = 0; i < Math.min(n, fadeOut); i++) out[n - 1 - i] = out[n - 1 - i]! * (i / fadeOut)
  return out
}
