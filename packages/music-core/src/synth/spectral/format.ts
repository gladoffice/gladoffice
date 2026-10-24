// SPDX-License-Identifier: Apache-2.0
/**
 * The spectral model format (docs/spec/music.md, Realism): per analysed note, the
 * partials (harmonic number, tuning deviation, a level envelope on a log-spaced time grid,
 * beating) and the noise residual as band levels on the same grid. Levels are dB re full
 * scale of the voice's unit-velocity output, mostly as whole-dB steps in four bits each, and
 * an envelope stops where it falls below the note's floor for good, so a note takes about
 * half a KB.
 *
 * Binary layout (little-endian):
 *
 *   "GSPM" u8 version u8 kind (0 decaying, 1 sustained)
 *   u8 grid count, u16 grid times (ms); u8 release-grid count, u16 times (ms)
 *   u8 band count, u16 band centres (Hz)
 *   u16 note count, then per note:
 *     u8 midi, u8 velocity × 100, i8 tuning (cents), f32 inharmonicity B, u8 sustain grid index (255: none),
 *     u8 vibrato rate (0.05 Hz), u8 vibrato depth (0.5 cents), u8 partial count, then per
 *     partial: u8 harmonic number, i8 deviation (0.5 cents), u8 beat depth (0.1 dB) and,
 *     when it is not 0, u8 beat rate (0.05 Hz) and u8 beat phase (2π/256); its envelope
 *     [and its release envelope when the release grid is not empty]
 *     then per band its envelope
 *
 * Version 6 adds a u8 carrier phase (2π/256) after each partial's deviation and
 * optionally appends a PNEQ spectral correction with a PKEY table (calibration.ts).
 * The held string models remain version 5.
 *
 * An envelope (see envelopeBytes) holds levels from 0 to −127.5 dB, the first to 0.5 dB and
 * the rest as whole-dB steps in nibbles; grid points past the stored ones are silent
 * (SILENT_DB).
 */

import { decodeCalibration, encodeCalibration, type SpectralCalibration } from './calibration'

export const SILENT_DB = -127.5

/** The default analysis grid (ms): fine at the attack, coarse in the decay. */
export const GRID_MS = [
  0, 2, 5, 10, 20, 35, 60, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000,
]
/** The default release grid (ms after the key is released) for held instruments. */
export const RELEASE_MS = [0, 10, 20, 35, 60, 100, 160, 250, 400, 630, 1000]

export interface SpectralPartial {
  /** harmonic number */
  k: number
  /** cents off the stiff-string series k·f·√((1 + B k²) / (1 + B)) */
  cents: number
  /** dB on the grid */
  env: Float64Array
  /** dB re the level at release, on the release grid (held instruments) */
  release?: Float64Array
  /** beating: rate (Hz), depth (± dB) and phase (radians) of a slow level modulation */
  beatHz: number
  beatDb: number
  beatPhase: number
  /** Measured sine phase at the attack (piano models); absent on the held models. */
  phase?: number
}

export interface SpectralNote {
  midi: number
  /** the velocity this dynamic plays at (pp 0.3, mf 0.6, ff 1) */
  velocity: number
  /** cents the recorded first partial lies off equal temperament (a piano's stretch) */
  tuning: number
  /** inharmonicity coefficient */
  b: number
  /** grid index a held note stays at while the key is down; -1 when it decays freely */
  sustain: number
  vibratoHz: number
  vibratoCents: number
  partials: SpectralPartial[]
  /** dB of the noise band's RMS per grid point, one array per band */
  noise: Float64Array[]
}

export interface SpectralModel {
  kind: 'decaying' | 'sustained'
  grid: number[]
  releaseGrid: number[]
  /** noise band centres (Hz) */
  bands: number[]
  notes: SpectralNote[]
  calibration?: SpectralCalibration
}

/**
 * `count` band centres from `low` to `high` Hz: log-spaced, but at least `gap` Hz apart, so
 * the low bands span several bins of the noise frame.
 */
export function bandCentres(count = 20, low = 100, high = 16000, gap = 250): number[] {
  const build = (ratio: number) => {
    const out = [low]
    while (out.length < count) out.push(Math.max(out.at(-1)! * ratio, out.at(-1)! + gap))
    return out
  }
  let [lo, hi] = [1, 2]
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2
    if (build(mid).at(-1)! > high) hi = mid
    else lo = mid
  }
  return build(lo).map(Math.round)
}

