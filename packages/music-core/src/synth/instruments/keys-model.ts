// SPDX-License-Identifier: Apache-2.0
/** Measured free bar, plate and tine modes; parameter envelopes only, never audio. */
import type { Voice, VoiceInput } from './voice'
import { dataOf } from '../data'
import { addShapedNoise, fft } from '../spectral/noise'

/** Small numeric kernels stay hot independently of model selection and envelope setup. */
function addMode(
  out: Float64Array,
  from: number,
  to: number,
  hz: number,
  sr: number,
  phase: number,
  amplitude: number,
  gain: number,
) {
  const w = (2 * Math.PI * hz) / sr
  const cw = Math.cos(w) * gain
  const sw = Math.sin(w) * gain
  let c = amplitude * Math.cos(phase + from * w)
  let s = amplitude * Math.sin(phase + from * w)
  for (let i = from; i < to; i++) {
    out[i] = out[i]! + s
    const next = c * cw - s * sw
    s = s * cw + c * sw
    c = next
  }
}

function noiseSegment(
  out: Float64Array,
  from: number,
  to: number,
  b0: number,
  a1: number,
  a2: number,
  gain: number,
  step: number,
  state: number,
  z1: number,
  z2: number,
) {
  for (let i = from; i < to; i++) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    const x = (state >>> 0) / 2147483648 - 1
    const y = b0 * x + z1
    z1 = -a1 * y + z2
    z2 = -b0 * x - a2 * y
    out[i] = out[i]! + y * gain
    gain *= step
  }
  return [state, z1, z2] as const
}

function finish(out: Float64Array, attack: number, fade: number, level: number) {
  let peak = 0
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i]! * Math.min(1, i / attack, (out.length - 1 - i) / fade)
    peak = Math.max(peak, Math.abs(out[i]!))
  }
  const gain = level * (peak < 0.28 ? 0.28 / peak : peak > 0.65 ? 0.65 / peak : 1)
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * gain
}

export interface KeyMode {
  ratio: number
  env: number[]
}
export interface KeyNote {
  midi: number
  velocity: number
  modes: KeyMode[]
  noise: number[][]
}
export interface KeyModel {
  grid: number[]
  bands: number[]
  notes: KeyNote[]
}

/** GKM1: u16 grids/bands/count; u8 pitch/velocity/modes; f32 ratio; u8 -dB envelopes. */
export function encodeKeys(model: KeyModel): Uint8Array {
  const bytes = [71, 75, 77, 49]
  const u16 = (x: number) => bytes.push(x & 255, x >> 8)
  for (const list of [model.grid, model.bands]) {
    bytes.push(list.length)
    list.forEach(u16)
  }
  u16(model.notes.length)
  const envelope = (env: number[]) => {
    for (const db of env) bytes.push(Math.max(0, Math.min(127, Math.round(-db))))
  }
  for (const note of model.notes) {
    bytes.push(note.midi, Math.round(100 * note.velocity), note.modes.length)
    for (const mode of note.modes) {
      const f = new DataView(new ArrayBuffer(4))
      f.setFloat32(0, mode.ratio, true)
      bytes.push(...new Uint8Array(f.buffer))
      envelope(mode.env)
    }
    note.noise.forEach(envelope)
  }
  return Uint8Array.from(bytes)
}

export function decodeKeys(bytes: Uint8Array): KeyModel {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0
  const u8 = () => {
    if (at >= bytes.length) throw new Error('keys model: truncated parameters')
    return bytes[at++]!
  }
  const u16 = () => u8() | (u8() << 8)
  if (String.fromCharCode(u8(), u8(), u8(), u8()) !== 'GKM1')
    throw new Error('keys model: bad format')
  const grid = Array.from({ length: u8() }, u16)
  const bands = Array.from({ length: u8() }, u16)
  const envelope = () => Array.from({ length: grid.length }, () => -u8())
  const notes = Array.from({ length: u16() }, (): KeyNote => {
    const midi = u8()
    const velocity = u8() / 100
    const modes = Array.from({ length: u8() }, () => {
      const ratio = view.getFloat32(at, true)
      at += 4
      return { ratio, env: envelope() }
    })
    return { midi, velocity, modes, noise: bands.map(envelope) }
  })
  if (at !== bytes.length) throw new Error('keys model: trailing parameters')
  return { grid, bands, notes }
}

