// SPDX-License-Identifier: Apache-2.0
/** Harmonic spectral rendering for brass: small runtime tables share one phase and vibrato. */
import { blend, dynamicPosition, type BlendedNote } from '../spectral/voice'
import { fft } from '../spectral/noise'
import { NOISE_RANGE_DB, PARTIAL_RANGE_DB, type SpectralModel } from '../spectral/format'
import type { VoiceInput } from './voice'

interface Tables {
  key: string
  note: BlendedNote
  waves: Float64Array[]
  levels: number[]
  noise?: Float64Array[]
}

// Four players are the largest section. Replacing the oldest entry recycles their tables.
const compiled = new WeakMap<SpectralModel['notes'], Tables[]>()
const noiseFirst = Float64Array.from({ length: 512 }, (_, i) => {
  const u = i / 512
  return (1 - u) / Math.hypot(1 - u, u)
})
const noiseSecond = Float64Array.from({ length: 512 }, (_, i) => {
  const u = i / 512
  return u / Math.hypot(1 - u, u)
})
const noisePhases = Float64Array.from(
  { length: 512 },
  (_, k) => Math.PI * k * (k + 1) * 0.61803398875,
)

/** Linear interpolation of a dB envelope; the last point holds. */
function level(grid: number[], env: Float64Array, ms: number, sustain = grid.length - 1) {
  if (ms >= grid[sustain]!) return env[sustain]!
  for (let j = 1; j <= sustain; j++)
    if (ms <= grid[j]!) {
      const u = (ms - grid[j - 1]!) / (grid[j]! - grid[j - 1]!)
      return env[j - 1]! + u * (env[j]! - env[j - 1]!)
    }
  return env[0]!
}

/**
 * Brass partials are harmonics of the lip oscillation. Unlike stiff piano strings they
 * can share an inverse-FFT waveform table. Only parameter envelopes are stored on disk;
 * these tables are generated from envelopes. The event randomizes the common lip phase,
 * vibrato and noise; the harmonics share the lip phase, rather than piano-like beating.
 */
