// SPDX-License-Identifier: Apache-2.0
/**
 * Analysed recipes (docs/spec/sound-effects.md, Analysed recipes): applause, camera, cash
 * register, hammer and page turn are synthesized from measurements of reference recordings
 * (`models.ts`, made by `scripts/sfx-models/build_models.py`; the recordings are not in
 * the repository). Three models:
 * - impulsive sounds are a list of events (the onsets found in the reference); each event
 *   is noise through half-octave bands with the level and decay fitted there, plus modal
 *   resonances where they stand out (the cash register's bell);
 * - applause is a stochastic crowd: clap events at a density and the measured level, each a
 *   band profile measured from the reference with a random shift, over a reverberant bed;
 * - paper (page turn) is a band-envelope texture: noise whose half-octave levels follow the
 *   measured table over time.
 * The tables are measurements (levels in dB, times in ms), not audio.
 */
import type { Random } from '../synth/prng'
import { mix, noise, svf, type Signal } from './dsp'
import { reverbPlan, reverberate } from '../synth/reverb'

/** a noise band of an event: centre (Hz), level (dB), attack (ms), decay time constant (ms) */
export type ModelBand = [f: number, db: number, attack: number, decay: number]
/**
 * a resonance: frequency (Hz), level (dB, on the bands' scale plus the recipe's `modeDb`),
 * decay time constant (ms) and attack (ms; 1 when left out)
 */
export type ModelMode = [f: number, db: number, decay: number, attack?: number]
export interface ModelEvent {
  /** onset, seconds */
  t: number
  bands: ModelBand[]
  modes?: ModelMode[]
}
export interface EventRecipe {
  kind: 'events'
  seconds: number
  events: ModelEvent[]
  /** each band's Q (half-octave bands: about 2.9) */
  q: number
  /** the modes' level against the noise bands, dB */
  modeDb: number
}

const TAU = 2 * Math.PI

/** noise through a band-pass at `f`, scaled to unit RMS */
function bandNoise(n: number, sr: number, f: number, q: number, rng: Random): Signal {
  const out = svf(noise(n, rng), sr, 'band', Math.min(f, sr * 0.45), q)
  let s = 0
  for (const v of out) s += v * v
  const k = 1 / (Math.sqrt(s / n) || 1)
  for (let i = 0; i < n; i++) out[i] = out[i]! * k
  return out
}

/** a linear attack of `a` ms, then e^{-t/d} (d in ms) */
function envelopeAt(i: number, sr: number, a: number, d: number): number {
  const t = (i / sr) * 1000
  return t < a ? t / Math.max(a, 0.01) : Math.exp(-(t - a) / Math.max(d, 0.1))
}

function renderEvent(e: ModelEvent, n: number, sr: number, q: number, modeDb: number, rng: Random) {
  const out = new Float64Array(n)
  for (const [f, db, a, d] of e.bands) {
    if (f >= sr * 0.47) continue
    const g = 10 ** (db / 20)
    const band = bandNoise(n, sr, f, q, rng)
    for (let i = 0; i < n; i++) out[i] = out[i]! + band[i]! * g * envelopeAt(i, sr, a, d)
  }
  if (e.modes?.length) {
    for (const [f, db, d, a = 1] of e.modes) {
      if (f >= sr * 0.47) continue
      const g = 10 ** ((modeDb + db) / 20)
      const w = (TAU * f) / sr
      for (let i = 0; i < n; i++) out[i] = out[i]! + g * Math.sin(w * i) * envelopeAt(i, sr, a, d)
    }
  }
  return out
}

function renderEvents(r: EventRecipe, sr: number, rng: Random): Signal {
  const out = new Float64Array(Math.round(r.seconds * sr))
  for (const e of r.events) {
    const n = out.length - Math.round(e.t * sr)
    if (n > 0) mix(out, renderEvent(e, n, sr, r.q, r.modeDb, rng), sr, e.t)
  }
  return out
}

// ── applause: a stochastic crowd ─────────────────────────────────────────

export interface CrowdRecipe {
  kind: 'crowd'
  seconds: number
  /** claps per second, at 100 ms steps (the recording's onset density) */
  density: number[]
  /** the crowd's level, dB at 100 ms steps */
  level: number[]
  /** a clap's band profile: [centre Hz, dB] */
  clap: [number, number][]
  /** a clap's attack and decay (ms) and the room's tail (ms) */
  attack: number
  decay: number
  tail: number
  /** the random spread of a clap's spectrum: its centre moves by up to this many octaves */
  spread: number
  /** the bed under the claps, dB against them */
  bedDb: number
  q: number
}

