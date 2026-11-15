// SPDX-License-Identifier: Apache-2.0
/** Full-resolution, real-data rendering and track-gain-only level adjustment. */
import { readFile } from 'node:fs/promises'
import { renderScore, type MusicDoc, type StereoBuffer } from '@gladoffice/music-core'
import { loadDataFor, setDataSource } from '@gladoffice/music-core/data'
import { applyMaster, compressorFor } from '@gladoffice/music-core/synth/master'
import { mulberry32 } from '@gladoffice/music-core/synth/prng'

setDataSource(
  async (file) =>
    new Uint8Array(await readFile(new URL(`../../music-core/models/${file}`, import.meta.url))),
)

export interface Metrics {
  finite: boolean
  peakDb: number
  rmsDb: number
  samples: number
  seconds: number
}
export function measure(buffer: StereoBuffer): Metrics {
  let peak = 0
  let sum = 0
  let finite = true
  for (const channel of [buffer.left, buffer.right])
    for (const sample of channel) {
      if (!Number.isFinite(sample)) finite = false
      peak = Math.max(peak, Math.abs(sample))
      sum += sample * sample
    }
  return {
    finite,
    peakDb: 20 * Math.log10(peak),
    rmsDb: 10 * Math.log10(sum / (2 * buffer.left.length)),
    samples: buffer.left.length,
    seconds: buffer.left.length / buffer.sampleRate,
  }
}
export function levelFailure(metrics: Metrics): string | undefined {
  if (!metrics.finite) return 'non-finite samples'
  if (!Number.isFinite(metrics.rmsDb) || metrics.rmsDb < -90) return 'silent render'
  if (metrics.peakDb >= -0.5) return `peak ${metrics.peakDb.toFixed(3)} dBFS is not below -0.5`
  if (metrics.rmsDb < -20 || metrics.rmsDb > -13)
    return `RMS ${metrics.rmsDb.toFixed(3)} outside [-20, -13]`
}

export interface Balanced {
  doc: MusicDoc
  metrics: Metrics
  /** the piece as given (its stored gains), through its master */
  before: Metrics
  gains: { track: string; db: number }[]
}

interface Level {
  delta: number
  metrics: Metrics
}

/** The targeted level when it passes the gate, else the stored one when that passes. */
export function preferPassing(targeted: Level, stored: Level): Level | undefined {
  if (!levelFailure(targeted.metrics)) return targeted
  if (!levelFailure(stored.metrics)) return stored
  return undefined
}

function mixStems(stems: StereoBuffer[], doc: MusicDoc, original: number[]): StereoBuffer {
  const out = {
    sampleRate: stems[0]!.sampleRate,
    left: new Float32Array(stems[0]!.left.length),
    right: new Float32Array(stems[0]!.right.length),
  }
  stems.forEach((stem, t) => {
    const gain = 10 ** ((doc.tracks[t]!.mix.gainDb - original[t]!) / 20)
    for (let i = 0; i < out.left.length; i++) {
      out.left[i] = out.left[i]! + stem.left[i]! * gain
      out.right[i] = out.right[i]! + stem.right[i]! * gain
    }
  })
  return out
}

