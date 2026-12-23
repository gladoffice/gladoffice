// SPDX-License-Identifier: Apache-2.0
/**
 * The spectral voice (docs/spec/music.md, Realism): resynthesizes a note from the
 * analysed notes nearest in pitch and dynamic. Their partial and noise envelopes are
 * blended in dB. Piano modes use damped recurrences with exact AM sidebands; held
 * harmonic spectra use moving band-limited tables. Both have exponential envelopes.
 * The residual is shaped noise (noise.ts). Releasing the key damps a decaying instrument
 * (or plays the analysed
 * release of a held one). Randomness (partial phases, noise) comes only from the event's
 * `rng`.
 */
import type { ParamSpec, PresetGroup } from '../../model'
import type { Params, Voice, VoiceInput } from '../instruments/voice'
import {
  NOISE_RANGE_DB,
  PARTIAL_RANGE_DB,
  SILENT_DB,
  notePeak,
  type SpectralModel,
  type SpectralNote,
} from './format'
import { modelOf } from './models'
import { calibrationFor, keyCalibration } from './calibration'
import { copyBlock, oscillatorBlock } from './kernel'
import { addHarmonicTables } from './harmonics'
import { addShapedNoise } from './noise'

/** Grid time (ms) after which the `decay` parameter stretches the envelope. */
const DECAY_FROM_MS = 60
/** Notes above this MIDI pitch have no damper on a piano: release only fades them slowly. */
const UNDAMPED_FROM = 89
/** ms: when the partials' power sets the pitch heard */
const PITCH_MS = 100
const PITCH_PARTIALS = 8
const FADE_IN_S = 0.001
const FADE_OUT_S = 0.01
/** a slurred note's crossfade in from the previous one */
const LEGATO_FADE_S = 0.025
/** seconds a pizzicato sounds past its written length before the finger damps it */
const PIZZ_DAMP_S = 0.08
/** Samples per vibrato step (the partial frequencies are updated once per block). */
const BLOCK_BITS = 6
const BLOCK = 1 << BLOCK_BITS

// ── blending the nearest analysed notes ───────────────────────────────

export interface BlendedPartial {
  k: number
  cents: number
  env: Float64Array
  release?: Float64Array
  beatHz: number
  beatDb: number
  beatPhase: number
  phase?: number
}

export interface BlendedNote {
  tuning: number
  b: number
  sustain: number
  vibratoHz: number
  vibratoCents: number
  /** dB below which a level counts as silent */
  floor: number
  partials: BlendedPartial[]
  noise: Float64Array[]
}

/** Analysed notes and weights around `midi` at dynamic position `position` (layer index). */
export function corners(
  model: SpectralModel,
  midi: number,
  position: number,
): { note: SpectralNote; weight: number }[] {
  const layers = [...new Set(model.notes.map((n) => n.velocity))].sort((a, b) => a - b)
  const x = Math.max(0, Math.min(layers.length - 1, position))
  const low = Math.floor(x)
  const high = Math.min(layers.length - 1, low + 1)
  const out: { note: SpectralNote; weight: number }[] = []
  const layerWeights: [number, number][] =
    high === low
      ? [[low, 1]]
      : [
          [low, 1 - (x - low)],
          [high, x - low],
        ]
  for (const [layer, layerWeight] of layerWeights) {
    if (layerWeight <= 0) continue
    const notes = model.notes
      .filter((n) => n.velocity === layers[layer])
      .sort((a, b) => a.midi - b.midi)
    const above = notes.findIndex((n) => n.midi >= midi)
    const a = above < 0 ? notes.at(-1)! : above === 0 ? notes[0]! : notes[above - 1]!
    const b = above < 0 ? a : notes[above]!
    const t = b.midi === a.midi ? 0 : (midi - a.midi) / (b.midi - a.midi)
    if (1 - t > 0) out.push({ note: a, weight: layerWeight * (1 - t) })
    if (t > 0) out.push({ note: b, weight: layerWeight * t })
  }
  return out
}

/** The dynamic position (0 = softest layer) for velocity `vel` shifted by `brightness`. */
export function dynamicPosition(model: SpectralModel, vel: number, brightness = 0.5): number {
  const layers = [...new Set(model.notes.map((n) => n.velocity))].sort((a, b) => a - b)
  let x = 0
  if (vel >= layers.at(-1)!) x = layers.length - 1
  else
    for (let i = 0; i + 1 < layers.length; i++)
      if (vel >= layers[i]! && vel < layers[i + 1]!)
        x = i + (vel - layers[i]!) / (layers[i + 1]! - layers[i]!)
  return Math.max(0, Math.min(layers.length - 1, x + (brightness - 0.5) * 2))
}

