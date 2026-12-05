// SPDX-License-Identifier: Apache-2.0
/**
 * Pitch tracking for hum to score (docs/spec/music/hum.md › Analysis, steps 1 to 3): a
 * pYIN-style tracker. YIN's cumulative mean normalised difference gives each frame several
 * period candidates weighted by a Beta(2, 18) prior over thresholds; a hidden Markov model
 * over 20-cent bins (voiced and unvoiced) picks the most likely path.
 */

const F_MIN = 60
const F_MAX = 1200
const BIN_CENTS = 20
const MAX_STEP_BINS = 12 // 240 cents per frame
const SWITCH = 0.01 // voiced ↔ unvoiced per frame
const SILENCE_DB = -30 // below the loudest frame: no candidates
const N_BINS = Math.ceil((1200 * Math.log2(F_MAX / F_MIN)) / BIN_CENTS) + 1

export interface PitchTrack {
  /** seconds between frames; frame i is centred at i × hop */
  hop: number
  /** Hz per frame, 0 where unvoiced */
  f0: Float32Array
  /** the probability that the frame is voiced (the candidates' total) */
  voicing: Float32Array
  /** frame level in dB (RMS, 0 dB = full scale sine peak 1) */
  db: Float32Array
}

/** Low-pass (windowed sinc) and keep every `factor`-th sample. */
function decimate(input: Float32Array, factor: number): Float32Array {
  if (factor <= 1) return input
  const taps = 8 * factor + 1
  const half = (taps - 1) / 2
  const cutoff = 0.45 / factor
  const kernel = new Float32Array(taps)
  let sum = 0
  for (let k = 0; k < taps; k++) {
    const x = k - half
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x)
    const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (taps - 1))
    kernel[k] = sinc * w
    sum += kernel[k]!
  }
  for (let k = 0; k < taps; k++) kernel[k]! /= sum
  const out = new Float32Array(Math.floor(input.length / factor))
  for (let o = 0; o < out.length; o++) {
    const c = o * factor
    let acc = 0
    for (let k = 0; k < taps; k++) {
      const i = c + k - half
      if (i >= 0 && i < input.length) acc += kernel[k]! * input[i]!
    }
    out[o] = acc
  }
  return out
}

/** Beta(2, 18) over the thresholds 0.01 … 1.00, normalised. */
const PRIOR = (() => {
  const p = new Float64Array(100)
  let sum = 0
  for (let i = 0; i < 100; i++) {
    const s = (i + 1) / 100
    p[i] = s * (1 - s) ** 17
    sum += p[i]!
  }
  for (let i = 0; i < 100; i++) p[i]! /= sum
  return p
})()

const binOf = (f: number) => Math.round((1200 * Math.log2(f / F_MIN)) / BIN_CENTS)
const freqOf = (bin: number) => F_MIN * 2 ** ((bin * BIN_CENTS) / 1200)

interface Candidate {
  f: number
  p: number
}

/** The pYIN candidates of one frame: every dip of the CMNDF with the prior mass it collects. */
function frameCandidates(
  d: Float64Array,
  minLag: number,
  maxLag: number,
  rate: number,
): Candidate[] {
  // dips: local minima of d' in [minLag, maxLag]
  const dips: number[] = []
  for (let t = minLag; t <= maxLag; t++) if (d[t]! < d[t - 1]! && d[t]! <= d[t + 1]!) dips.push(t)
  if (!dips.length) return []
  const mass = new Float64Array(dips.length)
  let global = 0
  for (let k = 1; k < dips.length; k++) if (d[dips[k]!]! < d[dips[global]!]!) global = k
  for (let i = 0; i < 100; i++) {
    const s = (i + 1) / 100
    const k = dips.findIndex((t) => d[t]! < s)
    // no dip below the threshold: a small share goes to the deepest dip (pYIN's p_a)
    if (k < 0) mass[global]! += PRIOR[i]! * 0.01
    else mass[k]! += PRIOR[i]!
  }
  const out: Candidate[] = []
  for (let k = 0; k < dips.length; k++) {
    if (mass[k]! < 1e-4) continue
    const t = dips[k]!
    const a = d[t - 1]!
    const b = d[t]!
    const c = d[t + 1]!
    const den = a - 2 * b + c
    const shift = den > 0 ? Math.max(-1, Math.min(1, (0.5 * (a - c)) / den)) : 0
    const f = rate / (t + shift)
    if (f >= F_MIN && f <= F_MAX) out.push({ f, p: mass[k]! })
  }
  return out
}