function at(table: number[], t: number, step = 0.1): number {
  const x = t / step
  const i = Math.min(table.length - 1, Math.floor(x))
  const j = Math.min(table.length - 1, i + 1)
  return table[i]! + (table[j]! - table[i]!) * (x - i)
}

function renderCrowd(r: CrowdRecipe, sr: number, rng: Random): Signal {
  const n = Math.round(r.seconds * sr)
  const out = new Float64Array(n)
  const clapN = Math.round(((r.attack + 6 * r.decay) / 1000) * sr)
  // Poisson arrivals at the measured density
  for (let t = 0; t < r.seconds;) {
    const rate = Math.max(0.5, at(r.density, t))
    t += -Math.log(1 - rng.next()) / rate
    if (t >= r.seconds) break
    const shift = (rng.next() * 2 - 1) * r.spread
    const gain = 10 ** (at(r.level, t) / 20) * (0.5 + rng.next())
    const clap = new Float64Array(clapN)
    for (const [f, db] of r.clap) {
      const fc = f * 2 ** shift
      if (fc >= sr * 0.47) continue
      const band = bandNoise(clapN, sr, fc, r.q, rng)
      const g = 10 ** (db / 20)
      for (let i = 0; i < clapN; i++) clap[i] = clap[i]! + band[i]! * g
    }
    for (let i = 0; i < clapN; i++) clap[i] = clap[i]! * envelopeAt(i, sr, r.attack, r.decay)
    mix(out, clap, sr, t, gain)
  }
  // the room: the same spectrum, smeared, following the crowd's level
  const bed = new Float64Array(n)
  for (const [f, db] of r.clap) {
    if (f >= sr * 0.47) continue
    const band = bandNoise(n, sr, f, r.q, rng)
    const g = 10 ** ((db + r.bedDb) / 20)
    for (let i = 0; i < n; i++) bed[i] = bed[i]! + band[i]! * g
  }
  // the tail follows the level with the room's decay
  const k = Math.exp(-1 / ((r.tail / 1000) * sr))
  let follow = 0
  for (let i = 0; i < n; i++) {
    const target = 10 ** (at(r.level, i / sr) / 20)
    follow = target > follow ? target : follow * k + target * (1 - k)
    out[i] = out[i]! + bed[i]! * follow
  }
  return out
}

// ── paper: a band-envelope texture ───────────────────────────────────────

export interface TextureRecipe {
  kind: 'texture'
  seconds: number
  /** band centres (Hz) */
  bands: number[]
  /** levels (dB) per frame of `frame` ms, one row per frame, one value per band */
  frames: number[][]
  frame: number
  q: number
  /** crackle: grains per second and their decay (ms); 0 is a smooth texture */
  grains: number
  grain: number
  /**
   * crinkle: micro-transients per second in each frame (measured above 3 kHz); the bands
   * from `crackleFrom` Hz up become sparse grains at that density, at the same level
   */
  crackle?: number[]
  crackleFrom?: number
  /** events on top (the flick) */
  events: ModelEvent[]
  eventDb: number
}

function renderTexture(r: TextureRecipe, sr: number, rng: Random): Signal {
  const n = Math.round(r.seconds * sr)
  const out = new Float64Array(n)
  // crackle: a train of short decaying grains modulating the noise
  const crackle = new Float64Array(n)
  const kg = Math.exp(-1 / ((r.grain / 1000) * sr))
  let g = 0
  for (let i = 0; i < n; i++) {
    if (rng.next() < r.grains / sr) g += 0.5 + rng.next()
    crackle[i] = r.grains ? 0.35 + g : 1
    g *= kg
  }
  // crinkle grains at the measured density, scaled to unit RMS so the band levels hold
  const crinkle = new Float64Array(n)
  if (r.crackle?.length) {
    const tau = (r.grain / 1000) * sr
    const k = Math.exp(-1 / tau)
    let c = 0
    for (let i = 0; i < n; i++) {
      const density = Math.max(
        1,
        r.crackle[Math.min(r.crackle.length - 1, Math.floor((i / sr) * (1000 / r.frame)))]!,
      )
      if (rng.next() < density / sr) c += (rng.next() < 0.5 ? -1 : 1) * (0.5 + rng.next())
      crinkle[i] =
        (0.25 + Math.abs(c)) / Math.sqrt(0.0625 + (density * (r.grain / 1000) * 1.08) / 2)
      c *= k
    }
  }
  r.bands.forEach((f, b) => {
    if (f >= sr * 0.47) return
    const band = bandNoise(n, sr, f, r.q, rng)
    const sparse = r.crackle?.length && f >= (r.crackleFrom ?? 2000)
    for (let i = 0; i < n; i++) {
      const x = (i / sr) * (1000 / r.frame)
      const k = Math.min(r.frames.length - 1, Math.floor(x))
      const j = Math.min(r.frames.length - 1, k + 1)
      const db = r.frames[k]![b]! + (r.frames[j]![b]! - r.frames[k]![b]!) * (x - k)
      out[i] = out[i]! + band[i]! * 10 ** (db / 20) * (sparse ? crinkle[i]! : crackle[i]!)
    }
  })
  const events = renderEvents(
    { kind: 'events', seconds: r.seconds, events: r.events, q: r.q, modeDb: 0 },
    sr,
    rng,
  )
  return mix(out, events, sr, 0, 10 ** (r.eventDb / 20))
}