/** The blend of the analysed notes nearest `midi` and the dynamic `position`. */
export function blend(model: SpectralModel, midi: number, position: number): BlendedNote {
  const near = corners(model, midi, position)
  const g = model.grid.length
  const r = model.releaseGrid.length
  const floors = near.map(({ note }) => notePeak(note) - PARTIAL_RANGE_DB)
  const floor = near.reduce((s, c, i) => s + c.weight * floors[i]!, 0)
  const top = near.reduce((best, c) => (c.weight > best.weight ? c : best), near[0]!)
  const ks = [...new Set(near.flatMap(({ note }) => note.partials.map((p) => p.k)))].sort(
    (a, b) => a - b,
  )
  const partials: BlendedPartial[] = []
  const layers = [...new Set(near.map(({ note }) => note.velocity))].map((velocity) =>
    near.filter(({ note }) => note.velocity === velocity),
  )
  const angular = (
    value: (note: SpectralNote) => number | undefined,
    strength = (_note: SpectralNote) => 1,
  ) => {
    const angles: { angle: number; weight: number }[] = []
    for (const layer of layers) {
      const present = layer.filter(({ note }) => value(note) !== undefined)
      if (!present.length) continue
      const first = value(present[0]!.note)!
      const total = present.reduce((sum, corner) => sum + corner.weight * strength(corner.note), 0)
      if (!total) continue
      const angle =
        first +
        present.reduce((sum, corner) => {
          const delta = value(corner.note)! - first
          return (
            sum +
            (corner.weight * strength(corner.note) * Math.atan2(Math.sin(delta), Math.cos(delta))) /
              total
          )
        }, 0)
      angles.push({ angle, weight: total })
    }
    if (!angles.length) return 0
    const first = angles[0]!.angle
    const total = angles.reduce((sum, item) => sum + item.weight, 0)
    return (
      first +
      angles.reduce((sum, item) => {
        const delta = item.angle - first
        return sum + (item.weight * Math.atan2(Math.sin(delta), Math.cos(delta))) / total
      }, 0)
    )
  }
  for (const k of ks) {
    const env = new Float64Array(g)
    const release = r ? new Float64Array(r) : undefined
    let cents = 0
    let centsWeight = 0
    let hasPhase = false
    let beatDb = 0
    let beatHzSum = 0
    near.forEach(({ note, weight }, c) => {
      const p = note.partials.find((q) => q.k === k)
      for (let j = 0; j < g; j++)
        env[j] = env[j]! + weight * Math.max(floors[c]!, p?.env[j] ?? -Infinity)
      if (release)
        for (let j = 0; j < r; j++)
          release[j] =
            release[j]! + weight * Math.max(-PARTIAL_RANGE_DB, p?.release?.[j] ?? -PARTIAL_RANGE_DB)
      if (p) {
        cents += weight * p.cents
        centsWeight += weight
        const beatWeight = weight * p.beatDb
        beatDb += beatWeight
        beatHzSum += beatWeight * p.beatHz
        if (p.phase !== undefined) {
          hasPhase = true
        }
      }
    })
    partials.push({
      k,
      cents: centsWeight ? cents / centsWeight : 0,
      env,
      release,
      beatHz: beatDb ? beatHzSum / beatDb : 0,
      beatDb,
      beatPhase: beatDb
        ? angular(
            (note) => {
              const partial = note.partials.find((p) => p.k === k)
              return partial?.beatDb ? partial.beatPhase : undefined
            },
            (note) => note.partials.find((p) => p.k === k)?.beatDb ?? 0,
          )
        : 0,
      ...(hasPhase
        ? { phase: angular((note) => note.partials.find((p) => p.k === k)?.phase) }
        : {}),
    })
  }
  const noise = model.bands.map((_, band) => {
    const env = new Float64Array(g)
    near.forEach(({ note, weight }, c) => {
      for (let j = 0; j < g; j++)
        env[j] = env[j]! + weight * Math.max(floors[c]!, note.noise[band]![j]!)
    })
    return env
  })
  const mix = (f: (n: SpectralNote) => number) =>
    near.reduce((s, { note, weight }) => s + weight * f(note), 0)
  return {
    tuning: mix((n) => n.tuning),
    b: model.kind === 'sustained' ? 0 : Math.exp(mix((n) => Math.log(Math.max(1e-7, n.b)))),
    sustain: top.note.sustain,
    vibratoHz: mix((n) => n.vibratoHz),
    vibratoCents: mix((n) => n.vibratoCents),
    floor,
    partials,
    noise,
  }
}

// ── envelopes as exponential segments ─────────────────────────────────

