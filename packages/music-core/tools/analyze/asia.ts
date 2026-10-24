// SPDX-License-Identifier: Apache-2.0
/**
 * Fits only the owner's approved CC0 references (docs/spec/music-asia.md).
 * Individual item pages quote "Creative Commons 0"; SOURCE.txt and page snapshots
 * live beside the external recordings. Koto #175672 is DSK Asian DreamZ; pipa
 * #569572 is GarageBand; koto #714936 has unspecified provenance. The latter's
 * ten usable solo plucks carry more weight than the one short DSK pluck.
 *
 * The models contain envelopes and acoustic parameters, never recorded audio.
 * Acoustic assumptions still shape the body control, missing tails and registers:
 * Ando (1986), via Coaldrake (2012), koto wooden-body modes:
 * https://www.comsol.com/paper/download/159347/coaldrake_poster.pdf
 * Zhang et al. (2019), guzheng string/bridge/body separation:
 * https://arxiv.org/abs/1910.05447 ; Yang and Tsai (2013), pluck position:
 * https://doi.org/10.6244/JOMR.2013.19.01
 * Chen and Huang (2011), pipa commuted-body and register-loss model:
 * https://doi.org/10.1109/JSTSP.2011.2162816
 * Only koto modal centres are published measurements; the remaining body-control
 * modes and out-of-range decay curves are estimates, not coefficients from papers.
 *
 *   bun tools/analyze/asia.ts corpus [koto|guzheng|pipa]
 *   bun tools/analyze/asia.ts fit [koto|guzheng|pipa]
 *   bun tools/analyze/asia.ts compare [koto|guzheng|pipa]
 *
 * `fit` analyses, refines decay/noise envelopes, writes the spectral model and
 * calibrates equal-tempered pitch. `compare` fits a commuted waveguide's losses and
 * inverse-filtered pluck spectrum, then measures both methods. Trial models/scores
 * remain in samples/asia-work; only the winning spectral data ships.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { registerData } from '../../src/synth/data'
import { ASIA, type AsianBody } from '../../src/synth/instruments/asia'
import {
  commutedNote,
  loopLoss,
  stringLoop,
  type PluckedModel,
} from '../../src/synth/instruments/commuted'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import {
  decodeModel,
  encodeModel,
  SILENT_DB,
  type SpectralModel,
  type SpectralNote,
} from '../../src/synth/spectral/format'
import { renderSpectral } from '../../src/synth/spectral/voice'
import { analyse, attackStart } from './analyze'
import {
  CORPUS,
  SR,
  VELOCITY,
  corpusIndex,
  soundingSeconds,
  writeWav,
  type CorpusNote,
} from './audio'
import { fft } from './dsp'
import { distance } from './score'
import { spectralAudio } from './spectral-audio'

type Name = 'koto' | 'guzheng' | 'pipa'
const NAMES: Name[] = ['koto', 'guzheng', 'pipa']
const WORK = join(dirname(CORPUS), 'asia-work')
const MODELS = join(import.meta.dirname, '../../models')
const rounded = (v: number) => Math.round(v * 1000) / 1000

/** Selected plain plucks: item ID, MIDI, crop start/end in original-preview seconds. */
const CUTS: Record<Name, [string, number, number, number][]> = {
  koto: [
    ['175672', 50, 0.204, 0.422],
    ['714936', 76, 0.635, 1.025],
    ['714936', 74, 1.03, 1.36],
    ['714936', 71, 1.365, 1.73],
    ['714936', 65, 4.078, 4.58],
    ['714936', 57, 12.473, 13.75],
    ['714936', 62, 22.475, 23.1],
    ['714936', 64, 26.097, 26.69],
    ['714936', 67, 28.511, 29.11],
    ['714936', 69, 29.12, 29.72],
    ['714936', 82, 31.529, 31.79],
  ],
  guzheng: [
    ['396868', 74, 11.934, 14.78],
    ['396868', 72, 17.192, 18.92],
    ['396868', 67, 21.876, 24.12],
    ['396868', 65, 29.933, 33.6],
    ['396868', 62, 38.159, 40.94],
    ['396868', 60, 50.945, 53.68],
    ['396868', 57, 53.804, 58.9],
    ['396868', 55, 74.467, 77.8],
    ['396868', 53, 80.852, 83.54],
    ['396868', 50, 89.393, 91.95],
    ['396868', 48, 96.202, 100.48],
    ['396868', 45, 103.975, 106.8],
    ['396868', 43, 110.42, 113.5],
    ['396868', 41, 117.175, 120.9],
    ['396868', 38, 129.058, 132.8],
  ],
  pipa: [
    ['569572', 62, 0.025, 0.58],
    ['569572', 66, 1.527, 2.26],
    ['569572', 69, 0.979, 1.52],
    ['569572', 59, 4.461, 4.69],
    ['569572', 64, 2.276, 2.67],
  ],
}