export function renderBrassSpectral(model: SpectralModel, v: VoiceInput, noiseGain = 1) {
  const { f, midi, vel, hold, p, sr, n, rng } = v
  const key = JSON.stringify([
    f,
    midi,
    vel,
    hold,
    sr,
    n,
    p.brightness,
    p.attack,
    p.release,
    noiseGain,
  ])
  const entries = compiled.get(model.notes) ?? []
  let entry = entries.find((value) => value.key === key)
  const note = entry?.note ?? blend(model, midi, dynamicPosition(model, vel, p.brightness))
  const sustain = Math.max(0, note.sustain)
  const end = (n * 1000) / sr
  const held = hold * 1000
  const times = [
    ...model.grid.filter((ms, j) => j <= sustain && ms < Math.min(held, end)),
    Math.min(held, end),
    ...model.releaseGrid
      .slice(1)
      .map((ms) => held + ms)
      .filter((ms) => ms < end),
    end,
  ]
  const partials = note.partials.filter((q) => q.k * f < Math.min(14_000, 0.45 * sr))
  const top = Math.max(1, ...partials.map((q) => q.k))
  let size = 128
  while (size <= 2 * top) size *= 2
  const dbAt = (env: Float64Array, release: Float64Array | undefined, ms: number) => {
    const db = level(model.grid, env, Math.min(ms, held), sustain)
    if (ms <= held) return db
    return (
      db +
      (release
        ? level(model.releaseGrid, release, ms - held)
        : (-60 * (ms - held)) / (p.release! * 1000))
    )
  }
  if (!entry) {
    const levels: number[] = []
    const waves = times.map((ms) => {
      const re = new Float64Array(size)
      const im = new Float64Array(size)
      let power = 0
      partials.forEach((q) => {
        const db = dbAt(q.env, q.release, ms)
        const a = db > note.floor ? 0.5 * 10 ** (db / 20) : 0
        power += 2 * a * a
        re[q.k] = a
        re[size - q.k] = re[q.k]!
        im[size - q.k] = -im[q.k]!
      })
      const rms = Math.sqrt(power)
      levels.push(Math.max(1e-8, rms))
      if (rms > 0) {
        for (let i = 0; i < size; i++) {
          re[i] = re[i]! / rms
          im[i] = im[i]! / rms
        }
      }
      fft(re, im, true)
      return re
    })
    entry = { key, note, waves, levels }
    entries.push(entry)
    if (entries.length > 4) entries.shift()
    compiled.set(model.notes, entries)
  }
  const { waves: tables, levels } = entry
  const out = new Float64Array(n)
  const phase0 = rng.next() * 2 * Math.PI
  const rate = p.vibratoRate! * (0.95 + 0.1 * rng.next())
  let phase = rng.next() * size
  let step = (size * f) / sr
  for (let j = 0; j + 1 < times.length; j++) {
    const lo = Math.round((times[j]! * sr) / 1000)
    const hi = Math.min(n, Math.round((times[j + 1]! * sr) / 1000))
    const a = tables[j]!
    const b = tables[j + 1]!
    let gain = levels[j]!
    const gainStep = (levels[j + 1]! / gain) ** (1 / Math.max(1, hi - lo))
    const mixStep = 1 / (hi - lo)
    for (let i = lo; i < hi; i++) {
      if (i % 64 === 0) {
        const t = i / sr
        const ramp = Math.max(0, Math.min(1, (t - 0.15) / 0.35))
        step =
          (size *
            f *
            2 ** ((p.vibratoDepth! * ramp * Math.sin(2 * Math.PI * rate * t + phase0)) / 1200)) /
          sr
      }
      const k = phase | 0
      const next = (k + 1) & (size - 1)
      const fraction = phase - k
      const x = a[k]! + fraction * (a[next]! - a[k]!)
      const y = b[k]! + fraction * (b[next]! - b[k]!)
      out[i] = gain * (x + (i - lo) * mixStep * (y - x))
      gain *= gainStep
      phase += step
      if (phase >= size) phase -= size
    }
  }
  if (noiseGain > 0) {
    const floor = note.floor + PARTIAL_RANGE_DB - NOISE_RANGE_DB
    const noiseSize = 1024
    const noiseTimes = [
      ...new Set([0, 20, 60, 160, 400, Math.min(held, model.grid[sustain]!), held]),
    ]
      .filter((ms) => ms <= held)
      .sort((a, b) => a - b)
    // A fixed diffuse phase basis; the event's random overlapping offsets animate it.
    const noiseWaves = (entry.noise ??= noiseTimes.map((ms) => {
      const re = new Float64Array(noiseSize)
      const im = new Float64Array(noiseSize)
      const gains = note.noise.map((env) => {
        const db = dbAt(env, undefined, ms)
        return db > floor ? 10 ** (db / 10) : 0
      })
      let band = 0
      for (let k = 1; k < noiseSize / 2; k++) {
        const hz = (k * sr) / noiseSize
        while (
          band + 1 < model.bands.length &&
          hz > Math.sqrt(model.bands[band]! * model.bands[band + 1]!)
        )
          band++
        const a = noiseGain * Math.sqrt(gains[band]! / noiseSize)
        re[k] = a * Math.cos(noisePhases[k]!)
        im[k] = a * Math.sin(noisePhases[k]!)
        re[noiseSize - k] = re[k]!
        im[noiseSize - k] = -im[k]!
      }
      fft(re, im, true)
      return re
    }))
    // Random overlapping offsets prevent a repeating noise cycle. Every grain is synthetic.
    let previous = 0
    let next = Math.floor(rng.next() * noiseSize)
    let segment = 0
    const heldSamples = hold * sr
    let from = 0
    let to = ((noiseTimes[1] ?? 0) * sr) / 1000
    let mixStep = to > from ? 1 / (to - from) : 0
    let a = noiseWaves[0]!
    let b = noiseWaves[1] ?? a
    let release = 1
    const releaseStep = 10 ** (-3 / (sr * p.release!))
    for (let i = 0; i < n; i++) {
      if (i % 512 === 0) {
        previous = next
        next = Math.floor(rng.next() * noiseSize)
      }
      while (segment + 2 < noiseTimes.length && i > to) {
        segment++
        from = to
        to = (noiseTimes[segment + 1]! * sr) / 1000
        mixStep = 1 / (to - from)
        a = b
        b = noiseWaves[segment + 1]!
      }
      const u = (Math.min(heldSamples, i) - from) * mixStep
      const first = (i + previous) & (noiseSize - 1)
      const second = (i + next) & (noiseSize - 1)
      const x = a[first]! + u * (b[first]! - a[first]!)
      const y = a[second]! + u * (b[second]! - a[second]!)
      if (i > heldSamples) release *= releaseStep
      const grain = i & 511
      out[i] = out[i]! + release * (noiseFirst[grain]! * x + noiseSecond[grain]! * y)
    }
  }
  const startFade = Math.max(1, Math.round(0.001 * sr))
  const endFade = Math.max(1, Math.round(0.01 * sr))
  for (let i = 0; i < Math.min(n, startFade); i++) out[i] = out[i]! * (i / startFade)
  for (let i = 0; i < Math.min(n, endFade); i++) out[n - 1 - i] = out[n - 1 - i]! * (i / endFade)
  return out
}
