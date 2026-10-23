// SPDX-License-Identifier: Apache-2.0
/**
 * The spectral voice (docs/spec/music.md, Realism): resynthesizes a note from the
 * analysed notes nearest in pitch and dynamic. Their partial and noise envelopes are
 * blended in dB, then each partial is a rotation-recurrence sine whose level moves in
 * exponential segments between grid points (one power per segment, none per sample), with
 * its beating as a second rotation; the noise residual is shaped noise (noise.ts). Releasing the key damps a decaying instrument (or plays the analysed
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
  for (const k of ks) {
    const env = new Float64Array(g)
    const release = r ? new Float64Array(r) : undefined
    let cents = 0
    let centsWeight = 0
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
      }
    })
    const beat = top.note.partials.find((q) => q.k === k)
    partials.push({
      k,
      cents: centsWeight ? cents / centsWeight : 0,
      env,
      release,
      beatHz: beat?.beatHz ?? 0,
      beatDb: beat?.beatDb ?? 0,
      beatPhase: beat?.beatPhase ?? 0,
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
    b: Math.exp(mix((n) => Math.log(Math.max(1e-7, n.b)))),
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
    db.push(v <= floor ? SILENT_DB : v)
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

/** One partial's oscillator: a sine by rotation, its level and its beat by rotation. */
interface Oscillator {
  w0: number
  cw: number
  sw: number
  c: number
  s: number
  /** beat depth (0: none) and its rotation */
  m: number
  bcw: number
  bsw: number
  bc: number
  bs: number
  /** level now and its factor per sample in the current segment */
  a: number
  g: number
  /** level breakpoints (dB) on the shared breakpoint times, and the sample it ends at */
  db: number[]
  end: number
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
): Oscillator {
  const w0 = (2 * Math.PI * hz) / sr
  const ratio = 10 ** (beatDb / 10)
  const bw = (2 * Math.PI * beatHz) / sr
  // nothing after the segment that ends past the last audible breakpoint
  let last = -1
  for (let j = 0; j < db.length; j++) if (db[j]! > SILENT_DB) last = j
  return {
    w0,
    cw: Math.cos(w0),
    sw: Math.sin(w0),
    c: Math.cos(phase),
    s: Math.sin(phase),
    m: beatHz > 0 ? (ratio - 1) / (ratio + 1) : 0,
    bcw: Math.cos(bw),
    bsw: Math.sin(bw),
    bc: Math.cos(beatPhase),
    bs: Math.sin(beatPhase),
    a: 0,
    g: 1,
    db,
    end: Math.min(n, Math.round(at[Math.min(at.length - 1, last + 1)] ?? 0)),
  }
}

/**
 * Adds one oscillator over [from, to). With a vibrato its rotation is set again at every
 * block boundary from the block's frequency ratio.
 */
function run(
  out: Float64Array,
  o: Oscillator,
  from: number,
  to: number,
  vibrato: Float64Array | null,
) {
  let { c, s, bc, bs, a, cw, sw } = o
  const { w0, m, bcw, bsw, g } = o
  for (let i = from; i < to; i++) {
    if (vibrato && (i === from || (i & (BLOCK - 1)) === 0)) {
      const w = w0 * vibrato[i >> BLOCK_BITS]!
      cw = Math.cos(w)
      sw = Math.sin(w)
    }
    out[i] = out[i]! + a * s * (1 + m * bc)
    const nc = c * cw - s * sw
    s = s * cw + c * sw
    c = nc
    const nb = bc * bcw - bs * bsw
    bs = bs * bcw + bc * bsw
    bc = nb
    a *= g
  }
  Object.assign(o, { c, s, bc, bs, a })
}