/** Pitch per 10 ms frame of mono PCM. */
export function trackPitch(
  input: Float32Array,
  sampleRate: number,
  /** hears the share done, 0 to 1, about ten times */
  progress?: (share: number) => void,
): PitchTrack {
  const factor = Math.max(1, Math.floor(sampleRate / 8000))
  const x = decimate(input, factor)
  const rate = sampleRate / factor
  const hopN = Math.round(rate * 0.01)
  const hop = hopN / rate
  const w = Math.round(rate * 0.04)
  const minLag = Math.max(2, Math.floor(rate / F_MAX))
  const maxLag = Math.ceil(rate / F_MIN)
  const frames = Math.max(0, Math.floor(x.length / hopN) + 1)
  const db = new Float32Array(frames)
  const cands: Candidate[][] = []
  const d = new Float64Array(maxLag + 2)
  const off = Math.floor((w + maxLag) / 2)
  const pad = (i: number) => (i >= 0 && i < x.length ? x[i]! : 0)
  const frame = new Float64Array(w + maxLag + 2)
  for (let n = 0; n < frames; n++) {
    const start = n * hopN - off
    for (let j = 0; j < frame.length; j++) frame[j] = pad(start + j)
    let energy = 0
    for (let j = off - w / 2; j < off + w / 2; j++) energy += frame[Math.floor(j)]! ** 2
    db[n] = 10 * Math.log10(energy / w + 1e-12) + 3.01
  }
  let loudest = -Infinity
  for (let n = 0; n < frames; n++) loudest = Math.max(loudest, db[n]!)
  for (let n = 0; n < frames; n++) {
    // a share per tenth of the frames: the analysis' progress, for a caller that waits
    if (progress && n % Math.max(1, Math.ceil(frames / 10)) === 0) progress(n / frames)
    if (db[n]! < loudest + SILENCE_DB || db[n]! < -60) {
      cands.push([])
      continue
    }
    const start = n * hopN - off
    for (let j = 0; j < frame.length; j++) frame[j] = pad(start + j)
    d[0] = 1
    let running = 0
    for (let t = 1; t <= maxLag + 1; t++) {
      let s = 0
      for (let j = 0; j < w; j++) {
        const diff = frame[j]! - frame[j + t]!
        s += diff * diff
      }
      running += s
      d[t] = running > 0 ? (s * t) / running : 1
    }
    cands.push(frameCandidates(d, minLag, maxLag, rate))
  }
  return { hop, ...viterbi(cands), db }
}

/** The most likely voiced/unvoiced pitch path through the candidates. */
function viterbi(cands: Candidate[][]): { f0: Float32Array; voicing: Float32Array } {
  const frames = cands.length
  const S = 2 * N_BINS // [0, N): voiced bins, [N, 2N): unvoiced copies
  const f0 = new Float32Array(frames)
  const voicing = new Float32Array(frames)
  if (!frames) return { f0, voicing }
  // transition weights within the voiced bins: triangular over ±MAX_STEP_BINS
  const tri = new Float64Array(2 * MAX_STEP_BINS + 1)
  let triSum = 0
  for (let k = -MAX_STEP_BINS; k <= MAX_STEP_BINS; k++) {
    tri[k + MAX_STEP_BINS] = MAX_STEP_BINS + 1 - Math.abs(k)
    triSum += tri[k + MAX_STEP_BINS]!
  }
  const logTri = Array.from(tri, (v) => Math.log(v / triSum))
  const stay = Math.log(1 - SWITCH)
  const change = Math.log(SWITCH)
  const back = new Int16Array(frames * S)
  let prev = new Float64Array(S).fill(-Math.log(S))
  let cur = new Float64Array(S)
  const obs = new Float64Array(S)
  const exact = new Float64Array(N_BINS)
  const exactP = new Float64Array(N_BINS)
  const freqs: Float64Array[] = []
  for (let n = 0; n < frames; n++) {
    obs.fill(0)
    exact.fill(0)
    exactP.fill(0)
    let total = 0
    for (const c of cands[n]!) {
      const b = binOf(c.f)
      if (b < 0 || b >= N_BINS) continue
      obs[b]! += c.p
      total += c.p
      if (c.p > exactP[b]!) {
        exactP[b] = c.p
        exact[b] = c.f
      }
    }
    freqs.push(exact.slice())
    total = Math.min(1, total)
    voicing[n] = total
    const unvoiced = (1 - total) / N_BINS
    for (let b = 0; b < N_BINS; b++) {
      obs[b] = Math.log(obs[b]! / 1 + 1e-9)
      obs[b + N_BINS] = Math.log(unvoiced + 1e-9)
    }
    for (let b = 0; b < N_BINS; b++) {
      // into voiced bin b: from voiced bins near b (stay voiced) or unvoiced bins near b
      let best = -Infinity
      let arg = b
      const lo = Math.max(0, b - MAX_STEP_BINS)
      const hi = Math.min(N_BINS - 1, b + MAX_STEP_BINS)
      for (let a = lo; a <= hi; a++) {
        const t = logTri[a - b + MAX_STEP_BINS]!
        const v = prev[a]! + t + stay
        if (v > best) {
          best = v
          arg = a
        }
        const u = prev[a + N_BINS]! + t + change
        if (u > best) {
          best = u
          arg = a + N_BINS
        }
      }
      cur[b] = best + obs[b]!
      back[n * S + b] = arg
      // into unvoiced bin b: from the same bin, voiced or unvoiced
      const fromU = prev[b + N_BINS]! + stay
      const fromV = prev[b]! + change
      cur[b + N_BINS] = Math.max(fromU, fromV) + obs[b + N_BINS]!
      back[n * S + b + N_BINS] = fromU >= fromV ? b + N_BINS : b
    }
    // keep the numbers small
    let top = -Infinity
    for (let s = 0; s < S; s++) top = Math.max(top, cur[s]!)
    for (let s = 0; s < S; s++) cur[s]! -= top
    ;[prev, cur] = [cur, prev]
  }
  let state = 0
  for (let s = 1; s < S; s++) if (prev[s]! > prev[state]!) state = s
  for (let n = frames - 1; n >= 0; n--) {
    if (state < N_BINS) {
      // the exact candidate in this bin or a neighbour, else the bin's centre
      const row = freqs[n]!
      const near = [state, state - 1, state + 1].find((b) => b >= 0 && b < N_BINS && row[b]! > 0)
      f0[n] = near === undefined ? freqOf(state) : row[near]!
    }
    state = back[n * S + state]!
  }
  return { f0, voicing }
}