const BODIES: Record<Name, Pick<AsianBody, 'modes' | 'decay'>> = {
  koto: {
    modes: [
      [98, 8, 5],
      [211, 11, 7],
      [343, 10, 6],
      [404, 12, 10],
      [441, 9, 5],
      [480, 8, 4],
      [534, 7, 5],
      [824, 6, 5],
    ],
    decay: [
      [43, 3.8],
      [55, 3.4],
      [67, 2.6],
      [79, 1.9],
      [91, 1.4],
    ],
  },
  guzheng: {
    modes: [
      [92, 5, 5],
      [185, 7, 7],
      [310, 8, 8],
      [450, 7, 6],
      [680, 6, 5],
      [980, 4, 4],
      [1450, 3, 3],
    ],
    decay: [
      [38, 6.5],
      [50, 6],
      [62, 5],
      [74, 3.9],
      [91, 2.5],
    ],
  },
  pipa: {
    modes: [
      [150, 3, 4],
      [285, 4, 8],
      [490, 5, 7],
      [740, 4, 6],
      [1120, 4, 5],
      [1900, 3, 3],
    ],
    decay: [
      [45, 2.4],
      [57, 1.8],
      [69, 1.3],
      [81, 0.95],
      [89, 0.75],
    ],
  },
}

function corpus(name: Name) {
  const dir = join(CORPUS, name)
  mkdirSync(dir, { recursive: true })
  const decoded = new Map<string, Float64Array>()
  const notes: CorpusNote[] = []
  for (const [id, midi, from, to] of CUTS[name]) {
    let x = decoded.get(id)
    if (!x) {
      // Decode only the used part of the 24-minute session, with no intermediate file.
      const end = Math.max(...CUTS[name].filter((cut) => cut[0] === id).map((cut) => cut[3]))
      const file = join(dirname(CORPUS), 'free', name, `freesound-${id}-hq.mp3`)
      const raw = execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          file,
          '-t',
          String(end),
          '-ac',
          '1',
          '-ar',
          String(SR),
          '-f',
          'f64le',
          '-',
        ],
        { maxBuffer: 1 << 28 },
      )
      x = new Float64Array(raw.buffer, raw.byteOffset, raw.byteLength / 8).slice()
      decoded.set(id, x)
    }
    let note = x.slice(Math.round(from * SR), Math.round(to * SR))
    const hz = name === 'guzheng' ? 40 : 50
    biquad(note, 'highpass', hz, Math.SQRT1_2, SR)
    note.reverse()
    biquad(note, 'highpass', hz, Math.SQRT1_2, SR)
    note.reverse()
    // The crop includes 30 ms of lead-in found by spectral flux. A previous
    // string's tail must not make the attack detector start on that lead-in.
    const trim = Math.max(Math.round(0.03 * SR), attackStart(note) - Math.round(0.005 * SR))
    note = note.subarray(trim)
    const file = `mf-${midi}-${id}.wav`
    writeWav(join(dir, file), note)
    notes.push({
      midi,
      dynamic: 'mf',
      file,
      source: `Freesound ${id}, ${(from + trim / SR).toFixed(3)}–${to.toFixed(3)} s; no documented dynamic layer`,
    })
  }
  notes.sort((a, b) => a.midi - b.midi)
  writeFileSync(join(dir, 'index.json'), JSON.stringify(notes, null, 1) + '\n')
  console.log(`${name}: ${notes.length} plain plucks, MIDI ${notes[0]!.midi}–${notes.at(-1)!.midi}`)
}