/**
 * Breakpoints (sample, dB) of one level envelope: the grid (stretched by `decay` after
 * DECAY_FROM_MS), held at the sustain point while the key is down for a held instrument,
 * then its release grid, or for a decaying one the free decay plus a damper of `damperT60`
 * seconds from the release on. Levels at or below `floor` are silent.
 */
function breakpoints(
  times: Float64Array,
  env: Float64Array,
  release: Float64Array | undefined,
  releaseTimes: Float64Array,
  sustain: number,
  holdN: number,
  n: number,
  damperT60: number,
  sr: number,
  floor: number,
): { at: number[]; db: number[] } {
  const g = times.length
  // A dropped grid point means silence. Keep that separate from an unclipped damper
  // slope, otherwise a vanished high mode hangs at the storage floor for seconds.
  if (sustain < 0) env = env.map((db) => (db <= floor ? -160 : db))
  // the free envelope at sample t, held at the sustain point for a held instrument
  const level = (t: number): number => {
    if (sustain >= 0 && t >= times[sustain]!) return env[sustain]!
    if (t <= times[0]!) return env[0]!
    for (let j = 1; j < g; j++)
      if (t <= times[j]!)
        return (
          env[j - 1]! +
          ((env[j]! - env[j - 1]!) * (t - times[j - 1]!)) / (times[j]! - times[j - 1]!)
        )
    // past the grid: the last segment's slope, at least 3 dB/s downwards
    const slope = Math.min((env[g - 1]! - env[g - 2]!) / (times[g - 1]! - times[g - 2]!), -3 / sr)
    return env[g - 1]! + slope * (t - times[g - 1]!)
  }
  const at: number[] = []
  const db: number[] = []
  const push = (t: number, v: number) => {
    at.push(t)
    db.push(sustain < 0 ? v : v <= floor ? SILENT_DB : v)
  }
  const useRelease = release && releaseTimes.length > 1
  for (let j = 0; j < g && times[j]! < Math.min(holdN, n); j++) push(times[j]!, level(times[j]!))
  if (holdN >= n) {
    push(n, level(n))
    return { at, db }
  }
  const atRelease = level(holdN)
  push(holdN, atRelease)
  if (useRelease) {
    for (let j = 1; j < releaseTimes.length && holdN + releaseTimes[j]! < n; j++)
      push(holdN + releaseTimes[j]!, atRelease + release[j]!)
    push(n, SILENT_DB)
    return { at, db }
  }
  // free decay plus the damper
  const damp = -60 / (damperT60 * sr)
  for (let j = 0; j < g; j++)
    if (times[j]! > holdN && times[j]! < n)
      push(times[j]!, level(times[j]!) + damp * (times[j]! - holdN))
  push(n, level(n) + damp * (n - holdN))
  return { at, db }
}

// ── synthesis ─────────────────────────────────────────────────────────

/** One partial: phase, beat and exponential envelope, advanced segment by segment. */
interface Oscillator {
  w0: number
  phase: number
  beatW: number
  beatPhase: number
  m: number
  a: number
  g: number
  db: number[]
  end: number
  raw: boolean
}

function oscillator(
  hz: number,
  phase: number,
  beatHz: number,
  beatDb: number,
  beatPhase: number,
  at: number[],
  db: number[],
  n: number,
  sr: number,
  floor: number,
  raw: boolean,
): Oscillator {
  const ratio = 10 ** (beatDb / 10)
  let last = -1
  for (let j = 0; j < db.length; j++) if (db[j]! > (raw ? floor : SILENT_DB)) last = j
  let end = at[Math.min(at.length - 1, last + 1)] ?? 0
  if (raw && last >= 0 && last + 1 < db.length && db[last + 1]! < db[last]!)
    end =
      at[last]! + ((at[last + 1]! - at[last]!) * (floor - db[last]!)) / (db[last + 1]! - db[last]!)
  return {
    w0: (2 * Math.PI * hz) / sr,
    phase,
    beatW: (2 * Math.PI * beatHz) / sr,
    beatPhase,
    m: beatHz > 0 ? (ratio - 1) / (ratio + 1) : 0,
    a: 0,
    g: 1,
    db,
    end: Math.min(n, Math.round(end)),
    raw,
  }
}

/**
 * A damped sinusoid obeys y[n+1] = 2g cos(w)y[n] - g²y[n-1]. Bake the exponential
 * envelope into this recurrence: one multiply pair per sample instead of rotating two
 * phasors and multiplying a separate envelope. Reinitialise at envelope/vibrato boundaries
 * from the accumulated phase, avoiding long-term recurrence drift near DC and Nyquist.
 * AM beating is exactly its carrier plus two sidebands, not a block approximation.
 */