const MAGIC = 'GSPM'
const VERSION = 5

const toByte = (db: number) => Math.max(0, Math.min(255, Math.round(-2 * db)))
const ESCAPE = 8

/**
 * An envelope up to its last point at or above `floor` (later ones are silent): u8 n, the
 * first level as a byte (−v/2 dB), then n − 1 steps as signed nibbles of whole dB (high
 * nibble first, padded to a byte), each quantised against the level decoded so far so
 * errors do not add up; a step beyond ±7 dB is the nibble 8 and takes the next of the
 * bytes that follow the nibbles.
 */
function envelopeBytes(env: Float64Array, floor: number): number[] {
  let n = 0
  for (let i = 0; i < env.length; i++) if (env[i]! >= floor) n = i + 1
  if (!n) return [0]
  const nibbles: number[] = []
  const escapes: number[] = []
  let level = toByte(env[0]!)
  for (let i = 1; i < n; i++) {
    const target = toByte(env[i]!)
    const step = Math.round((level - target) / 2)
    if (Math.abs(step) <= 7) {
      nibbles.push(step & 15)
      level = Math.max(0, Math.min(255, level - 2 * step))
    } else {
      nibbles.push(ESCAPE)
      escapes.push(target)
      level = target
    }
  }
  if (nibbles.length % 2) nibbles.push(0)
  const packed: number[] = []
  for (let i = 0; i < nibbles.length; i += 2) packed.push((nibbles[i]! << 4) | nibbles[i + 1]!)
  return [n, toByte(env[0]!), ...packed, ...escapes]
}

/** The loudest partial level of a note (dB). */
export const notePeak = (note: SpectralNote) =>
  note.partials.reduce((m, p) => p.env.reduce((n, v) => Math.max(n, v), m), SILENT_DB)

/** Partials more than this far below a note's loudest partial are inaudible: left out. */
export const PARTIAL_RANGE_DB = 70
/** Noise bands more than this far below a note's loudest partial are left out. */
export const NOISE_RANGE_DB = 55

/**
 * The binary model. Envelope points below the note's floors (PARTIAL_RANGE_DB and
 * NOISE_RANGE_DB under its loudest partial), past an envelope's last point above it, are
 * dropped: they decode as silent and the voice would not play them.
 */
export function encodeModel(model: SpectralModel): Uint8Array {
  const bytes: number[] = []
  const u8 = (v: number) => bytes.push(Math.max(0, Math.min(255, Math.round(v))))
  const u16 = (v: number) => {
    const x = Math.max(0, Math.min(65535, Math.round(v)))
    bytes.push(x & 255, x >> 8)
  }
  const f32 = (v: number) => {
    const b = new Uint8Array(new Float32Array([v]).buffer)
    bytes.push(...b)
  }
  for (const c of MAGIC) bytes.push(c.charCodeAt(0))
  const phases = model.notes.some((note) =>
    note.partials.some((partial) => partial.phase !== undefined),
  )
  u8(phases || model.calibration ? 6 : VERSION)
  u8(model.kind === 'sustained' ? 1 : 0)
  u8(model.grid.length)
  model.grid.forEach(u16)
  u8(model.releaseGrid.length)
  model.releaseGrid.forEach(u16)
  u8(model.bands.length)
  model.bands.forEach(u16)
  u16(model.notes.length)
  for (const note of model.notes) {
    const floorDb = notePeak(note) - PARTIAL_RANGE_DB
    u8(note.midi)
    u8(note.velocity * 100)
    bytes.push(Math.max(-128, Math.min(127, Math.round(note.tuning))) & 255)
    f32(note.b)
    u8(note.sustain < 0 ? 255 : note.sustain)
    u8(note.vibratoHz / 0.05)
    u8(note.vibratoCents / 0.5)
    const partials = note.partials.slice(0, 255)
    u8(partials.length)
    for (const p of partials) {
      u8(p.k)
      bytes.push(Math.max(-128, Math.min(127, Math.round(p.cents * 2))) & 255)
      if (phases) u8((((((p.phase ?? 0) / (2 * Math.PI)) % 1) + 1) % 1) * 256)
      const depth = Math.min(255, Math.round(p.beatDb / 0.1))
      u8(p.beatHz > 0 ? depth : 0)
      if (p.beatHz > 0 && depth > 0) {
        u8(p.beatHz / 0.05)
        u8(((((p.beatPhase / (2 * Math.PI)) % 1) + 1) % 1) * 256)
      }
      bytes.push(...envelopeBytes(p.env, floorDb))
      if (model.releaseGrid.length)
        bytes.push(
          ...envelopeBytes(p.release ?? new Float64Array(model.releaseGrid.length), floorDb),
        )
    }
    for (const band of note.noise)
      bytes.push(...envelopeBytes(band, notePeak(note) - NOISE_RANGE_DB))
  }
  if (model.calibration) bytes.push(...encodeCalibration(model.calibration))
  return Uint8Array.from(bytes)
}

