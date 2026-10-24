// SPDX-License-Identifier: Apache-2.0
/**
 * Refines the folk commuted models against their complete CC0 corpora after
 * `bun tools/analyze/commuted.ts <name> <name> --step <3 for harp, 2 otherwise>`.
 * `bun tools/analyze/folk.ts <harp|banjo|ukulele>` adjusts each register, worst first,
 * keeping only changes that improve the complete corpus. No audio enters the model.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataOf, registerData } from '../../src/synth/data'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { FOLK } from '../../src/synth/instruments/folk'
import type { PluckedModel } from '../../src/synth/instruments/commuted'
import { mtof, type Voice } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { SR, VELOCITY, corpusAudio, corpusIndex, soundingSeconds } from './audio'
import { distance, SCORES } from './score'
import { stft } from './dsp'

const name = process.argv[2] as 'harp' | 'banjo' | 'ukulele'
if (!['harp', 'banjo', 'ukulele'].includes(name)) {
  throw new Error('usage: folk.ts <harp|banjo|ukulele>')
}
const file = `body-${name}.json`
const path = join(import.meta.dirname, '../../models', file)
const model: PluckedModel = JSON.parse(readFileSync(path, 'utf8'))
// A passive string loses energy at every frequency; unconstrained noisy decay fits
// can otherwise amplify near Nyquist during a long held banjo note.
for (const row of model.loop) row[3] = Math.max(-row[2]!, row[3]!)
if (name === 'harp') {
  // Fundamental regressions over 0.06–3 s of the CC0 E1/G1 notes (sigma 0.14065,
  // 0.16038). The broadband fit otherwise trades the quiet fundamental for an
  // unrealistically long decay while matching the much louder upper partials.
  for (const row of model.loop) {
    if (row[0] === 28) row[1] = Math.min(row[1]!, 49.11)
    if (row[0] === 31) row[1] = Math.min(row[1]!, 43.07)
  }
}
loadDataFromDisk()
const voice: Voice = FOLK[name]
const p = Object.fromEntries(Object.entries(voice.params).map(([k, v]) => [k, v.default]))
const notes = corpusIndex(name).map((note) => {
  const reference = corpusAudio(name, note)
  const hold = Math.max(0.1, soundingSeconds(reference) - 0.1)
  return { ...note, reference, hold }
})
function render(note: (typeof notes)[number]) {
  return voice.render({
    f: mtof(note.midi),
    midi: note.midi,
    vel: VELOCITY[note.dynamic],
    hold: note.hold,
    p,
    sr: SR,
    n: Math.ceil(voice.seconds(p, note.hold) * SR),
    rng: mulberry32(1),
  })
}
const encode = () => new TextEncoder().encode(JSON.stringify(model))
const score = () => {
  registerData(file, encode())
  return notes.map((note) => {
    const x = render(note)
    return distance(x, note.reference)
  })
}
const mean = (rows: ReturnType<typeof score>) =>
  rows.reduce((s, r) => s + r.envelope, 0) / rows.length
let rows = score()
let best = mean(rows)
console.log(`${name} initial: ${best.toFixed(3)} dB`)
// A band's broad correction is determined by the actual residual, not by instrument labels.
const frequency = (band: number) => 50 * 2 ** (band / 3)
for (const step of process.argv.includes('--residual') ? [] : [4, 2]) {
  const ranked = model.anchors
    .map((midi, i) => ({
      i,
      error: notes.reduce((s, n, j) => s + rows[j]!.envelope / (1 + Math.abs(n.midi - midi)), 0),
    }))
    .sort((a, b) => b.error - a.error)
  for (const { i } of ranked) {
    // Only renders influenced by this anchor are needed for an exact change in corpus mean.
    const low = model.anchors[i - 1] ?? -Infinity
    const high = model.anchors[i + 1] ?? Infinity
    const affected = notes
      .map((n, j) => (n.midi > low && n.midi < high ? j : -1))
      .filter((j) => j >= 0)
    const evaluate = () => {
      registerData(file, encode())
      const next = [...rows]
      for (const j of affected) {
        const note = notes[j]!
        const x = render(note)
        next[j] = distance(x, note.reference)
      }
      return next
    }
    for (const [from, to] of [
      [0, 350],
      [350, 1200],
      [1200, 4000],
      [4000, Infinity],
    ]) {
      const original = model.bands[i]!.map((r) => [...r])
      let chosen = original
      let improved = rows
      for (const delta of [-step, step]) {
        model.bands[i] = original.map((r) =>
          r.map((v, k) => v + (frequency(k) >= from! && frequency(k) < to! ? delta : 0)),
        )
        const candidate = evaluate()
        if (mean(candidate) < best) {
          best = mean(candidate)
          chosen = model.bands[i]!
          improved = candidate
        }
      }
      model.bands[i] = chosen
      rows = improved
    }
    const original = model.loop[i]![1]!
    let chosen = original
    let improved = rows
    for (const scale of step === 4 ? [0.6, 1.6] : [0.8, 1.25]) {
      model.loop[i]![1] = Math.round(original * scale * 100) / 100
      const candidate = evaluate()
      if (mean(candidate) < best) {
        best = mean(candidate)
        chosen = model.loop[i]![1]!
        improved = candidate
      }
    }
    model.loop[i]![1] = chosen
    rows = improved
    console.log(`${name} MIDI ${model.anchors[i]}: ${best.toFixed(3)} dB`)
  }
}
/** Mean attack power in the model's third-octave bands, after RMS normalization. */
function bands(x: Float64Array) {
  const size = 4096
  const clip = x.subarray(0, Math.min(x.length, 3 * SR))
  const rms2 = clip.reduce((sum, v) => sum + v * v, 0) / clip.length
  const frames = stft(clip.subarray(0, Math.min(clip.length, Math.round(0.4 * SR))), size, 512)
  return Array.from({ length: 26 }, (_, i) => {
    const f = frequency(i)
    const from = Math.max(1, Math.round(((f / 2 ** (1 / 6)) * size) / SR))
    const to = Math.max(from, Math.round((f * 2 ** (1 / 6) * size) / SR))
    let power = 0
    for (const frame of frames) for (let k = from; k <= to; k++) power += frame[k]!
    return 10 * Math.log10(power / frames.length / (to - from + 1) / rms2 + 1e-20)
  })
}
if (process.argv.includes('--residual')) {
  const reference = notes.map((n) => bands(n.reference))
  for (let pass = 0; pass < 6; pass++) {
    registerData(file, encode())
    const residual = notes.map((n, j) => {
      const actual = bands(render(n))
      const top = Math.max(...reference[j]!)
      return reference[j]!.map((v, k) =>
        v < top - 45 ? 0 : Math.max(-8, Math.min(8, v - actual[k]!)),
      )
    })
    const original = model.bands.map((a) => a.map((d) => [...d]))
    let chosen = original
    let improved = rows
    const previous = best
    for (const scale of [0.5, 1]) {
      model.bands = original.map((anchor, i) =>
        anchor.map((dynamic, d) => {
          const matches = notes
            .map((n, j) => ({ n, j }))
            .filter(
              ({ n }) =>
                ['pp', 'mf', 'ff'][d] === n.dynamic && Math.abs(n.midi - model.anchors[i]!) <= 2,
            )
          if (!matches.length) return dynamic
          return dynamic.map(
            (v, k) =>
              Math.round(
                (v +
                  (scale * matches.reduce((s, { j }) => s + residual[j]![k]!, 0)) /
                    matches.length) *
                  10,
              ) / 10,
          )
        }),
      )
      const candidate = score()
      if (mean(candidate) < best) {
        best = mean(candidate)
        chosen = model.bands
        improved = candidate
      }
    }
    model.bands = chosen
    rows = improved
    console.log(`${name} spectral residual ${pass + 1}: ${best.toFixed(3)} dB`)
    if (previous - best < 0.01) break
  }
}
// A single recorded dynamic cannot establish other dynamics: retain that register's
// measured response instead of the initial fitter's all-register average.
if (notes.every((n) => n.dynamic === 'mf')) {
  for (const anchor of model.bands) {
    anchor[0] = [...anchor[1]!]
    anchor[2] = [...anchor[1]!]
  }
}
registerData(file, encode())
writeFileSync(
  path,
  JSON.stringify({
    $comment:
      'SPDX-License-Identifier: Apache-2.0. Derived CC0 body and loop parameters; no recorded waveform. See docs/spec/music-folk.md.',
    ...JSON.parse(new TextDecoder().decode(dataOf(file))),
  }) + '\n',
)
appendFileSync(
  join(SCORES, `${name}--${name}.json`),
  JSON.stringify({
    label: 'after',
    params: {},
    seconds: 3,
    summary: { envelope: best, mfcc: rows.reduce((s, r) => s + r.mfcc, 0) / rows.length },
    rows: rows.map((r, i) => ({ midi: notes[i]!.midi, dynamic: notes[i]!.dynamic, ...r })),
  }) + '\n',
)
console.log(
  `${name} final: ${best.toFixed(3)} dB / ${(rows.reduce((s, r) => s + r.mfcc, 0) / rows.length).toFixed(2)} MFCC`,
)
