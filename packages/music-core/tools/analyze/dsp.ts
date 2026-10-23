// SPDX-License-Identifier: Apache-2.0
/** FFT and short-time spectra for the instrument analysis tools. */

/** In-place radix-2 complex FFT; `re.length` must be a power of two. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size
    const wr = Math.cos(step)
    const wi = Math.sin(step)
    for (let start = 0; start < n; start += size) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < size / 2; k++) {
        const a = start + k
        const b = a + size / 2
        const tr = re[b]! * cr - im[b]! * ci
        const ti = re[b]! * ci + im[b]! * cr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
}

export const hann = (n: number) =>
  Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))

/**
 * Power spectra of Hann-windowed frames: `frames[t][k]` for bins 0..size/2, frame t
 * centred at `t · hop + size / 2` (samples past the end are zero).
 */
export function stft(x: Float64Array, size = 2048, hop = 512, frames?: number): Float64Array[] {
  const window = hann(size)
  const count = frames ?? Math.max(1, Math.ceil(x.length / hop))
  const out: Float64Array[] = []
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let t = 0; t < count; t++) {
    const start = t * hop
    for (let i = 0; i < size; i++) {
      re[i] = (x[start + i] ?? 0) * window[i]!
      im[i] = 0
    }
    fft(re, im)
    const power = new Float64Array(size / 2 + 1)
    for (let k = 0; k <= size / 2; k++) power[k] = re[k]! * re[k]! + im[k]! * im[k]!
    out.push(power)
  }
  return out
}

const hzToMel = (f: number) => 2595 * Math.log10(1 + f / 700)
const melToHz = (m: number) => 700 * (10 ** (m / 2595) - 1)

/** Triangular mel filters over FFT bins: `filters[b][k]`. */
export function melFilters(bands: number, size: number, sr: number, low = 30, high = 16000) {
  const edges = Array.from({ length: bands + 2 }, (_, i) =>
    melToHz(hzToMel(low) + ((hzToMel(high) - hzToMel(low)) * i) / (bands + 1)),
  )
  const binHz = sr / size
  return Array.from({ length: bands }, (_, b) => {
    const f = new Float64Array(size / 2 + 1)
    const [lo, mid, hi] = [edges[b]!, edges[b + 1]!, edges[b + 2]!]
    for (let k = 0; k <= size / 2; k++) {
      const hz = k * binHz
      f[k] = hz <= lo || hz >= hi ? 0 : hz <= mid ? (hz - lo) / (mid - lo) : (hi - hz) / (hi - mid)
    }
    return f
  })
}