function run(
  out: Float64Array,
  o: Oscillator,
  from: number,
  to: number,
  vibrato: Float64Array | null,
) {
  const g = o.g
  const gg = g * g
  let { phase, beatPhase, a } = o
  for (let lo = from; lo < to;) {
    const hi = vibrato ? Math.min(to, ((lo >> BLOCK_BITS) + 1) * BLOCK) : Math.min(to, lo + 4096)
    const count = hi - lo
    const w = o.w0 * (vibrato?.[lo >> BLOCK_BITS] ?? 1)
    const c = 2 * g * Math.cos(w)
    const y = a * Math.sin(phase)
    const previous = (a / g) * Math.sin(phase - w)
    const wp = w + o.beatW
    const wm = w - o.beatW
    const side = a * o.m * 0.5
    oscillatorBlock(
      out,
      lo,
      hi,
      c,
      gg,
      y,
      previous,
      2 * g * Math.cos(wp),
      side * Math.sin(phase + beatPhase),
      (side / g) * Math.sin(phase + beatPhase - wp),
      2 * g * Math.cos(wm),
      side * Math.sin(phase - beatPhase),
      (side / g) * Math.sin(phase - beatPhase - wm),
      !!o.m,
    )
    phase = (phase + w * count) % (2 * Math.PI)
    beatPhase = (beatPhase + o.beatW * count) % (2 * Math.PI)
    a *= g ** count
    lo = hi
  }
  o.phase = phase
  o.beatPhase = beatPhase
  o.a = a
}

/** Adds partials on the shared envelope times; silent tails do no oscillator work. */
function addPartials(
  out: Float64Array,
  oscillators: Oscillator[],
  at: number[],
  vibrato: Float64Array | null,
) {
  const level = (db: number) => (db <= SILENT_DB ? 0 : 10 ** (Math.max(db, -160) / 20))
  for (let j = 0; j + 1 < at.length; j++) {
    const lo = Math.round(at[j]!)
    const hi = Math.min(out.length, Math.round(at[j + 1]!))
    if (hi <= lo) continue
    for (const o of oscillators) {
      const to = Math.min(hi, o.end)
      if (to <= lo) continue
      const len = Math.round(at[j + 1]!) - lo
      o.a = o.raw ? Math.max(1e-30, 10 ** (o.db[j]! / 20)) : Math.max(level(o.db[j]!), 1e-8)
      o.g = o.raw
        ? 10 ** ((o.db[j + 1]! - o.db[j]!) / (20 * len))
        : (Math.max(level(o.db[j + 1]!), 1e-8) / o.a) ** (1 / len)
      run(out, o, lo, to, vibrato)
    }
  }
}

/**
 * Per-block frequency ratios of a player's vibrato: ±`cents` at about `hz`, fading in over
 * 0.35 s after `delay` seconds, its depth breathing slowly (±20 % at about 0.4 Hz) so it
 * is not a machine's.
 */
function vibratoRatios(
  n: number,
  sr: number,
  hz: number,
  cents: number,
  delay: number,
  rng: VoiceInput['rng'],
) {
  const blocks = Math.ceil(n / BLOCK) + 1
  const out = new Float64Array(blocks)
  const rate = hz * (0.95 + 0.1 * rng.next())
  const phase = rng.next() * 2 * Math.PI
  const drift = 0.3 + 0.2 * rng.next()
  const driftPhase = rng.next() * 2 * Math.PI
  for (let b = 0; b < blocks; b++) {
    const t = (b * BLOCK) / sr
    const ramp = Math.max(0, Math.min(1, (t - delay) / 0.35))
    const depth = cents * ramp * (1 + 0.2 * Math.sin(2 * Math.PI * drift * t + driftPhase))
    out[b] = 2 ** ((depth * Math.sin(2 * Math.PI * rate * t + phase)) / 1200)
  }
  return out
}

/** dB of breakpoints at sample `t` (linear in dB), for increasing `t` per band. */
function levelAt(
  { at, db }: { at: number[]; db: number[] },
  cursor: number[],
  band: number,
  t: number,
  raw = false,
): number {
  let j = cursor[band]!
  while (j + 2 < at.length && t > at[j + 1]!) j++
  cursor[band] = j
  const t0 = at[j]!
  const t1 = at[j + 1] ?? t0
  const d0 = db[j]!
  const d1 = db[j + 1] ?? d0
  if (!raw && d0 <= SILENT_DB && d1 <= SILENT_DB) return -Infinity
  const u = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 0
  return raw
    ? d0 + u * (d1 - d0)
    : Math.max(d0, -160) + u * (Math.max(d1, -160) - Math.max(d0, -160))
}