const cache = new WeakMap<Uint8Array, KeyModel>()
function keyModelOf(file: string): KeyModel {
  const bytes = dataOf(file)
  let model = cache.get(bytes)
  if (!model) {
    model = decodeKeys(bytes)
    cache.set(bytes, model)
  }
  return model
}

/** Bilinear pitch/dynamic interpolation; match nearby free modes by frequency ratio. */
function blend(model: KeyModel, midi: number, vel: number, brightness: number): KeyNote {
  const layers = [...new Set(model.notes.map((q) => q.velocity))].sort((a, b) => a - b)
  const velocity = Math.max(layers[0]!, Math.min(layers.at(-1)!, vel + (brightness - 0.5) * 0.7))
  const upper = layers.findIndex((x) => x >= velocity)
  const hi = Math.max(0, upper)
  const lo = Math.max(0, hi - 1)
  const mix = hi === lo ? 0 : (velocity - layers[lo]!) / (layers[hi]! - layers[lo]!)
  const near: { note: KeyNote; weight: number }[] = []
  for (const [layer, w] of [
    [lo, 1 - mix],
    [hi, mix],
  ]) {
    if (!w) continue
    const notes = model.notes.filter((q) => q.velocity === layers[layer!])
    const above = notes.findIndex((q) => q.midi >= midi)
    const a = above < 0 ? notes.at(-1)! : notes[Math.max(0, above - 1)]!
    const b = above < 0 ? a : notes[above]!
    const t = a.midi === b.midi ? 0 : (midi - a.midi) / (b.midi - a.midi)
    if (t < 1) near.push({ note: a, weight: w! * (1 - t) })
    if (t > 0) near.push({ note: b, weight: w! * t })
  }
  if (near.length === 1) return near[0]!.note
  const sameMode = (a: number, b: number) =>
    Math.abs(a - 1) < 0.002 === Math.abs(b - 1) < 0.002 && Math.abs(Math.log(a / b)) < 0.035
  const modes: KeyMode[] = []
  const candidates = near.flatMap(({ note }) => note.modes).sort((a, b) => a.ratio - b.ratio)
  for (const candidate of candidates) {
    if (modes.some((m) => sameMode(m.ratio, candidate.ratio))) continue
    const env = model.grid.map(() => 0)
    let ratio = 0
    let weight = 0
    for (const c of near) {
      const mode = c.note.modes.find((m) => sameMode(m.ratio, candidate.ratio))
      for (let j = 0; j < env.length; j++) env[j] = env[j]! + c.weight * (mode?.env[j] ?? -100)
      if (mode) {
        ratio += c.weight * Math.log(mode.ratio)
        weight += c.weight
      }
    }
    modes.push({ ratio: Math.exp(ratio / weight), env })
  }
  const noise = model.bands.map((_, b) =>
    model.grid.map((_, j) => near.reduce((s, c) => s + c.weight * c.note.noise[b]![j]!, 0)),
  )
  return { midi, velocity, modes, noise }
}

function levelAt(grid: number[], env: number[], t: number): number {
  let j = 0
  while (j + 2 < grid.length && grid[j + 1]! < t) j++
  const a = grid[j]!
  const b = grid[j + 1]!
  const slope = (env[j + 1]! - env[j]!) / (b - a)
  return t <= b ? env[j]! + slope * (t - a) : env[j + 1]! + Math.min(-0.003, slope) * (t - b)
}

function addTables(
  out: Float64Array,
  a: Float64Array,
  b: Float64Array,
  from: number,
  to: number,
  step: number,
  span: number,
) {
  const size = a.length - 1
  let position = (from * step) % size
  let mix = 0
  const delta = 1 / span
  for (let i = from; i < to; i++) {
    const k = position | 0
    const fraction = position - k
    const x = a[k]! + (a[k + 1]! - a[k]!) * fraction
    const y = b[k]! + (b[k + 1]! - b[k]!) * fraction
    out[i] = out[i]! + x + (y - x) * mix
    mix += delta
    position += step
    if (position >= size) position -= size
  }
}

const cycles = new WeakMap<KeyNote, Map<string, Float64Array[]>>()