// ── applause from synthesized claps ─────────────────────────────────────

/** a clap type measured from single-clap recordings: its bands and their spread (dB) */
export interface ClapTemplate {
  bands: ModelBand[]
  spread: number[]
}

export interface ClappersRecipe {
  kind: 'clappers'
  seconds: number
  templates: ClapTemplate[]
  clappers: number
  /** claps per second, each clapper's own within [min, max] */
  rate: [number, number]
  /** a clap's timing jitter, as a share of the clapper's period */
  jitter: number
  /** the crowd's level, dB at 100 ms steps (the swell and the fade) */
  level: number[]
  /** the room: reverb decay (s) and its level (dB) */
  room: number
  roomDb: number
  q: number
  /** the crowd's colour against the claps' (the reference's room and microphone), dB per band */
  eq?: number[]
}

/** one clap: a template's bands with this clap's variation, its spectrum shifted by `shift` octaves */
export function renderClap(
  t: ClapTemplate,
  shift: number,
  dark: number,
  sr: number,
  q: number,
  rng: Random,
  eq: number[] = [],
): Signal {
  const n = Math.round(0.08 * sr)
  const out = new Float64Array(n)
  t.bands.forEach(([f, db, a, d], k) => {
    const fc = f * 2 ** shift
    if (fc >= sr * 0.47) return
    const vary = (rng.next() * 2 - 1) * (t.spread[k] ?? 0)
    // a farther clapper loses its highs
    const g =
      10 ** ((db + (eq[k] ?? 0) + vary * 0.7 - dark * Math.max(0, Math.log2(fc / 1000))) / 20)
    const band = bandNoise(n, sr, fc, q, rng)
    for (let i = 0; i < n; i++) out[i] = out[i]! + band[i]! * g * envelopeAt(i, sr, a, d)
  })
  return out
}

function renderClappers(r: ClappersRecipe, sr: number, rng: Random): Signal {
  const n = Math.round(r.seconds * sr)
  const out = new Float64Array(n)
  for (let c = 0; c < r.clappers; c++) {
    const template = r.templates[Math.floor(rng.next() * r.templates.length)]!
    const period = 1 / (r.rate[0] + rng.next() * (r.rate[1] - r.rate[0]))
    const shift = (rng.next() * 2 - 1) * 0.2
    const gain = 10 ** ((-8 * rng.next()) / 20)
    const dark = 4 * rng.next()
    // each starts within the first beat of the swell, and keeps its own beat with jitter
    for (
      let t = rng.next() * period;
      t < r.seconds;
      t += period * (1 + (rng.next() * 2 - 1) * r.jitter)
    ) {
      const level = 10 ** (at(r.level, t) / 20)
      if (level < 0.02) continue
      mix(
        out,
        renderClap(template, shift, dark, sr, r.q, rng, r.eq),
        sr,
        t,
        gain * level * (0.7 + 0.6 * rng.next()),
      )
    }
  }
  // the room
  if (r.roomDb > -60) {
    const plan = reverbPlan({ decay: r.room, preDelayMs: 8, damping: 0.4, wet: 1 }, sr)
    const left = new Float64Array(n)
    const right = new Float64Array(n)
    reverberate(plan, out, out, left, right, 0, 10 ** (r.roomDb / 20))
    for (let i = 0; i < n; i++) out[i] = out[i]! + (left[i]! + right[i]!) / 2
  }
  return out
}

export type Model = EventRecipe | CrowdRecipe | TextureRecipe | ClappersRecipe

/** a model's raw signal at `sr` (renderSfx finishes it as every sound) */
export function renderModel(model: Model, sr: number, rng: Random): Signal {
  return model.kind === 'events'
    ? renderEvents(model, sr, rng)
    : model.kind === 'crowd'
      ? renderCrowd(model, sr, rng)
      : model.kind === 'clappers'
        ? renderClappers(model, sr, rng)
        : renderTexture(model, sr, rng)
}