/** Optional expressive controls; absent options preserve all existing voices exactly. */
interface SpectralRenderOptions {
  note?: BlendedNote
  /** Per-64-sample pitch ratios, including vibrato and portamento. */
  pitchRatios?: Float64Array
  /** Samples per power-weighted harmonic in held wavetables (default 48). */
  tableResolution?: number
  /** Seconds of a separate bow stroke: a short one plays the recorded attack faster. */
  stroke?: number
}

/** s: a stroke this long or longer has the recorded attack */
const FULL_STROKE_S = 0.4
const strokePace = (stroke = FULL_STROKE_S) =>
  Math.max(0.25, Math.min(1, (stroke / FULL_STROKE_S) ** 2))

/** One note of `model` (see the module comment). */
export function renderSpectral(
  model: SpectralModel,
  v: VoiceInput,
  undampedFrom = Infinity,
  noiseGain = 1,
  options?: SpectralRenderOptions,
): Float64Array {
  const { f, midi, hold, vel, p, sr, n, rng } = v
  const out = new Float64Array(n)
  const position = dynamicPosition(model, vel, p.brightness ?? 0.5)
  const note = options?.note ?? blend(model, midi, position)
  // slurred into from the previous note (docs/spec/music.md, Schema 3): a held instrument
  // enters at its sustain level, without its attack
  const legato = v.previousMidi !== undefined && model.kind === 'sustained' && note.sustain > 0
  if (legato) {
    const flat = (env: Float64Array) => {
      const copy = Float64Array.from(env)
      copy.fill(env[note.sustain]!, 0, note.sustain)
      return copy
    }
    for (const partial of note.partials) partial.env = flat(partial.env)
    note.noise = note.noise.map(flat)
  }
  const keys = model.calibration && keyCalibration(model.calibration, midi, position)
  if (keys) {
    note.b = keys.b
    note.tuning = keys.tuning
    for (const partial of note.partials)
      if (partial.k <= 6)
        partial.env = partial.env.map((db) =>
          db <= note.floor ? db : db + keys.levels[partial.k - 1]!,
        )
  }
  const calibration = model.calibration ? calibrationFor(model.calibration, midi, position) : null
  if (calibration) {
    for (const partial of note.partials)
      partial.env.forEach((db, j) => {
        if (db <= note.floor) return
        partial.env[j] =
          db + calibration(model.grid[j]!, f * partial.k * Math.sqrt(1 + note.b * partial.k ** 2))
      })
    note.noise.forEach((env, band) =>
      env.forEach((db, j) => {
        if (db <= note.floor + PARTIAL_RANGE_DB - NOISE_RANGE_DB) return
        env[j] = db + calibration(model.grid[j]!, model.bands[band]!)
      }),
    )
  }
  const decay = p.decay ?? 1
  const pace = legato ? 1 : strokePace(options?.stroke)
  const stretch = (ms: number) =>
    ((ms <= DECAY_FROM_MS ? ms : DECAY_FROM_MS + (ms - DECAY_FROM_MS) * decay) / 1000) * sr * pace
  const times = Float64Array.from(model.grid, stretch)
  const releaseTimes = Float64Array.from(model.releaseGrid, (ms) => (ms / 1000) * sr)
  const holdN = Math.round(hold * sr)
  const releaseS = p.release ?? 0.3
  const sustain = model.kind === 'sustained' ? Math.max(0, note.sustain) : -1
  // a held instrument's vibrato: the parameters, else what the recordings had
  const vibratoCents = p.vibrato ?? note.vibratoCents
  const vibrato =
    options?.pitchRatios ??
    (model.kind === 'sustained' && vibratoCents > 0
      ? vibratoRatios(
          n,
          sr,
          p.vibratoRate ?? (note.vibratoHz || 5.5),
          vibratoCents,
          p.vibratoDelay ?? 0.15,
          rng,
        )
      : null)
  // Partial k sits at k·f·ratio_k (stiffness and its measured deviation). The pitch heard
  // (and a tuner's) follows the loud low partials, not a weak first one, so the ratios are
  // divided by their power-weighted mean over the first PITCH_PARTIALS at PITCH_MS; `stretch` keeps that much of the
  // recorded instrument's own tuning (a piano's stretched octaves), 0 is equal temperament.
  const ratios = note.partials.map((q) => Math.sqrt(1 + note.b * q.k * q.k) * 2 ** (q.cents / 1200))
  const at = Math.max(
    0,
    model.grid.findIndex((t) => t >= PITCH_MS),
  )
  let logSum = 0
  let weightSum = 0
  note.partials.forEach((q, i) => {
    if (q.k > PITCH_PARTIALS) return
    const w = 10 ** (q.env[at]! / 10)
    logSum += w * Math.log(ratios[i]!)
    weightSum += w
  })
  const scale =
    Math.exp(weightSum ? -logSum / weightSum : 0) * 2 ** (((p.stretch ?? 0) * note.tuning) / 1200)
  // every partial's breakpoints fall at the same times
  let sharedAt: number[] | null = null
  const oscillators: Oscillator[] = []
  const kept: number[] = []
  // A piano morph must keep the same oscillator/noise phases when a neighbouring layer
  // contributes an extra partial. Bowed voices keep their original phase sequence.
  const phases =
    undampedFrom < Infinity
      ? Float64Array.from({ length: 255 }, () => rng.next() * 2 * Math.PI)
      : null
  const partialTop = Math.max(...note.partials.map((partial) => Math.max(...partial.env)))
  const partialFloor = partialTop - 55
  const pitchCeiling = options?.pitchRatios?.reduce((peak, ratio) => Math.max(peak, ratio), 1) ?? 1
  for (const [i, partial] of note.partials.entries()) {
    const hz = f * partial.k * ratios[i]! * scale
    const randomPhase = phases?.[partial.k - 1] ?? rng.next() * 2 * Math.PI
    const phase = partial.phase ?? randomPhase
    if (hz * pitchCeiling >= sr * 0.47) continue
    // Keep consuming phases for omitted partials, so their removal leaves the noise and
    // every remaining oscillator unchanged. Interpolation can otherwise retain dozens
    // of partials that are below both neighbouring recordings' useful signal.
    if (Math.max(...partial.env) < partialFloor) continue
    kept.push(partial.k)
    // dampers: bass strings ring on longer, high partials damp faster, the top has none
    const damper =
      midi >= undampedFrom
        ? Infinity
        : (releaseS * (midi >= UNDAMPED_FROM ? 3 : 1 + Math.max(0, (55 - midi) / 30))) /
          (1 + hz / 3000)
    const { at, db } = breakpoints(
      times,
      partial.env,
      partial.release,
      releaseTimes,
      sustain,
      holdN,
      n,
      damper,
      sr,
      note.floor,
    )
    if (!sharedAt) sharedAt = at
    oscillators.push(
      oscillator(
        hz,
        phase,
        partial.beatHz,
        partial.beatDb,
        partial.beatPhase,
        at,
        db,
        n,
        sr,
        note.floor,
        sustain < 0,
      ),
    )
  }
  if (sharedAt) {
    if (model.kind === 'sustained' && note.partials.every((partial) => !partial.beatDb))
      addHarmonicTables(
        out,
        oscillators,
        kept,
        sharedAt,
        vibrato,
        (2 * Math.PI * f * scale) / sr,
        options?.tableResolution,
      )
    else addPartials(out, oscillators, sharedAt, vibrato)
  }
  if (noiseGain > 0) {
    const noise = note.noise.map((env) =>
      breakpoints(
        times,
        env,
        undefined,
        new Float64Array(0),
        sustain,
        holdN,
        n,
        midi >= undampedFrom ? Infinity : releaseS,
        sr,
        note.floor + PARTIAL_RANGE_DB - NOISE_RANGE_DB,
      ),
    )
    const noiseFloor = note.floor + PARTIAL_RANGE_DB - NOISE_RANGE_DB
    let noiseEnd = 0
    for (const { at, db } of noise) {
      let last = -1
      for (let j = 0; j < db.length; j++)
        if (db[j]! > (sustain < 0 ? noiseFloor : SILENT_DB)) last = j
      if (last < 0) continue
      let end = at[Math.min(at.length - 1, last + 1)]!
      if (sustain < 0 && last + 1 < db.length && db[last + 1]! < db[last]!)
        end =
          at[last]! +
          ((at[last + 1]! - at[last]!) * (noiseFloor - db[last]!)) / (db[last + 1]! - db[last]!)
      noiseEnd = Math.max(noiseEnd, end)
    }
    const cursor = noise.map(() => 0)
    const noiseDb = 20 * Math.log10(noiseGain)
    addShapedNoise(
      out,
      model.bands,
      sr,
      (band, t) => {
        const db = levelAt(noise[band]!, cursor, band, t, sustain < 0)
        return sustain < 0 && db <= noiseFloor ? -Infinity : db + noiseDb
      },
      noiseEnd,
      rng,
      sustain < 0,
    )
  } else {
    // Keep the event RNG sequence of the following independent player unchanged.
    rng.next()
  }
  // a click-free start and end
  const fadeIn = Math.min(n, Math.max(1, Math.round((legato ? LEGATO_FADE_S : FADE_IN_S) * sr)))
  for (let i = 0; i < fadeIn; i++) out[i] = out[i]! * (i / fadeIn)
  const fadeOut = Math.min(n, Math.max(1, Math.round(FADE_OUT_S * sr)))
  for (let i = 0; i < fadeOut; i++) out[n - 1 - i] = out[n - 1 - i]! * (i / fadeOut)
  return out
}