/** A quill's repeatable displacement sets the phases; cycles die with the model note. */
function addHarmonics(out: Float64Array, note: KeyNote, grid: number[], v: VoiceInput) {
  const { f, sr, hold, p } = v
  const modes = note.modes
    .map((mode) => ({
      ...mode,
      k: Math.max(1, Math.round(mode.ratio)),
    }))
    .filter((mode) => mode.k * f < sr * 0.47)
  let size = 32
  const highest = Math.max(1, ...modes.map((mode) => mode.k))
  while (size < 4 * highest) size *= 2
  let bank = cycles.get(note)
  if (!bank) cycles.set(note, (bank = new Map()))
  const key = `${f}:${sr}`
  let tables = bank.get(key)
  if (!tables) {
    tables = grid.map((_, j) => {
      const re = new Float64Array(size)
      const im = new Float64Array(size)
      const power = new Float64Array(size / 2)
      for (const mode of modes) {
        const db = mode.env[j]!
        if (db < -85) continue
        power[mode.k] = power[mode.k]! + 10 ** (db / 10)
      }
      for (let k = 1; k < power.length; k++) {
        if (!power[k]) continue
        const x = (Math.PI * k) / size
        const interpolationGain = (Math.sin(x) / x) ** 2
        const amplitude = Math.sqrt(power[k]!) / (2 * interpolationGain)
        im[k] = -amplitude
        im[size - k] = amplitude
      }
      fft(re, im, true)
      const out = new Float64Array(size + 1)
      out.set(re)
      out[size] = out[0]!
      return out
    })
    bank.set(key, tables)
  }
  for (let j = 0; j + 1 < grid.length; j++) {
    const from = Math.round((grid[j]! * sr) / 1000)
    const to = Math.round((grid[j + 1]! * sr) / 1000)
    if (from >= out.length) break
    addTables(
      out,
      tables[j]!,
      tables[j + 1]!,
      from,
      Math.min(out.length, to),
      (f * size) / sr,
      to - from,
    )
  }
  const stop = Math.round(hold * sr)
  const loss = Math.exp(-Math.log(1000) / (p.release! * sr))
  let gain = 1
  for (let i = stop; i < out.length; i++) {
    out[i] = out[i]! * gain
    gain *= loss
  }
}

/** Independent bandpass noise, calibrated to each analysis band's white-noise variance. */
function addNoise(
  out: Float64Array,
  model: KeyModel,
  note: KeyNote,
  grid: number[],
  times: number[],
  v: VoiceInput,
) {
  const { sr, p, hold, rng } = v
  if (!p.noise) return
  const noiseDb = 20 * Math.log10(p.noise / 0.04)
  // Pool adjacent analysis bands by power: four excitation filters preserve the broad
  // mallet/comb spectrum without running a bank for the inaudible tail of each band.
  for (let band = 0; band < model.bands.length; band += 3) {
    const last = Math.min(model.bands.length - 1, band + 2)
    const hz = Math.min(sr * 0.45, Math.sqrt(model.bands[band]! * model.bands[last]!))
    const low = band ? Math.sqrt(model.bands[band - 1]! * model.bands[band]!) : 0
    const high =
      last + 1 < model.bands.length
        ? Math.sqrt(model.bands[last]! * model.bands[last + 1]!)
        : sr / 2
    const env = model.grid.map((_, j) => {
      let power = 0
      for (let b = band; b <= last; b++) {
        const lo = b ? Math.sqrt(model.bands[b - 1]! * model.bands[b]!) : 0
        const above = model.bands[b + 1]
        const hi = Math.min(sr / 2, above ? Math.sqrt(model.bands[b]! * above) : Infinity)
        // at a low sample rate the top band starts above sr / 2: a negative width made NaN
        power += 10 ** (note.noise[b]![j]! / 10) * Math.max(0, hi - lo)
      }
      return 10 * Math.log10(power / (high - low))
    })
    const w = (2 * Math.PI * hz) / sr
    const alpha = (Math.sin(w) * (high - low)) / (2 * hz)
    const b0 = alpha / (1 + alpha)
    const a1 = (-2 * Math.cos(w)) / (1 + alpha)
    const a2 = (1 - alpha) / (1 + alpha)
    const scale = Math.sqrt((3 * (high - low)) / (sr / 2) / b0)
    let state = ((rng.next() * 4294967296) >>> 0) | 1
    let z1 = 0
    let z2 = 0
    for (let j = 0; j + 1 < times.length; j++) {
      const from = times[j]!,
        to = times[j + 1]!
      const db = (t: number) =>
        levelAt(grid, env, (t * 1000) / sr) +
        noiseDb -
        // The contact excites the modes; the modes carry the ringing after it.
        (Math.max(0, t / sr - 0.005) * 60) / (12 * p.attack!) -
        (Math.max(0, t / sr - hold) * 60) / p.release!
      const a = db(from),
        b = db(to)
      if (Math.max(a, b) < -75) {
        z1 = z2 = 0
        continue
      }
      const gain = scale * 10 ** (a / 20)
      const step = 10 ** ((b - a) / (20 * (to - from)))
      const end =
        b < -75 && a > -75
          ? Math.min(to, from + Math.ceil(((to - from) * (-75 - a)) / (b - a)))
          : to
      ;[state, z1, z2] = noiseSegment(out, from, end, b0, a1, a2, gain, step, state, z1, z2)
    }
  }
}

