// SPDX-License-Identifier: Apache-2.0
/**
 * Refine the approved oud/kora commuted models against their single-note corpus.
 * Run the coarse inverse-filter fit first: bun tools/analyze/world.ts <oud|kora>.
 * Then: bun tools/analyze/world-plucks.ts <oud|kora>.
 * Only band levels, loop coefficients and ten amplitude-envelope levels are retained.
 * Scores are fitting errors; no held-out dynamics or oud treble recordings exist.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { registerData } from '../../src/synth/data'
import {
  WORLD,
  WORLD_ENVELOPE_TIMES,
  type MeasuredWorldModel,
} from '../../src/synth/instruments/world'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { corpusAudio, corpusIndex, soundingSeconds, SR, VELOCITY } from './audio'
import { distance } from './score'

const name = process.argv[2]
if (name !== 'oud' && name !== 'kora') throw new Error('usage: world-plucks.ts <oud|kora>')
const file = `body-world-${name}.json`
const path = new URL(`../../models/${file}`, import.meta.url)
const model = JSON.parse(readFileSync(path, 'utf8')) as MeasuredWorldModel
const voice = WORLD[name]
const defaults = Object.fromEntries(
  Object.entries(voice.params).map(([key, s]) => [key, s.default]),
)
const notes = corpusIndex(name)
const polish = process.argv.includes('--polish')
const indices = model.anchors.flatMap((midi, i) =>
  notes.some((note) => note.midi === midi) ? [i] : [],
)
model.anchors = indices.map((i) => model.anchors[i]!)
model.bands = indices.map((i) => model.bands[i]!)
model.loop = indices.map((i) => model.loop[i]!)
model.envelope = polish
  ? indices.map((i) => model.envelope[i]!)
  : model.anchors.map(() => Array<number>(WORLD_ENVELOPE_TIMES.length).fill(0))
model.reference = {
  licence: 'Creative Commons 0',
  pitches: notes.map((note) => note.midi),
  urls:
    name === 'oud'
      ? [172682, 172683, 172684].map(
          (id) => `https://freesound.org/people/hammondman/sounds/${id}/`,
        )
      : ['https://freesound.org/people/nome_diva/sounds/585284/'],
}
function render(candidate: MeasuredWorldModel, midi: number, hold: number, vel: number) {
  registerData(file, new TextEncoder().encode(JSON.stringify(candidate)))
  return voice.render({
    f: mtof(midi),
    midi,
    hold,
    vel,
    p: defaults,
    sr: SR,
    n: Math.ceil(voice.seconds(defaults, hold) * SR),
    rng: mulberry32(1),
  })
}
function energy(x: Float64Array, from: number, to: number) {
  const a = Math.max(0, Math.round(from * SR)),
    b = Math.min(x.length, Math.round(to * SR))
  let sum = 0
  for (let i = a; i < b; i++) sum += x[i]! ** 2
  return sum / Math.max(1, b - a)
}
const only = process.argv
  .find((arg) => arg.startsWith('--notes='))
  ?.slice(8)
  .split(',')
  .map(Number)
for (const note of notes.filter((note) => !only || only.includes(note.midi))) {
  const i = model.anchors.indexOf(note.midi)
  const reference = corpusAudio(name, note)
  const hold = Math.max(0.1, soundingSeconds(reference) - 0.1)
  const vel = VELOCITY[note.dynamic]
  const score = (candidate: MeasuredWorldModel) => {
    const d = distance(render(candidate, note.midi, hold, vel), reference)
    return { ...d, loss: d.envelope + 0.025 * d.mfcc }
  }
  let best = score(model)
  const tryModel = (candidate: MeasuredWorldModel) => {
    const d = score(candidate)
    if (d.loss >= best.loss) return false
    Object.assign(model, candidate)
    best = d
    return true
  }
  // Match measured attack and double decay on a coarse grid, excluding the cut's release.
  const out = render(model, note.midi, hold, vel),
    ref = reference.slice()
  for (const x of [out, ref]) biquad(x, 'highpass', 40, Math.SQRT1_2, SR)
  const env: number[] = []
  for (const time of WORLD_ENVELOPE_TIMES) {
    if (time > Math.min(hold - 0.025, reference.length / SR - 0.04)) {
      env.push(env.at(-1) ?? 0)
      continue
    }
    const width = Math.max(0.008, Math.min(0.08, time / 3))
    env.push(
      10 *
        Math.log10(
          (energy(ref, time - width, time + width) + 1e-12) /
            (energy(out, time - width, time + width) + 1e-12),
        ),
    )
  }
  const center = env[4]!
  for (let j = 0; j < env.length; j++)
    env[j] = Math.round(10 * Math.max(-24, Math.min(24, env[j]! - center))) / 10
  for (const scale of polish ? [] : [0.4, 0.7, 1]) {
    const candidate = structuredClone(model)
    candidate.envelope[i] = env.map((db) => db * scale)
    tryModel(candidate)
  }
  // Refine broad spectral levels rather than retaining any recorded FFT bins.
  if (polish) {
    for (let frame = 0; frame < WORLD_ENVELOPE_TIMES.length; frame++) {
      if (WORLD_ENVELOPE_TIMES[frame]! > hold) break
      for (const change of [-3, 3]) {
        const candidate = structuredClone(model)
        candidate.envelope[i]![frame] = candidate.envelope[i]![frame]! + change
        tryModel(candidate)
      }
    }
    for (const change of [-0.1, 0.1]) {
      const candidate = structuredClone(model)
      const row = candidate.loop[i]!
      const a = Math.max(0, Math.min(0.9, row[2]! + change))
      row[3] = -a + row[3]! + row[2]!
      row[2] = a
      tryModel(candidate)
    }
  }
  for (const delta of polish ? [1] : [4, 2, 1]) {
    for (let band = 0; band < 26; band++)
      for (const sign of [-1, 1]) {
        const candidate = structuredClone(model)
        for (const row of candidate.bands[i]!) row[band] = row[band]! + sign * delta
        tryModel(candidate)
      }
    for (const factor of [0.8, 1.25]) {
      const candidate = structuredClone(model)
      candidate.loop[i]![1] = Math.max(0.15, Math.min(8, candidate.loop[i]![1]! * factor))
      tryModel(candidate)
    }
  }
  console.log(`${name} ${note.midi}: ${best.envelope.toFixed(3)} dB / ${best.mfcc.toFixed(3)}`)
  writeFileSync(
    path,
    JSON.stringify({ $comment: 'SPDX-License-Identifier: Apache-2.0', ...model }) + '\n',
  )
}

if (name === 'oud') {
  // Only G2/A2/C3 were recorded. Fade toward broad oud radiation regions rather
  // than shifting a low note's pitch-specific spectral holes into the treble.
  // Degirmenli (2023), doi:10.7816/idil-12-104-08: 120, 180-220 and 700 Hz.
  // Widths/gains and the shorter treble decay remain acoustic assumptions.
  const low = model.anchors.indexOf(48)
  const response = (hz: number) => {
    let db = -10 * Math.log10(1 + (70 / hz) ** 4) - 40 * Math.log10(1 + (hz / 500) ** 2)
    for (const [f, q, gain] of [
      [120, 3, 9],
      [205, 2.2, 7],
      [700, 1.5, 4],
    ])
      db += gain! / (1 + (q! * (hz / f! - f! / hz)) ** 2)
    return db
  }
  const body = Array.from({ length: 26 }, (_, i) => response(50 * 2 ** (i / 3)))
  const mean = (row: number[]) => row.reduce((sum, db) => sum + db, 0) / row.length
  for (const midi of [60, 76]) {
    const blend = (midi - 48) / 28
    const bands = model.bands[low]!.map((row) => {
      const offset = mean(row) - mean(body)
      return row.map((db, i) => Math.round(10 * (db + blend * (body[i]! + offset - db))) / 10)
    })
    model.anchors.push(midi)
    model.bands.push(bands)
    const loop = model.loop[low]!
    model.loop.push([
      midi,
      Math.round(100 * loop[1]! * 2 ** ((48 - midi) / 48)) / 100,
      loop[2]!,
      loop[3]!,
    ])
    model.envelope.push([...model.envelope[low]!])
  }
  writeFileSync(
    path,
    JSON.stringify({ $comment: 'SPDX-License-Identifier: Apache-2.0', ...model }) + '\n',
  )
}