/**
 * A pizzicato from a bowed model (docs/spec/music.md, Schema 3): the analysed arco
 * spectrum at the sustain point, tilted towards a plucked string's, every partial an
 * exponentially decaying sinusoid (faster for higher partials and higher notes), damped
 * over PIZZ_DAMP_S after the written length. No data beyond the arco model.
 */
function renderPizzicato(model: SpectralModel, v: VoiceInput): Float64Array {
  const { f, midi, hold, vel, p, sr, n, rng } = v
  const out = new Float64Array(n)
  const note = blend(model, midi, dynamicPosition(model, vel, p.brightness ?? 0.5))
  const at = Math.max(0, note.sustain)
  const t60 = Math.max(0.25, Math.min(3, 0.25 + (84 - midi) * 0.045))
  let energy = 0
  const partials: { w: number; a: number; r: number }[] = []
  for (const partial of note.partials) {
    const hz = f * partial.k * 2 ** (partial.cents / 1200)
    if (hz >= sr * 0.45 || partial.k > 40) continue
    const db = partial.env[at]!
    if (db <= note.floor) continue
    const a = 10 ** (db / 20) * partial.k ** -0.6
    const decay = t60 / (1 + 0.35 * (partial.k - 1))
    partials.push({ w: (2 * Math.PI * hz) / sr, a, r: Math.exp(-6.91 / (decay * sr)) })
    energy += a * a
  }
  const gain = energy > 0 ? 0.45 / Math.sqrt(energy / 2) : 0
  for (const { w, a, r } of partials) {
    const phase = rng.next() * 2 * Math.PI
    const c = 2 * r * Math.cos(w)
    const rr = r * r
    // a damped sinusoid by its two-term recurrence
    let y1 = (a * gain * Math.sin(phase - w)) / r
    let y0 = a * gain * Math.sin(phase)
    for (let i = 0; i < n; i++) {
      out[i] = out[i]! + y0
      const next = c * y0 - rr * y1
      y1 = y0
      y0 = next
    }
  }
  const damp = Math.round(hold * sr)
  const len = Math.max(1, Math.round(PIZZ_DAMP_S * sr))
  for (let i = damp; i < n; i++) out[i] = out[i]! * Math.max(0, 1 - (i - damp) / len)
  const fadeIn = Math.min(n, Math.max(1, Math.round(0.002 * sr)))
  for (let i = 0; i < fadeIn; i++) out[i] = out[i]! * (i / fadeIn)
  return out
}

