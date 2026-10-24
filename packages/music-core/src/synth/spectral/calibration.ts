// SPDX-License-Identifier: Apache-2.0
/** Small, smooth corrections fitted to the grand's spectral envelopes, never audio. */
export interface SpectralCalibration {
  pitches: number[]
  times: number[]
  frequencies: number[]
  /** pitch, dynamic (pp/mf/ff), time, frequency; dB */
  levels: Float64Array
  /** Per pitch/dynamic: measured inharmonicity and stretched tuning. */
  keys?: { pitches: number[]; b: Float64Array; tuning: Float64Array; levels: Float64Array }
}

export function bracket(grid: number[], value: number): [number, number, number] {
  if (value <= grid[0]!) return [0, 0, 0]
  for (let hi = 1; hi < grid.length; hi++)
    if (value <= grid[hi]!)
      return [hi - 1, hi, (value - grid[hi - 1]!) / (grid[hi]! - grid[hi - 1]!)]
  return [grid.length - 1, grid.length - 1, 0]
}

/** Fix pitch and dynamic once, leaving only a time/frequency surface per rendered note. */
export function calibrationFor(model: SpectralCalibration, midi: number, position: number) {
  const [lo, hi, t] = bracket(model.pitches, midi)
  const [dl, dh, u] = bracket([0, 1, 2], position)
  const stride = model.times.length * model.frequencies.length
  const levels = Float64Array.from({ length: stride }, (_, i) => {
    const at = (p: number, d: number) => model.levels[(p * 3 + d) * stride + i]!
    const a = at(lo, dl) * (1 - u) + at(lo, dh) * u
    const b = at(hi, dl) * (1 - u) + at(hi, dh) * u
    return a * (1 - t) + b * t
  })
  const times = model.times.map((ms) => Math.log1p(ms / 20))
  const frequencies = model.frequencies.map(Math.log2)
  return (ms: number, hz: number) => {
    const [a, b, t] = bracket(times, Math.log1p(ms / 20))
    const [c, d, u] = bracket(frequencies, Math.log2(hz))
    const n = frequencies.length
    const first = levels[a * n + c]! * (1 - u) + levels[a * n + d]! * u
    const last = levels[b * n + c]! * (1 - u) + levels[b * n + d]! * u
    return first * (1 - t) + last * t
  }
}

/** Measured key stiffness interpolates logarithmically; tuning is in cents. */
export function keyCalibration(model: SpectralCalibration, midi: number, position: number) {
  if (!model.keys) return undefined
  const [lo, hi, t] = bracket(model.keys.pitches, midi)
  const [dl, dh, u] = bracket([0, 1, 2], position)
  const mix = (values: Float64Array, log: boolean, stride = 1, index = 0) => {
    const at = (p: number, d: number) => {
      const value = values[(p * 3 + d) * stride + index]!
      return log ? Math.log2(Math.max(2 ** -32, value)) : value
    }
    return (
      (at(lo, dl) * (1 - u) + at(lo, dh) * u) * (1 - t) +
      (at(hi, dl) * (1 - u) + at(hi, dh) * u) * t
    )
  }
  return {
    b: 2 ** mix(model.keys.b, true),
    tuning: mix(model.keys.tuning, false),
    levels: Float64Array.from({ length: 6 }, (_, k) => mix(model.keys!.levels, false, 6, k)),
  }
}

/** PNEQ, counts, u8 MIDI pitches, u16 ms/Hz grids, then signed quarter-dB levels. */
export function encodeCalibration(model: SpectralCalibration): Uint8Array {
  const bytes = [
    80,
    78,
    69,
    81,
    model.pitches.length,
    model.times.length,
    model.frequencies.length,
    ...model.pitches,
  ]
  for (const value of [...model.times, ...model.frequencies]) bytes.push(value & 255, value >> 8)
  for (const db of model.levels) bytes.push(Math.max(-127, Math.min(127, Math.round(db * 4))) & 255)
  if (model.keys) {
    bytes.push(80, 75, 69, 89, model.keys.pitches.length, ...model.keys.pitches)
    for (let i = 0; i < model.keys.pitches.length * 3; i++) {
      const b = Math.max(
        0,
        Math.min(65535, Math.round((Math.log2(Math.max(2 ** -32, model.keys.b[i]!)) + 32) * 1024)),
      )
      bytes.push(
        b & 255,
        b >> 8,
        Math.max(-128, Math.min(127, Math.round(model.keys.tuning[i]!))) & 255,
      )
      for (let k = 0; k < 6; k += 2) {
        const level = (j: number) =>
          Math.max(-8, Math.min(7, Math.round(model.keys!.levels[i * 6 + j]! / 2))) & 15
        bytes.push((level(k) << 4) | level(k + 1))
      }
    }
  }
  return Uint8Array.from(bytes)
}

export function decodeCalibration(bytes: Uint8Array): SpectralCalibration {
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'PNEQ')
    throw new Error('invalid spectral calibration')
  const pitches = Array.from(bytes.subarray(7, 7 + bytes[4]!))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 7 + pitches.length
  const grid = (n: number) =>
    Array.from({ length: n }, () => {
      const value = view.getUint16(at, true)
      at += 2
      return value
    })
  const times = grid(bytes[5]!)
  const frequencies = grid(bytes[6]!)
  const count = pitches.length * 3 * times.length * frequencies.length
  const levels = Float64Array.from({ length: count }, (_, i) => view.getInt8(at + i) / 4)
  at += count
  let keys: SpectralCalibration['keys']
  if (at < bytes.length) {
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) !== 'PKEY')
      throw new Error('invalid piano key table')
    at += 4
    const keyPitches = Array.from(bytes.subarray(at + 1, at + 1 + bytes[at]!))
    at += 1 + keyPitches.length
    const b = new Float64Array(keyPitches.length * 3)
    const levels = new Float64Array(b.length * 6)
    const tuning = new Float64Array(b.length)
    for (let i = 0; i < b.length; i++) {
      b[i] = 2 ** (view.getUint16(at, true) / 1024 - 32)
      tuning[i] = view.getInt8(at + 2)
      at += 3
      for (let k = 0; k < 6; k += 2) {
        const packed = bytes[at++]!
        const level = (n: number) => (n >= 8 ? n - 16 : n) * 2
        levels[i * 6 + k] = level(packed >> 4)
        levels[i * 6 + k + 1] = level(packed & 15)
      }
    }
    keys = { pitches: keyPitches, b, tuning, levels }
  }
  if (at !== bytes.length) throw new Error('invalid spectral calibration length')
  return { pitches, times, frequencies, levels, ...(keys ? { keys } : {}) }
}
