// SPDX-License-Identifier: Apache-2.0
// Whisper's log-mel spectrogram of one 30 s window (whisper/audio.py, log_mel_spectrogram;
// docs/spec/stt.md, 2): 400-sample periodic Hann window, hop 160, reflect padding, power
// spectrum, Slaney mel filters (librosa's default, what mel_filters.npz holds), log10,
// floored 8 below the window's peak, then (x + 4) / 4.
import { fft } from '@gladoffice/audio-core/fft'

export const SAMPLE_RATE = 16_000
const N_FFT = 400
const HOP = 160
/** samples and mel frames in a window */
export const WINDOW_SAMPLES = 30 * SAMPLE_RATE
export const FRAMES = WINDOW_SAMPLES / HOP
const BINS = N_FFT / 2 + 1

const hzToMel = (hz: number) =>
  hz < 1000 ? (3 * hz) / 200 : 15 + (27 * Math.log(hz / 1000)) / Math.log(6.4)
const melToHz = (mel: number) => (mel < 15 ? (200 * mel) / 3 : 1000 * 6.4 ** ((mel - 15) / 27))

/** librosa.filters.mel(sr=16000, n_fft=400, n_mels), row-major [n_mels, 201] */
export function melFilters(nMels: number): Float32Array {
  const out = new Float32Array(nMels * BINS)
  const top = hzToMel(SAMPLE_RATE / 2)
  const points = Array.from({ length: nMels + 2 }, (_, i) => melToHz((top * i) / (nMels + 1)))
  for (let m = 0; m < nMels; m++) {
    const [lo, mid, hi] = [points[m]!, points[m + 1]!, points[m + 2]!]
    // Slaney's norm: each filter's area is the same
    const norm = 2 / (hi - lo)
    for (let k = 0; k < BINS; k++) {
      const hz = (k * SAMPLE_RATE) / N_FFT
      const w = Math.max(0, Math.min((hz - lo) / (mid - lo), (hi - hz) / (hi - mid)))
      out[m * BINS + k] = w * norm
    }
  }
  return out
}

/**
 * A 400-point DFT through Bluestein's chirp, so the shared radix-2 FFT does the work: a
 * zero-padded 512-point FFT would give other bins than Whisper was trained on.
 */
function dft400() {
  const n = N_FFT
  const m = 1024
  const wr = new Float64Array(n)
  const wi = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const angle = (Math.PI * ((i * i) % (2 * n))) / n
    wr[i] = Math.cos(angle)
    wi[i] = -Math.sin(angle)
  }
  const br = new Float64Array(m)
  const bi = new Float64Array(m)
  for (let i = 0; i < n; i++) {
    br[i] = wr[i]!
    bi[i] = -wi[i]!
    if (i) {
      br[m - i] = wr[i]!
      bi[m - i] = -wi[i]!
    }
  }
  fft(br, bi)
  const ar = new Float64Array(m)
  const ai = new Float64Array(m)
  /** the power of bins 0 … 200 of a real frame */
  return (frame: Float64Array, power: Float64Array) => {
    ar.fill(0)
    ai.fill(0)
    for (let i = 0; i < n; i++) {
      ar[i] = frame[i]! * wr[i]!
      ai[i] = frame[i]! * wi[i]!
    }
    fft(ar, ai)
    for (let i = 0; i < m; i++) {
      const r = ar[i]! * br[i]! - ai[i]! * bi[i]!
      ai[i] = ar[i]! * bi[i]! + ai[i]! * br[i]!
      ar[i] = r
    }
    fft(ar, ai, true)
    for (let k = 0; k < BINS; k++) {
      const r = ar[k]! * wr[k]! - ai[k]! * wi[k]!
      const im = ar[k]! * wi[k]! + ai[k]! * wr[k]!
      power[k] = r * r + im * im
    }
  }
}

let transform: ReturnType<typeof dft400> | null = null
const filters = new Map<number, Float32Array>()

/** the log-mel of up to 30 s of 16 kHz audio (zero-padded), row-major [n_mels, 3000] */
export function logMel(audio: Float32Array, nMels: number): Float32Array {
  transform ??= dft400()
  let bank = filters.get(nMels)
  if (!bank) filters.set(nMels, (bank = melFilters(nMels)))
  const half = N_FFT / 2
  const padded = new Float64Array(WINDOW_SAMPLES + N_FFT)
  padded.set(audio.subarray(0, WINDOW_SAMPLES), half)
  // torch.stft(center=True) reflects the edges
  for (let i = 1; i <= half; i++) {
    padded[half - i] = padded[half + i]!
    padded[half + WINDOW_SAMPLES - 1 + i] = padded[half + WINDOW_SAMPLES - 1 - i]!
  }
  const window = Float64Array.from(
    { length: N_FFT },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT),
  )
  const frame = new Float64Array(N_FFT)
  const power = new Float64Array(BINS)
  const out = new Float32Array(nMels * FRAMES)
  let peak = -Infinity
  for (let f = 0; f < FRAMES; f++) {
    for (let i = 0; i < N_FFT; i++) frame[i] = padded[f * HOP + i]! * window[i]!
    transform(frame, power)
    for (let m = 0; m < nMels; m++) {
      let sum = 0
      for (let k = 0; k < BINS; k++) sum += bank[m * BINS + k]! * power[k]!
      const value = Math.log10(Math.max(sum, 1e-10))
      out[m * FRAMES + f] = value
      if (value > peak) peak = value
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i]!, peak - 8) + 4) / 4
  return out
}