export class ModelFormatError extends Error {}

export function decodeModel(data: Uint8Array): SpectralModel {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let at = 0
  const need = (n: number) => {
    if (at + n > data.length) throw new ModelFormatError('spectral model: truncated')
  }
  const u8 = () => (need(1), data[at++]!)
  const i8 = () => (need(1), view.getInt8(at++))
  const u16 = () => (need(2), (at += 2), view.getUint16(at - 2, true))
  const f32 = () => (need(4), (at += 4), view.getFloat32(at - 4, true))
  const times = () => Array.from({ length: u8() }, u16)
  const envelope = (length: number) => {
    const n = u8()
    const env = new Float64Array(length).fill(SILENT_DB)
    if (!n) return env
    let level = u8()
    const packed = Array.from({ length: Math.ceil((n - 1) / 2) }, u8)
    const nibbles = Array.from(
      { length: n - 1 },
      (_, i) => (packed[i >> 1]! >> (i % 2 ? 0 : 4)) & 15,
    )
    const escapes = Array.from({ length: nibbles.filter((v) => v === ESCAPE).length }, u8)
    let e = 0
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        const nibble = nibbles[i - 1]!
        level =
          nibble === ESCAPE
            ? escapes[e++]!
            : Math.max(0, Math.min(255, level - 2 * (nibble > 7 ? nibble - 16 : nibble)))
      }
      if (i < length) env[i] = -level / 2
    }
    return env
  }
  const magic = String.fromCharCode(u8(), u8(), u8(), u8())
  if (magic !== MAGIC) throw new ModelFormatError('spectral model: bad magic')
  const version = u8()
  if (version !== VERSION && version !== 6)
    throw new ModelFormatError(`spectral model: version ${version}`)
  const kind = u8() === 1 ? 'sustained' : 'decaying'
  const grid = times()
  const releaseGrid = times()
  const bands = times()
  const notes: SpectralNote[] = Array.from({ length: u16() }, () => {
    const midi = u8()
    const velocity = u8() / 100
    const tuning = i8()
    const b = f32()
    const sustain = u8()
    const vibratoHz = u8() * 0.05
    const vibratoCents = u8() * 0.5
    const partials = Array.from({ length: u8() }, (): SpectralPartial => {
      const k = u8()
      const cents = i8() / 2
      const phase = version === 6 ? (u8() / 256) * 2 * Math.PI : undefined
      const beatDb = u8() * 0.1
      const beatHz = beatDb ? u8() * 0.05 : 0
      const beatPhase = beatDb ? (u8() / 256) * 2 * Math.PI : 0
      const env = envelope(grid.length)
      const release = releaseGrid.length ? envelope(releaseGrid.length) : undefined
      return {
        k,
        cents,
        env,
        release,
        beatHz,
        beatDb,
        beatPhase,
        ...(phase === undefined ? {} : { phase }),
      }
    })
    const noise = bands.map(() => envelope(grid.length))
    return {
      midi,
      velocity,
      tuning,
      b,
      sustain: sustain === 255 ? -1 : sustain,
      vibratoHz,
      vibratoCents,
      partials,
      noise,
    }
  })
  const calibration =
    version === 6 && at < data.length ? decodeCalibration(data.subarray(at)) : undefined
  if (!calibration && at !== data.length)
    throw new ModelFormatError('spectral model: trailing bytes')
  return { kind, grid, releaseGrid, bands, notes, ...(calibration ? { calibration } : {}) }
}