/** Search constant stem gains when equal peaks cannot fit a transient-heavy piano mix. */
function searchStemGains(
  stems: StereoBuffer[],
  doc: MusicDoc,
  original: number[],
  peaks: number[],
): StereoBuffer {
  const n = stems[0]!.left.length
  const channels = stems.flatMap((s) => [s.left, s.right])
  const width = Math.max(1, Math.ceil(n / 1024))
  const points = new Set<number>()
  // Keep each stem's largest transient in every temporal window, on both channels.
  for (let c = 0; c < 2; c++)
    for (const stem of stems) {
      const channel = c === 0 ? stem.left : stem.right
      for (let from = 0; from < n; from += width) {
        let at = from
        for (let i = from + 1; i < Math.min(n, from + width); i++)
          if (Math.abs(channel[i]!) > Math.abs(channel[at]!)) at = i
        points.add(c * n + at)
      }
    }
  const matrix = Float64Array.from(
    [...points].flatMap((point) => {
      const channel = Math.floor(point / n)
      return stems.map((_, t) => channels[t * 2 + channel]![point % n]!)
    }),
  )
  const count = stems.length
  const covariance = new Float64Array(count * count)
  let samples = 0
  for (let c = 0; c < 2; c++)
    for (let i = 0; i < n; i += 32) {
      for (let a = 0; a < count; a++)
        for (let b = 0; b <= a; b++)
          covariance[a * count + b] =
            covariance[a * count + b]! + channels[a * 2 + c]![i]! * channels[b * 2 + c]![i]!
      samples++
    }
  const crest = (gains: number[]) => {
    const weights = gains.map((g, i) => 10 ** ((g - original[i]!) / 20))
    let square = 0
    for (let a = 0; a < count; a++)
      for (let b = 0; b <= a; b++)
        square += weights[a]! * weights[b]! * covariance[a * count + b]! * (a === b ? 1 : 2)
    let peak = 0
    for (let row = 0; row < matrix.length; row += count) {
      let sample = 0
      for (let t = 0; t < count; t++) sample += matrix[row + t]! * weights[t]!
      peak = Math.max(peak, Math.abs(sample))
    }
    return peak / Math.sqrt(square / samples)
  }
  const audible = peaks.filter(Number.isFinite).sort((a, b) => a - b)
  const median = audible[Math.floor(audible.length / 2)]!
  const random = mulberry32(doc.seed)
  let best = [...original]
  let bestCrest = crest(best)
  for (const spread of [3, 6, 12, 18, 24])
    for (let trial = 0; trial < 384; trial++) {
      const strength = random.next() * 1.5
      const gains = original.map((gain, i) =>
        Number.isFinite(peaks[i])
          ? Math.max(
              -55,
              Math.min(
                6,
                gain + (median - peaks[i]!) * strength + (random.next() * 2 - 1) * spread,
              ),
            )
          : gain,
      )
      const value = crest(gains)
      if (value < bestCrest) {
        best = gains
        bestCrest = value
      }
    }
  doc.tracks.forEach((track, i) => (track.mix.gainDb = best[i]!))
  return mixStems(stems, doc, original)
}

/** Apply the unchanged master to a linear gain of the full render, checking every sample. */
function mastered(raw: StereoBuffer, doc: MusicDoc, delta: number): StereoBuffer {
  const scale = 10 ** (delta / 20)
  const left = Float32Array.from(raw.left, (x) => x * scale)
  const right = Float32Array.from(raw.right, (x) => x * scale)
  applyMaster(doc.master, left, right, raw.sampleRate)
  return { left, right, sampleRate: raw.sampleRate }
}

/**
 * One gain for every track that brings the mastered RMS to −16.5 dBFS (capped by a −0.65
 * dBFS peak). Without `target` a piece that already passes the gate keeps its gains.
 */