/** Adds two oscillators over [from, to) in one pass (half the memory traffic). */
function runPair(
  out: Float64Array,
  p: Oscillator,
  q: Oscillator,
  from: number,
  to: number,
  vibrato: Float64Array | null,
) {
  let { c: pc, s: ps, bc: pbc, bs: pbs, a: pa, cw: pcw, sw: psw } = p
  let { c: qc, s: qs, bc: qbc, bs: qbs, a: qa, cw: qcw, sw: qsw } = q
  const { w0: pw, m: pm, bcw: pbcw, bsw: pbsw, g: pg } = p
  const { w0: qw, m: qm, bcw: qbcw, bsw: qbsw, g: qg } = q
  for (let i = from; i < to; i++) {
    if (vibrato && (i === from || (i & (BLOCK - 1)) === 0)) {
      const r = vibrato[i >> BLOCK_BITS]!
      pcw = Math.cos(pw * r)
      psw = Math.sin(pw * r)
      qcw = Math.cos(qw * r)
      qsw = Math.sin(qw * r)
    }
    out[i] = out[i]! + pa * ps * (1 + pm * pbc) + qa * qs * (1 + qm * qbc)
    const pnc = pc * pcw - ps * psw
    ps = ps * pcw + pc * psw
    pc = pnc
    const qnc = qc * qcw - qs * qsw
    qs = qs * qcw + qc * qsw
    qc = qnc
    const pnb = pbc * pbcw - pbs * pbsw
    pbs = pbs * pbcw + pbc * pbsw
    pbc = pnb
    const qnb = qbc * qbcw - qbs * qbsw
    qbs = qbs * qbcw + qbc * qbsw
    qbc = qnb
    pa *= pg
    qa *= qg
  }
  Object.assign(p, { c: pc, s: ps, bc: pbc, bs: pbs, a: pa })
  Object.assign(q, { c: qc, s: qs, bc: qbc, bs: qbs, a: qa })
}

/**
 * Adds the oscillators, segment by segment of the shared breakpoint times `at`: each level
 * moves exponentially between its breakpoints; with a vibrato every oscillator's frequency
 * follows the per-block ratio.
 */
function addPartials(
  out: Float64Array,
  oscillators: Oscillator[],
  at: number[],
  vibrato: Float64Array | null,
) {
  const level = (db: number) => 10 ** (Math.max(db, -160) / 20)
  for (let j = 0; j + 1 < at.length; j++) {
    const lo = Math.round(at[j]!)
    const hi = Math.min(out.length, Math.round(at[j + 1]!))
    if (hi <= lo) continue
    const active = oscillators.filter((o) => o.end > lo)
    if (!active.length) break
    for (const o of active) {
      const len = Math.round(at[j + 1]!) - lo
      o.a = o.db[j]! <= SILENT_DB ? 0 : level(o.db[j]!)
      const next = o.db[j + 1]! <= SILENT_DB ? 0 : level(o.db[j + 1]!)
      // into or out of silence: a straight fall to −160 dB or rise from it
      o.g = (Math.max(next, 1e-8) / Math.max(o.a, 1e-8)) ** (1 / len)
      if (!o.a) o.a = 1e-8
    }
    for (let k = 0; k < active.length; k += 2) {
      const p = active[k]!
      const q = active[k + 1]
      const pTo = Math.min(hi, p.end)
      if (!q) {
        if (pTo > lo) run(out, p, lo, pTo, vibrato)
        continue
      }
      const qTo = Math.min(hi, q.end)
      const both = Math.min(pTo, qTo)
      if (both > lo) runPair(out, p, q, lo, both, vibrato)
      if (pTo > both) run(out, p, Math.max(lo, both), pTo, vibrato)
      if (qTo > both) run(out, q, Math.max(lo, both), qTo, vibrato)
    }
  }
}

/**
 * Adds exact harmonics `ks` (their oscillators give the levels): one rotation for the
 * fundamental at `w0` radians per sample from `phase`, sin(kψ) by the recurrence
 * sin((k+1)ψ) = 2 cos ψ sin(kψ) − sin((k−1)ψ); with a vibrato the rotation follows the
 * per-block ratio.
 */