interface Measured {
  note: CorpusNote
  x: Float64Array
  s: SpectralNote
}

function input(note: CorpusNote, x: Float64Array, release: number) {
  const hold = Math.max(0.1, soundingSeconds(x) - 0.1)
  return {
    midi: note.midi,
    f: mtof(note.midi),
    hold,
    vel: VELOCITY[note.dynamic],
    sr: SR,
    n: Math.ceil((hold + release + 0.01) * SR),
    p: { decay: 1, release },
    rng: mulberry32(1),
  }
}

/** Resample a measured envelope to bake a decay-time refinement into parameter data. */
function stretched(env: Float64Array, grid: number[], scale: number, db = 0) {
  return Float64Array.from(grid, (time) => {
    const t = time <= 60 ? time : 60 + (time - 60) / scale
    const upper = grid.findIndex((g) => g >= t)
    if (upper <= 0) return env[upper < 0 ? env.length - 1 : 0]! + db
    const lo = upper - 1
    const mix = (t - grid[lo]!) / (grid[upper]! - grid[lo]!)
    return Math.max(SILENT_DB, env[lo]! + mix * (env[upper]! - env[lo]!) + db)
  })
}

/** A phrase cut is a missing tail, not a measured damper closing. */
function extendTails(name: Name, model: SpectralModel, measured: Measured[]) {
  const decay = BODIES[name].decay
  for (const { note, x, s } of measured) {
    const seconds = x.length / SR
    // The general analyser already continues recordings of 2.5 s or longer.
    if (seconds >= 2.5) continue
    let last = 0
    model.grid.forEach((ms, i) => {
      if (ms <= 1000 * (seconds - 0.03)) last = i
    })
    const previous = Math.max(0, last - 2)
    const upper = decay.findIndex((row) => row[0]! >= note.midi)
    const lo = decay[Math.max(0, upper < 0 ? decay.length - 1 : upper - 1)]!
    const hi = decay[upper < 0 ? decay.length - 1 : upper]!
    const mix = hi[0] === lo[0] ? 0 : (note.midi - lo[0]!) / (hi[0]! - lo[0]!)
    const t60 = lo[1]! + mix * (hi[1]! - lo[1]!)
    const continueEnvelope = (env: Float64Array, minimum: number, maximum: number) => {
      if (env[last]! < -100) return
      const rate =
        (1000 * (env[previous]! - env[last]!)) / (model.grid[last]! - model.grid[previous]!)
      const loss = Math.max(minimum, Math.min(maximum, rate))
      for (let j = last + 1; j < env.length; j++)
        env[j] = Math.max(
          SILENT_DB,
          env[last]! - (loss * (model.grid[j]! - model.grid[last]!)) / 1000,
        )
    }
    for (const partial of s.partials) {
      // Positive measured decay wins; a beating/swell segment uses the register's
      // acoustic loss estimate, with increasing minimum loss for upper modes.
      const rate = (60 / t60) * Math.sqrt(partial.k)
      continueEnvelope(partial.env, 0.5 * rate, 4 * rate)
    }
    // Residual room/contact noise must fade, rather than turn into a held hiss.
    for (const env of s.noise) continueEnvelope(env, 60, 180)
  }
}

/** Search the worst notes first, keeping only changes that improve the shipped encoding. */
function refine(name: Name, model: SpectralModel, measured: Measured[]) {
  const rel = ASIA[name].params.release.default
  const scores = measured.map(({ note, x }, i) => ({
    i,
    score: distance(renderSpectral({ ...model, notes: [model.notes[i]!] }, input(note, x, rel)), x)
      .envelope,
  }))
  for (const { i } of scores.sort((a, b) => b.score - a.score)) {
    const { note, x } = measured[i]!
    const base = model.notes[i]!
    let best = { score: Infinity, note: base, scale: 1, noise: 1 }
    for (const scale of [0.85, 1, 1.15, 1.3])
      for (const noise of [0.65, 1, 1.25]) {
        const candidate = {
          ...base,
          partials: base.partials.map((p) => ({ ...p, env: stretched(p.env, model.grid, scale) })),
          noise: base.noise.map((env) => stretched(env, model.grid, scale, 20 * Math.log10(noise))),
        }
        const encoded = decodeModel(encodeModel({ ...model, notes: [candidate] }))
        const d = distance(renderSpectral(encoded, input(note, x, rel)), x)
        if (d.envelope < best.score)
          best = { score: d.envelope, note: encoded.notes[0]!, scale, noise }
      }
    model.notes[i] = best.note
    console.log(
      `${name} ${note.midi}: decay ×${best.scale}, noise ×${best.noise}, ${best.score.toFixed(2)} dB`,
    )
  }
}