function commonGain(raw: StereoBuffer, doc: MusicDoc, target = false): Level {
  const initial = measure(mastered(raw, doc, 0))
  const stored = { delta: 0, metrics: initial }
  if (!levelFailure(initial) && !target) return stored
  if (!initial.finite || !Number.isFinite(initial.rmsDb)) throw new Error(levelFailure(initial))
  const drive = 10 ** (doc.master.driveDb / 20)
  const outputGain = 10 ** (doc.master.gainDb / 20)
  const rawPeak = 10 ** (measure(raw).peakDb / 20)
  const wantedPeak = 10 ** (-0.65 / 20) / outputGain
  const peakInput = doc.master.limiter && wantedPeak < 1 ? Math.atanh(wantedPeak) : wantedPeak
  // the compressor never lifts a sample above −1 dBFS, so the input peak still bounds the gain
  const compressing = !!compressorFor(doc.master, raw.sampleRate)
  const peakDb =
    doc.master.limiter && wantedPeak >= 1
      ? Infinity
      : 20 * Math.log10(peakInput / (rawPeak * drive))
  const quarter: StereoBuffer = {
    left: compressing ? raw.left.filter((_, i) => i % 4 === 0) : raw.left,
    right: compressing ? raw.right.filter((_, i) => i % 4 === 0) : raw.right,
    sampleRate: raw.sampleRate / 4,
  }
  let lo = Math.max(...doc.tracks.map((t) => -60 - t.mix.gainDb))
  let hi = Math.min(peakDb, ...doc.tracks.map((t) => 12 - t.mix.gainDb))
  for (let iteration = 0; iteration < 11; iteration++) {
    const db = (lo + hi) / 2
    let rms: number
    if (compressing) {
      // the compressor needs a continuous signal: master every 4th sample at a quarter of the
      // rate (its time constants scale with it). The acceptance gate below visits all samples.
      rms = measure(mastered(quarter, doc, db)).rmsDb
    } else {
      const scale = drive * 10 ** (db / 20)
      let sum = 0
      let count = 0
      // This samples only the gain search. The acceptance gate below visits all samples.
      for (const channel of [raw.left, raw.right])
        for (let i = 0; i < channel.length; i += 32) {
          const x = channel[i]! * scale
          const value = (doc.master.limiter ? Math.tanh(x) : x) * outputGain
          sum += value * value
          count++
        }
      rms = 10 * Math.log10(sum / count)
    }
    if (rms < -16.5) lo = db
    else hi = db
  }
  const delta = Math.floor(((lo + hi) / 2) * 1000) / 1000
  const level = { delta, metrics: measure(mastered(raw, doc, delta)) }
  return (target && preferPassing(level, stored)) || level
}

/**
 * Render `input` in full and fix its level with track gains only. `target` (the library's
 * re-balance) moves every piece to the library level, not only those outside the gate.
 */
export async function renderAndBalance(
  input: MusicDoc,
  { target = false }: { target?: boolean } = {},
): Promise<Balanced> {
  const doc = structuredClone(input)
  await loadDataFor(doc)
  const neutral = { ...doc.master, driveDb: 0, gainDb: 0, limiter: false, compression: 0 }
  // Uniform track gain scales both dry and reverb buses linearly, before the preserved
  // nonlinear master. Reuse the complete render for gain search instead of resynthesizing.
  let raw = renderScore({ ...doc, master: neutral })
  const before = measure(mastered(raw, doc, 0))
  let level = commonGain(raw, doc, target)
  if (levelFailure(level.metrics)) {
    // A transient-heavy stem can prevent common gain from meeting both limits. Render
    // the actual stems once, then try progressively more equal peak contributions.
    const stems = doc.tracks.map((track) =>
      renderScore({
        ...doc,
        master: neutral,
        tracks: doc.tracks.map((t) => ({
          ...t,
          mix: { ...t.mix, mute: t.mix.mute || t.id !== track.id },
        })),
      }),
    )
    const peaks = stems.map((stem) => measure(stem).peakDb)
    const audible = peaks.filter(Number.isFinite).sort((a, b) => a - b)
    const median = audible[Math.floor(audible.length / 2)]!
    const original = doc.tracks.map((t) => t.mix.gainDb)
    for (const strength of [0.5, 1, 1.5]) {
      doc.tracks.forEach((track, i) => {
        const adjustment = Number.isFinite(peaks[i]) ? (median - peaks[i]!) * strength : 0
        track.mix.gainDb = Math.max(-55, Math.min(6, original[i]! + adjustment))
      })
      raw = mixStems(stems, doc, original)
      level = commonGain(raw, doc)
      if (!levelFailure(level.metrics)) break
    }
    if (levelFailure(level.metrics)) {
      raw = searchStemGains(stems, doc, original, peaks)
      level = commonGain(raw, doc)
    }
  }
  const failure = levelFailure(level.metrics)
  if (failure) throw new Error(failure)
  doc.tracks.forEach((track) => (track.mix.gainDb += level.delta))
  return {
    doc,
    metrics: level.metrics,
    before,
    gains: doc.tracks.flatMap((t, i) => {
      const db = +(t.mix.gainDb - input.tracks[i]!.mix.gainDb).toFixed(3)
      return db ? [{ track: t.id, db }] : []
    }),
  }
}