function addHarmonics(
  out: Float64Array,
  ks: number[],
  oscillators: Oscillator[],
  at: number[],
  vibrato: Float64Array | null,
  w0: number,
  phase: number,
) {
  const top = Math.max(...ks)
  const amp = new Float64Array(top + 1)
  const gain = new Float64Array(top + 1)
  const level = (db: number) => (db <= SILENT_DB ? 0 : 10 ** (Math.max(db, -160) / 20))
  const end = Math.min(out.length, Math.max(...oscillators.map((o) => o.end)))
  let cw = Math.cos(w0)
  let sw = Math.sin(w0)
  let c = Math.cos(phase)
  let s = Math.sin(phase)
  for (let j = 0; j + 1 < at.length; j++) {
    const lo = Math.round(at[j]!)
    const hi = Math.min(end, Math.round(at[j + 1]!))
    if (hi <= lo) continue
    const len = Math.round(at[j + 1]!) - lo
    amp.fill(0)
    gain.fill(1)
    ks.forEach((k, i) => {
      const o = oscillators[i]!
      if (o.end <= lo) return
      const a = level(o.db[j]!)
      const next = level(o.db[j + 1]!)
      amp[k] = Math.max(a, 1e-8)
      gain[k] = (Math.max(next, 1e-8) / amp[k]!) ** (1 / len)
    })
    for (let i = lo; i < hi; i++) {
      if (vibrato && (i === lo || (i & (BLOCK - 1)) === 0)) {
        const w = w0 * vibrato[i >> BLOCK_BITS]!
        cw = Math.cos(w)
        sw = Math.sin(w)
      }
      const twoC = 2 * c
      let previous = 0
      let current = s
      let sum = amp[1]! * current
      amp[1] = amp[1]! * gain[1]!
      for (let k = 2; k <= top; k++) {
        const next = twoC * current - previous
        previous = current
        current = next
        sum += amp[k]! * current
        amp[k] = amp[k]! * gain[k]!
      }
      out[i] = out[i]! + sum
      const nc = c * cw - s * sw
      s = s * cw + c * sw
      c = nc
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
): number {
  let j = cursor[band]!
  while (j + 2 < at.length && t > at[j + 1]!) j++
  cursor[band] = j
  const [t0, t1] = [at[j]!, at[j + 1] ?? at[j]!]
  const [d0, d1] = [db[j]!, db[j + 1] ?? db[j]!]
  if (d0 <= SILENT_DB && d1 <= SILENT_DB) return -Infinity
  const u = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 0
  return Math.max(d0, -160) + u * (Math.max(d1, -160) - Math.max(d0, -160))
}

/** One note of `model` (see the module comment). */
export function renderSpectral(model: SpectralModel, v: VoiceInput): Float64Array {
  const { f, midi, hold, vel, p, sr, n, rng } = v
  const out = new Float64Array(n)
  const note = blend(model, midi, dynamicPosition(model, vel, p.brightness ?? 0.5))
  const decay = p.decay ?? 1
  const stretch = (ms: number) =>
    ((ms <= DECAY_FROM_MS ? ms : DECAY_FROM_MS + (ms - DECAY_FROM_MS) * decay) / 1000) * sr
  const times = Float64Array.from(model.grid, stretch)
  const releaseTimes = Float64Array.from(model.releaseGrid, (ms) => (ms / 1000) * sr)
  const holdN = Math.round(hold * sr)
  const releaseS = p.release ?? 0.3
  const sustain = model.kind === 'sustained' ? Math.max(0, note.sustain) : -1
  // a held instrument's vibrato: the parameters, else what the recordings had
  const vibratoCents = p.vibrato ?? note.vibratoCents
  const vibrato =
    model.kind === 'sustained' && vibratoCents > 0
      ? vibratoRatios(
          n,
          sr,
          p.vibratoRate ?? (note.vibratoHz || 5.5),
          vibratoCents,
          p.vibratoDelay ?? 0.15,
          rng,
        )
      : null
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
  const harmonic = note.b === 0 && note.partials.every((q) => q.cents === 0 && !q.beatDb)
  const kept: number[] = []
  for (const [i, partial] of note.partials.entries()) {
    const hz = f * partial.k * ratios[i]! * scale
    const phase = rng.next() * 2 * Math.PI
    if (hz >= sr * 0.47) continue
    kept.push(partial.k)
    // dampers: bass strings ring on longer, high partials damp faster, the top has none
    const damper =
      (releaseS * (midi >= UNDAMPED_FROM ? 3 : 1 + Math.max(0, (55 - midi) / 30))) / (1 + hz / 3000)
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
      oscillator(hz, phase, partial.beatHz, partial.beatDb, partial.beatPhase, at, db, n, sr),
    )
  }
  // a held note's partials are exact harmonics: one rotation and the Chebyshev recurrence
  if (sharedAt)
    if (harmonic)
      addHarmonics(
        out,
        kept,
        oscillators,
        sharedAt,
        vibrato,
        (2 * Math.PI * f * scale) / sr,
        rng.next() * 2 * Math.PI,
      )
    else addPartials(out, oscillators, sharedAt, vibrato)
  const noise = note.noise.map((env) =>
    breakpoints(
      times,
      env,
      undefined,
      new Float64Array(0),
      sustain,
      holdN,
      n,
      releaseS,
      sr,
      note.floor + PARTIAL_RANGE_DB - NOISE_RANGE_DB,
    ),
  )
  let noiseEnd = 0
  for (const { at, db } of noise)
    for (let j = 0; j < db.length; j++)
      if (db[j]! > SILENT_DB) noiseEnd = Math.max(noiseEnd, at[Math.min(at.length - 1, j + 1)]!)
  const cursor = noise.map(() => 0)
  addShapedNoise(
    out,
    model.bands,
    sr,
    (band, t) => levelAt(noise[band]!, cursor, band, t),
    noiseEnd,
    rng,
  )
  // a click-free start and end
  const fadeIn = Math.min(n, Math.max(1, Math.round(FADE_IN_S * sr)))
  for (let i = 0; i < fadeIn; i++) out[i] = out[i]! * (i / fadeIn)
  const fadeOut = Math.min(n, Math.max(1, Math.round(FADE_OUT_S * sr)))
  for (let i = 0; i < fadeOut; i++) out[n - 1 - i] = out[n - 1 - i]! * (i / fadeOut)
  return out
}

export interface SpectralVoiceOptions {
  group: PresetGroup
  range: [number, number]
  params: Record<string, ParamSpec>
  author: string
  source: string
}

/** A preset voice resynthesized from the model file `models/<model>.bin`. */
export function spectralVoice(model: string, options: SpectralVoiceOptions): Voice {
  return {
    ...options,
    data: [`${model}.bin`],
    seconds: (p: Params, hold: number) =>
      Math.min(hold, 30) + 1.5 * (p.release ?? 0.3) + FADE_OUT_S,
    render: (v: VoiceInput) => renderSpectral(modelOf(model), v),
  }
}

/** One instrument of a section and the lowest note it plays. */
export interface SectionPart {
  from: number
  model: string
}

/** ms: the longest delay of an ensemble copy (its base delay and its swing) */
const ENSEMBLE_MS = 32

/**
 * A section of players from spectral models: the part whose range holds the note, played
 * by `players` players. A third of them are rendered, each detuned by up to ±`spread`
 * cents, entering up to `timing` seconds late, at a slightly different level and with
 * their own vibrato, bow noise and partial phases; the others are ensemble copies of those
 * through slowly swinging delays (8-30 ms, so each drifts a few cents and enters late),
 * which costs little. All are summed at the level of one player.
 */
export function sectionVoice(parts: SectionPart[], options: SpectralVoiceOptions): Voice {
  const sorted = [...parts].sort((a, b) => a.from - b.from)
  return {
    ...options,
    data: sorted.map((part) => `${part.model}.bin`),
    seconds: (p: Params, hold: number) =>
      Math.min(hold, 30) + 1.5 * (p.release ?? 0.3) + (p.timing ?? 0.02) + ENSEMBLE_MS / 1000,
    render: (v: VoiceInput) => {
      const { sr, rng } = v
      const part = sorted.filter((q) => v.midi >= q.from).at(-1) ?? sorted[0]!
      const model = modelOf(part.model)
      const players = Math.max(1, Math.round(v.p.players ?? 6))
      const rendered = Math.ceil(players / 3)
      const scale = 1 / Math.sqrt(players)
      const out = new Float64Array(v.n)
      // the rendered players end early enough for every delayed copy to end in time
      const length = Math.max(1, v.n - Math.round((ENSEMBLE_MS / 1000) * sr))
      const sources: Float64Array[] = []
      for (let k = 0; k < rendered; k++) {
        const delay = Math.min(length - 1, Math.round(rng.next() * (v.p.timing ?? 0.02) * sr))
        const cents = (2 * rng.next() - 1) * (v.p.spread ?? 6)
        const one = renderSpectral(model, {
          ...v,
          f: v.f * 2 ** (cents / 1200),
          hold: Math.max(0.05, v.hold - delay / sr),
          n: length - delay,
        })
        const source = new Float64Array(length)
        source.set(one, delay)
        sources.push(source)
        const gain = (0.85 + 0.3 * rng.next()) * scale
        for (let i = 0; i < length; i++) out[i] = out[i]! + gain * source[i]!
      }
      for (let k = rendered; k < players; k++) {
        const source = sources[k % rendered]!
        const base = (0.008 + 0.02 * rng.next()) * sr
        const swing = (0.0005 + 0.0015 * rng.next()) * sr
        const w = (2 * Math.PI * (0.15 + 0.5 * rng.next())) / sr
        const cw = Math.cos(w)
        const sw = Math.sin(w)
        let c = 1
        let sn = 0
        const gain = (0.75 + 0.2 * rng.next()) * scale
        for (let i = 0; i < v.n; i++) {
          const at = i - base - swing * sn
          const j = Math.floor(at)
          if (j >= 0 && j + 1 < length) {
            const u = at - j
            out[i] = out[i]! + gain * (source[j]! + u * (source[j + 1]! - source[j]!))
          }
          const nc = c * cw - sn * sw
          sn = sn * cw + c * sw
          c = nc
        }
      }
      return out
    },
  }
}