const pizzSeconds = (_p: Params, hold: number) => Math.min(hold, 30) + PIZZ_DAMP_S

export interface SpectralVoiceOptions {
  group: PresetGroup
  range: [number, number]
  params: Record<string, ParamSpec>
  author: string
  source: string
  /** A piano's damperless treble; these strings follow their free decay after release. */
  undampedFrom?: number
  /** Tail allocation for undamped strings (Voice.seconds has no pitch argument). */
  ringSeconds?: number
  /** a bowed string that can play pizzicato */
  pizzicato?: true
}

/** A preset voice resynthesized from the model file `models/<model>.bin`. */
export function spectralVoice(model: string, options: SpectralVoiceOptions): Voice {
  const { pizzicato, ...rest } = options
  return {
    ...rest,
    ...(pizzicato
      ? {
          pizzicato: {
            seconds: pizzSeconds,
            render: (v: VoiceInput) => renderPizzicato(modelOf(model), v),
          },
        }
      : {}),
    data: [`${model}.bin`],
    seconds: (p: Params, hold: number) =>
      Math.min(hold, 30) +
      Math.max(options.ringSeconds ?? 0, 1.5 * (p.release ?? 0.3)) +
      FADE_OUT_S,
    render: (v: VoiceInput) =>
      renderSpectral(
        modelOf(model),
        v,
        options.undampedFrom,
        1,
        pizzicato ? { stroke: v.hold } : undefined,
      ),
  }
}

/** One instrument of a section and the lowest note it plays. */
interface SectionPart {
  from: number
  model: string
}

/** ms: the longest delay of an ensemble copy (its base delay and its swing) */
const ENSEMBLE_MS = 32

