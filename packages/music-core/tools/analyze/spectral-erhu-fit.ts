// SPDX-License-Identifier: Apache-2.0
/** Refine erhu harmonic/noise envelopes against the canonical log-mel metric; retain the best iteration.
 * bun tools/analyze/spectral-erhu-fit.ts [models/erhu.bin]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { erhuVoice } from '../../src/synth/spectral/erhu'
import { registerData } from '../../src/synth/data'
import { encodeModel, decodeModel } from '../../src/synth/spectral/format'
import { mulberry32 } from '../../src/synth/prng'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { corpusIndex, SR, soundingSeconds } from './audio'
import { spectralAudio } from './spectral-audio'
import { melDb, distance } from './spectral-distance'
import { melFilters } from './dsp'
const path = process.argv[2] ?? 'models/erhu.bin'
const base = readFileSync(path)
let model = decodeModel(base)
const params = Object.fromEntries(Object.entries(erhuVoice.params).map(([k, s]) => [k, s.default]))
const normal = (x: Float64Array, n: number) => {
  const out = x.slice(0, n)
  for (let pass = 0; pass < 2; pass++) biquad(out, 'highpass', 25, Math.SQRT1_2, SR)
  const rms = Math.sqrt(out.reduce((s, v) => s + v * v, 0) / out.length)
  return out.map((v) => v / rms)
}
const corpus = corpusIndex('erhu').map((c) => {
  const x = spectralAudio('erhu', c)
  const n = Math.min(x.length, SR * 3)
  return {
    c,
    x,
    n,
    hold: Math.max(0.1, soundingSeconds(x) - 0.1),
    mel: melDb(normal(x, n), Math.floor(n / 512)),
  }
})
const centres = melFilters(40, 2048, SR).map((filter) => {
  let sum = 0,
    weight = 0
  filter.forEach((v, i) => {
    sum += (v * i * SR) / 2048
    weight += v
  })
  return sum / weight
})
const atfreq = (values: Float64Array, hz: number) => {
  const hi = centres.findIndex((c) => c >= hz)
  if (hi <= 0) return values[hi === 0 ? 0 : 39]!
  const u = Math.log(hz / centres[hi - 1]!) / Math.log(centres[hi]! / centres[hi - 1]!)
  return values[hi - 1]! * (1 - u) + values[hi]! * u
}
let best = Infinity
for (let iteration = 0; iteration < 6; iteration++) {
  model = decodeModel(encodeModel(model))
  registerData('erhu.bin', encodeModel(model))
  let total = 0,
    mfcc = 0
  for (const { c, x, hold } of corpus) {
    const one = erhuVoice.render({
      f: mtof(c.midi),
      midi: c.midi,
      vel: 0.6,
      hold,
      p: params,
      sr: SR,
      n: Math.ceil(erhuVoice.seconds(params, hold) * SR),
      rng: mulberry32(1),
    })
    const d = distance(one, x)
    total += d.envelope
    mfcc += d.mfcc
  }
  console.log(
    `iteration ${iteration}: ${(total / corpus.length).toFixed(4)} dB / ${(mfcc / corpus.length).toFixed(3)}`,
  )
  if (total < best) {
    best = total
    writeFileSync(path, encodeModel(model))
  } else break
  const next = decodeModel(encodeModel(model))
  for (const { c, n, hold, mel } of corpus) {
    const note = next.notes.find((n) => n.midi === c.midi)!
    const one = erhuVoice.render({
      f: mtof(c.midi),
      midi: c.midi,
      vel: 0.6,
      hold,
      p: params,
      sr: SR,
      n: Math.ceil(erhuVoice.seconds(params, hold) * SR),
      rng: mulberry32(1),
    })
    const actual = melDb(normal(one, n), mel.length)
    const floors = centres.map((_, b) => {
      const a = mel.map((f) => f[b]!).sort((a, b) => a - b)
      return a[Math.floor(a.length * 0.1)]! + 3
    })
    const errors = mel.map((f, i) =>
      f.map((v, b) =>
        v > floors[b]! ? Math.max(-8, Math.min(8, v - Math.max(actual[i]![b]!, floors[b]!))) : 0,
      ),
    )
    const correction = (hz: number, j: number) => {
      const t = model.grid[j]!
      const radius = Math.max(
        40,
        0.17 * ((model.grid[j + 1] ?? t + 100) - (model.grid[j - 1] ?? 0)),
      )
      let sum = 0,
        weight = 0
      for (let frame = 0; frame < mel.length; frame++) {
        const ms = ((frame * 512 + 1024) / SR) * 1000
        const w = Math.max(0, 1 - Math.abs(ms - t) / radius)
        sum += w * atfreq(errors[frame]!, hz)
        weight += w
      }
      return weight ? sum / weight : 0
    }
    for (const p of note.partials)
      p.env = p.env.map((db, j) =>
        db <= -100 ? db : db + 0.55 * correction(mtof(c.midi) * p.k, j),
      )
    note.noise = note.noise.map((env, b) =>
      env.map((db, j) => (db <= -100 ? db : db + 0.35 * correction(model.bands[b]!, j))),
    )
  }
  model = next
}