/** Normalized square difference pitch, matching the family tuning acceptance. */
function pitchOf(x: Float64Array, expected: number): number {
  const period = SR / expected
  const maxLag = Math.ceil(period * 2.5)
  const w = Math.min(x.length - maxLag - 1, Math.max(4096, Math.ceil(period * 12)))
  const nsdf = new Float64Array(maxLag + 2)
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    let r = 0
    let m = 0
    for (let i = 0; i < w; i++) {
      const a = x[i]!
      const b = x[i + tau]!
      r += a * b
      m += a * a + b * b
    }
    nsdf[tau] = m > 0 ? (2 * r) / m : 0
  }
  const maxima: number[] = []
  let tau = 1
  while (tau <= maxLag && nsdf[tau]! > 0) tau++
  let best = -1
  for (; tau <= maxLag; tau++) {
    if (nsdf[tau]! > 0 && nsdf[tau]! >= nsdf[tau - 1]! && nsdf[tau]! >= nsdf[tau + 1]!) {
      if (best < 0 || nsdf[tau]! > nsdf[best]!) best = tau
    }
    if (best > 0 && (nsdf[tau]! <= 0 || tau === maxLag)) {
      maxima.push(best)
      best = -1
    }
  }
  if (!maxima.length) return 0
  // each key maximum refined by a parabola through it and its neighbours
  const refined = maxima.map((t) => {
    const a = nsdf[t - 1]!
    const b = nsdf[t]!
    const c = nsdf[t + 1]!
    const den = a - 2 * b + c
    const shift = den === 0 ? 0 : (0.5 * (a - c)) / den
    return { lag: t + shift, height: b - 0.25 * (a - c) * shift }
  })
  const top = Math.max(...refined.map((r) => r.height))
  const lag = refined.find((r) => r.height >= 0.9 * top)!.lag
  // short periods: refine at the peak a whole number of periods away (~64 samples)
  const times = Math.floor(64 / lag)
  if (times < 2) return SR / lag
  const near = Math.round(lag * times)
  const at = (tau: number) => {
    let r = 0
    let m = 0
    for (let i = 0; i < w; i++) {
      r += x[i]! * x[i + tau]!
      m += x[i]! * x[i]! + x[i + tau]! * x[i + tau]!
    }
    return m > 0 ? (2 * r) / m : 0
  }
  let t = near
  while (at(t + 1) > at(t)) t++
  while (at(t - 1) > at(t)) t--
  const a = at(t - 1)
  const b = at(t)
  const c = at(t + 1)
  const den = a - 2 * b + c
  return SR / ((t + (den === 0 ? 0 : (0.5 * (a - c)) / den)) / times)
}

function fit(name: Name) {
  const notes = corpusIndex(name)
  const model = analyse(name, notes, { kind: 'decaying', phases: true }, console.log)
  const measured = notes.map((note, i) => ({
    note,
    x: spectralAudio(name, note),
    s: model.notes[i]!,
  }))
  extendTails(name, model, measured)
  refine(name, model, measured)
  const bytes = encodeModel(model)
  const file = `asia-${name}.bin`
  writeFileSync(join(MODELS, file), bytes)
  registerData(file, bytes)
  const voice = ASIA[name]
  const body: AsianBody = {
    ...BODIES[name],
    range: [notes[0]!.midi, notes.at(-1)!.midi],
    first: voice.range[0],
    pitch: new Array(voice.range[1] - voice.range[0] + 1).fill(0),
  }
  registerData(`body-${name}.json`, new TextEncoder().encode(JSON.stringify(body)))
  const p = Object.fromEntries(Object.entries(voice.params).map(([k, value]) => [k, value.default]))
  for (let midi = voice.range[0]; midi <= voice.range[1]; midi++) {
    const f = mtof(midi)
    const x = voice.render({
      midi,
      f,
      hold: 1.5,
      vel: 1,
      p,
      sr: SR,
      n: Math.ceil(voice.seconds(p, 1.5) * SR),
      rng: mulberry32(1),
    })
    const cents = 1200 * Math.log2(pitchOf(x.subarray(Math.round(0.06 * SR)), f) / f)
    // A weak fundamental can make the tracker follow its octave; never transpose a key.
    body.pitch[midi - body.first] = Math.round(10 * (cents - 1200 * Math.round(cents / 1200))) / 10
  }
  const json = JSON.stringify(body) + '\n'
  writeFileSync(join(MODELS, `body-${name}.json`), json)
  console.log(
    `${name}: ${bytes.length} envelope bytes + ${Buffer.byteLength(json)} body/tuning bytes`,
  )
}