interface KeyOptions {
  harmonic?: boolean
  detailedNoise?: boolean
}

function renderKeys(model: KeyModel, v: VoiceInput, options: KeyOptions = {}): Float64Array {
  const { f, midi, vel, hold, p, n, sr, rng } = v
  const harmonic = options.harmonic ?? false
  const note = blend(model, midi, vel, p.brightness!)
  const grid = model.grid.map((ms) => (ms <= 35 ? ms : 35 + (ms - 35) * p.decay!))
  const out = new Float64Array(n)
  const holdN = Math.round(hold * sr)
  const times = [...new Set([0, ...grid.map((ms) => Math.round((ms * sr) / 1000)), holdN, n])]
    .filter((t) => t >= 0 && t <= n)
    .sort((a, b) => a - b)
  const damp = (t: number) => (Math.max(0, t / sr - hold) * 60) / p.release!
  const tilt =
    !harmonic && model.notes.every((q) => q.velocity === model.notes[0]!.velocity)
      ? (p.brightness! - 0.5) * 8
      : 0
  if (harmonic) addHarmonics(out, note, grid, v)
  else
    for (const mode of note.modes) {
      const hz = mode.ratio * f
      if (hz >= sr * 0.47) continue
      const phase = rng.next() * 2 * Math.PI
      for (let j = 0; j + 1 < times.length; j++) {
        const from = times[j]!
        const to = times[j + 1]!
        const color = tilt * Math.log2(mode.ratio)
        const a = levelAt(grid, mode.env, (from * 1000) / sr) - damp(from) + color
        const b = levelAt(grid, mode.env, (to * 1000) / sr) - damp(to) + color
        if (Math.max(a, b) < -85) continue
        const amplitude = 10 ** (a / 20)
        const gain = 10 ** ((b - a) / (20 * (to - from)))
        addMode(out, from, to, hz, sr, phase, amplitude, gain)
      }
    }
  if (options.detailedNoise) {
    const floor = Math.max(...note.modes.flatMap((mode) => mode.env)) - 45
    const gain = 20 * Math.log10(p.noise! / 0.04)
    addShapedNoise(
      out,
      model.bands,
      sr,
      (band, t) => {
        const db = levelAt(grid, note.noise[band]!, (t * 1000) / sr) - damp(t) + gain
        return db > floor ? db : -Infinity
      },
      n,
      rng,
    )
  } else addNoise(out, model, note, grid, times, v)
  const attack = Math.max(1, Math.round(p.attack! * sr))
  const fade = Math.min(n, Math.round(0.01 * sr))
  if (p.tremolo) {
    const w = (2 * Math.PI * p.tremoloRate!) / sr
    for (let from = 0; from < n; from += 64) {
      const to = Math.min(n, from + 64)
      let gain = 1 - (p.tremolo * (1 - Math.cos(from * w))) / 2
      const end = 1 - (p.tremolo * (1 - Math.cos(to * w))) / 2
      const step = (end - gain) / (to - from)
      for (let i = from; i < to; i++) {
        out[i] = out[i]! * gain
        gain += step
      }
    }
  }
  // Match the family's level while reserving headroom for the optional octave stop.
  finish(out, attack, fade, p.level!)
  return out
}

/** The cap also bounds allocation for an indefinitely held key. */
export function measuredKey(
  file: string,
  voice: Omit<Voice, 'data' | 'seconds' | 'render'>,
  options: KeyOptions = {},
): Voice {
  return {
    ...voice,
    data: [file],
    seconds: (p, hold) => Math.min(hold, 8) + Math.min(1, p.release!) + 0.01,
    render: (v) => renderKeys(keyModelOf(file), v, options),
  }
}