/**
 * A section of players from spectral models: the part whose range holds the note, played
 * by `players` players. A third of them are rendered, each detuned by up to ±`spread`
 * cents, entering up to `timing` seconds late, at a slightly different level and with
 * their own vibrato and partial phases; one shared bow-noise field has the same total
 * power as the independent fields. The others are ensemble copies of those
 * through slowly swinging delays (8-30 ms, so each drifts a few cents and enters late),
 * which costs little. All are summed at the level of one player.
 */
export function sectionVoice(parts: SectionPart[], options: SpectralVoiceOptions): Voice {
  const sorted = [...parts].sort((a, b) => a.from - b.from)
  const { pizzicato, ...rest } = options
  const partOf = (midi: number) => sorted.filter((q) => midi >= q.from).at(-1) ?? sorted[0]!
  return {
    ...rest,
    ...(pizzicato
      ? {
          pizzicato: {
            seconds: (p: Params, hold: number) => pizzSeconds(p, hold) + 0.02,
            // three players, entering up to 20 ms apart, a few cents apart
            render: (v: VoiceInput) => {
              const model = modelOf(partOf(v.midi).model)
              const out = new Float64Array(v.n)
              for (let k = 0; k < 3; k++) {
                const delay = Math.round(v.rng.next() * 0.02 * v.sr)
                const cents = (2 * v.rng.next() - 1) * (v.p.spread ?? 6)
                const one = renderPizzicato(model, {
                  ...v,
                  f: v.f * 2 ** (cents / 1200),
                  n: Math.max(1, v.n - delay),
                })
                for (let i = 0; i < one.length; i++)
                  out[i + delay] = out[i + delay]! + one[i]! / Math.sqrt(3)
              }
              return out
            },
          },
        }
      : {}),
    data: sorted.map((part) => `${part.model}.bin`),
    seconds: (p: Params, hold: number) =>
      Math.min(hold, 30) + 1.5 * (p.release ?? 0.3) + (p.timing ?? 0.02) + ENSEMBLE_MS / 1000,
    render: (v: VoiceInput) => {
      const { sr, rng } = v
      const part = partOf(v.midi)
      const model = modelOf(part.model)
      const players = Math.max(1, Math.round(v.p.players ?? 6))
      const rendered = Math.ceil(players / 3)
      const scale = 1 / Math.sqrt(players)
      const out = new Float64Array(v.n)
      // the rendered players end early enough for every delayed copy to end in time
      const length = Math.max(1, v.n - Math.round((ENSEMBLE_MS / 1000) * sr))
      const sources: Float64Array[] = []
      const energy = (x: Float64Array) => x.reduce((sum, y) => sum + y * y, 0)
      let expected = 0
      for (let k = 0; k < rendered; k++) {
        const delay = Math.min(length - 1, Math.round(rng.next() * (v.p.timing ?? 0.02) * sr))
        const cents = (2 * rng.next() - 1) * (v.p.spread ?? 6)
        const one = renderSpectral(
          model,
          {
            ...v,
            f: v.f * 2 ** (cents / 1200),
            hold: Math.max(0.05, v.hold - delay / sr),
            n: length - delay,
          },
          Infinity,
          k === 0 ? Math.sqrt(rendered) : 0,
          { stroke: v.hold },
        )
        const source = new Float64Array(length)
        source.set(one, delay)
        sources.push(source)
        const gain = (0.85 + 0.3 * rng.next()) * scale
        expected += gain ** 2 * energy(source)
        for (let i = 0; i < length; i++) out[i] = out[i]! + gain * source[i]!
      }
      for (let k = rendered; k < players; k++) {
        const source = sources[k % rendered]!
        const base = (0.008 + 0.02 * rng.next()) * sr
        const swing = (0.0005 + 0.0015 * rng.next()) * sr
        const w = (2 * Math.PI * (0.15 + 0.5 * rng.next())) / sr
        const gain = (0.75 + 0.2 * rng.next()) * scale
        expected += gain ** 2 * energy(source)
        for (let from = 0; from < v.n; from += 256) {
          const to = Math.min(v.n, from + 256)
          let at = from - base - swing * Math.sin(w * from)
          const increment = 1 - (swing * (Math.sin(w * to) - Math.sin(w * from))) / (to - from)
          if (at >= 0 && at + increment * (to - from) + 1 < length) {
            copyBlock(out, source, from, to, at, increment, gain, 1)
          } else {
            for (let i = from; i < to; i++) {
              const j = Math.floor(at)
              if (j >= 0 && j + 1 < length) {
                const u = at - j
                out[i] = out[i]! + gain * (source[j]! + u * (source[j + 1]! - source[j]!))
              }
              at += increment
            }
          }
        }
      }
      // players in and out of phase would make one note up to 5 dB louder than the next
      const level = Math.sqrt(expected / (energy(out) || 1))
      return out.map((y) => y * level)
    },
  }
}