/** Fit per-register loop loss, then the inverse-filtered pluck/body band spectrum. */
function waveguide(model: SpectralModel, notes: Measured[]) {
  const loops = notes.map(({ note, x, s }) => {
    const f0 = 440 * 2 ** ((note.midi - 69) / 12),
      points: { w: number; y: number; weight: number }[] = []
    for (const p of s.partials) {
      const top = Math.max(...p.env)
      if (top < -65) continue
      const ts = model.grid
        .map((t, i) => ({ t: t / 1000, v: p.env[i]! }))
        .filter((r) => r.t >= 0.035 && r.t < Math.min(0.8, (x.length / SR) * 0.8) && r.v > top - 30)
      if (ts.length < 3) continue
      const mt = ts.reduce((s, r) => s + r.t, 0) / ts.length,
        mv = ts.reduce((s, r) => s + r.v, 0) / ts.length
      const slope =
        ts.reduce((s, r) => s + (r.t - mt) * (r.v - mv), 0) /
        ts.reduce((s, r) => s + (r.t - mt) ** 2, 0)
      if (slope >= -0.5) continue
      points.push({
        w: (2 * Math.PI * p.k * f0) / SR,
        y: (-slope * Math.LN10) / 20 / f0,
        weight: 10 ** (top / 40),
      })
    }
    let best = { err: Infinity, a: 0, b: 0, c: 0.005 }
    for (let a = 0; a < 0.95; a += 0.025)
      for (let b = -a; b <= Math.min(0.5, -a + 0.2) + 1e-6; b += 0.005) {
        const sw = points.reduce((s, p) => s + p.weight, 0)
        const c = Math.max(
          0.00001,
          points.reduce((s, p) => s + p.weight * (p.y - loopLoss(a, b, p.w)), 0) / sw,
        )
        const err =
          points.reduce((s, p) => s + p.weight * (p.y - loopLoss(a, b, p.w) - c) ** 2, 0) / sw
        if (err < best.err) best = { err, a, b, c }
      }
    const t60 = Math.log(1000) / (f0 * (best.c + loopLoss(best.a, best.b, (2 * Math.PI * f0) / SR)))
    return [note.midi, rounded(t60), rounded(best.a), rounded(best.b)]
  })
  const size = 8192
  const spectra = notes.map(({ note, x }, a) => {
    const r = loops[a]!,
      sl = stringLoop(440 * 2 ** ((note.midi - 69) / 12), SR, r[1]!, r[2]!, r[3]!)
    const re = new Float64Array(size),
      im = new Float64Array(size),
      len = Math.min(4096, x.length)
    let prev = 0,
      pole = 0,
      apIn = 0,
      apOut = 0
    for (let i = 0; i < len; i++) {
      const delayed = i >= sl.len ? x[i - sl.len]! : 0
      const zero = (delayed + sl.b * prev) / (1 + sl.b)
      prev = delayed
      pole = (1 - sl.a) * zero + sl.a * pole
      const all = sl.ap * pole + apIn - sl.ap * apOut
      apIn = pole
      apOut = all
      const fade = i < len / 2 ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - len / 2)) / (len / 2))
      re[i] = (x[i]! - sl.g * all) * fade
    }
    fft(re, im)
    const power = Float64Array.from({ length: size / 2 }, (_, k) => re[k]! ** 2 + im[k]! ** 2)
    return Array.from({ length: 27 }, (_, b) => {
      const f = 50 * 2 ** (b / 3),
        lo = Math.max(1, Math.round((f * 2 ** (-1 / 6) * size) / SR)),
        hi = Math.min(power.length - 1, Math.max(lo, Math.round((f * 2 ** (1 / 6) * size) / SR)))
      let sum = 0
      for (let k = lo; k <= hi; k++) sum += power[k]!
      return rounded(10 * Math.log10(sum / Math.max(1, hi - lo + 1) + 1e-20))
    })
  })
  const wave: PluckedModel = {
    anchors: notes.map((n) => n.note.midi),
    loop: loops,
    bands: spectra.map((b) => [b, b, b]),
    detail: new Array(126).fill(0),
  }
  // A short phrase cannot identify both a body impulse and arbitrary string losses;
  // refine only each measured register's decay, leaving its excitation unchanged.
  for (let i = 0; i < notes.length; i++) {
    const { note, x } = notes[i]!,
      hold = Math.max(0.1, soundingSeconds(x) - 0.1)
    const trial = (scale: number) => {
      const loop = wave.loop.map((r, j) => (j === i ? [r[0]!, r[1]! * scale, r[2]!, r[3]!] : r))
      const out = commutedNote(
        {
          f: 440 * 2 ** ((note.midi - 69) / 12),
          midi: note.midi,
          hold,
          vel: 0.6,
          p: {},
          sr: SR,
          n: Math.ceil((hold + 0.3) * SR),
          rng: mulberry32(1),
        },
        { ...wave, loop },
        { decay: 1, brightness: 0, position: 0, tilt: 0, treble: 1, release: 0.15, level: 0.75 },
      )
      return distance(out, x).envelope
    }
    const scales = [0.5, 0.75, 1, 1.5, 2]
    const scores = scales.map(trial)
    const best = scales[scores.indexOf(Math.min(...scores))]!
    wave.loop[i]![1] = rounded(wave.loop[i]![1]! * best)
  }
  return wave
}

function compare(name: Name) {
  const model = decodeModel(readFileSync(join(MODELS, `asia-${name}.bin`)))
  const notes = corpusIndex(name).map((note, i) => ({
    note,
    x: spectralAudio(name, note),
    s: model.notes[i]!,
  }))
  const wave = waveguide(model, notes)
  const rows = notes.map(({ note, x }) => {
    const v = input(note, x, ASIA[name].params.release.default)
    const spectral = distance(renderSpectral(model, v), x)
    const commuted = distance(
      commutedNote({ ...v, rng: mulberry32(1) }, wave, {
        decay: 1,
        brightness: 0,
        position: 0,
        tilt: 0,
        treble: 1,
        release: v.p.release,
        level: 0.75,
      }),
      x,
    )
    return { midi: note.midi, spectral, commuted }
  })
  const mean = (method: 'spectral' | 'commuted') => ({
    envelope: rows.reduce((sum, row) => sum + row[method].envelope, 0) / rows.length,
    mfcc: rows.reduce((sum, row) => sum + row[method].mfcc, 0) / rows.length,
  })
  mkdirSync(WORK, { recursive: true })
  writeFileSync(join(WORK, `${name}-waveguide.json`), JSON.stringify(wave) + '\n')
  const scores = { spectral: mean('spectral'), commuted: mean('commuted'), rows }
  writeFileSync(join(WORK, `${name}-methods.json`), JSON.stringify(scores, null, 1) + '\n')
  console.log(name, scores.spectral, scores.commuted)
}

function main(argv: string[]) {
  const [command, only] = argv
  if (
    !['corpus', 'fit', 'compare'].includes(command ?? '') ||
    (only && !NAMES.includes(only as Name))
  )
    throw new Error('usage: asia.ts corpus|fit|compare [koto|guzheng|pipa]')
  for (const name of only ? [only as Name] : NAMES) {
    if (command === 'corpus') corpus(name)
    else if (command === 'fit') fit(name)
    else compare(name)
  }
}

if (process.argv[1]?.endsWith('asia.ts')) main(process.argv.slice(2))
