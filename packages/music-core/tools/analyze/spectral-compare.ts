// SPDX-License-Identifier: Apache-2.0
/**
 * Spectral realism diagnostics without changing score.ts's default metric.
 * bun tools/analyze/spectral-compare.ts piano piano --windows 0:3,0:10,0:0.15,3:10
 *   [--root <older music-core>] [--model <candidate.bin>] [--notes 24,60,108]
 *   [--label before|after] [--held-out] (pitches absent from the model).
 * Window scores use the same distance, with RMS and hiss measured inside that window.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Voice } from '../../src/synth/instruments/voice'
import { mtof } from '../../src/synth/instruments/voice'
import { decodeModel } from '../../src/synth/spectral/format'
import { SR, VELOCITY, corpusIndex, soundingSeconds } from './audio'
import { spectralAudio } from './spectral-audio'
import { SCORES } from './score'
import { distance } from './spectral-distance'

const argv = process.argv.slice(2)
const option = (name: string) => {
  const at = argv.indexOf(`--${name}`)
  return at < 0 ? undefined : argv[at + 1]
}
const [preset, instrument] = argv
if (!preset || !instrument)
  throw new Error('usage: spectral-compare.ts <preset> <corpus> [options]')
const root = resolve(option('root') ?? join(import.meta.dirname, '../..'))
const { SPECTRAL } = await import(join(root, 'src/synth/instruments/spectral.ts'))
const { loadDataFromDisk } = await import(join(root, 'src/synth/data-disk.ts'))
const { registerData } = await import(join(root, 'src/synth/data.ts'))
const { mulberry32 } = await import(join(root, 'src/synth/prng.ts'))
loadDataFromDisk()
const voice: Voice = SPECTRAL[preset]
if (!voice) throw new Error(`unknown spectral preset: ${preset}`)
const modelPath = option('model')
if (modelPath) registerData(`${preset}.bin`, readFileSync(modelPath))
const analysed = new Set(
  decodeModel(
    readFileSync(option('held-out-from') ?? modelPath ?? join(root, 'models', voice.data![0]!)),
  ).notes.map((note) => note.midi),
)
const windows = (option('windows') ?? '0:3,0:10,0:0.15,3:10').split(',').map((window) => {
  const [from, to] = window.split(':').map(Number)
  if (from === undefined || to === undefined || from < 0 || to <= from)
    throw new Error(`invalid score window: ${window}`)
  return { from, to }
})
const only = option('notes')?.split(',').map(Number)
const p = {
  ...Object.fromEntries(Object.entries(voice.params).map(([key, spec]) => [key, spec.default])),
  ...JSON.parse(option('params') ?? '{}'),
}
const rows: {
  midi: number
  dynamic: string
  heldOut: boolean
  scores: { from: number; to: number; envelope: number; mfcc: number }[]
}[] = []
for (const note of corpusIndex(instrument)) {
  if (only && !only.includes(note.midi)) continue
  const heldOut = !analysed.has(note.midi)
  if (argv.includes('--held-out') && !heldOut) continue
  const reference = spectralAudio(instrument, note)
  const hold = option('hold')
    ? Number(option('hold'))
    : Math.max(0.1, soundingSeconds(reference) - 0.1)
  const render = voice.render({
    f: mtof(note.midi),
    midi: note.midi,
    hold,
    vel: VELOCITY[note.dynamic],
    p,
    sr: SR,
    n: Math.ceil(
      Math.min(
        voice.seconds(p, hold),
        preset === 'piano' ? Math.max(...windows.map((window) => window.to)) + 0.03 : Infinity,
      ) * SR,
    ),
    rng: mulberry32(1),
  })
  const scores = windows.map(({ from, to }) => ({
    from,
    to,
    ...distance(
      render.subarray(Math.round(from * SR)),
      reference.subarray(Math.round(from * SR)),
      to - from,
      argv.includes('--pad'),
    ),
  }))
  rows.push({ midi: note.midi, dynamic: note.dynamic, heldOut, scores })
}
const summary = windows.map(({ from, to }, index) => ({
  from,
  to,
  envelope: rows.reduce((sum, row) => sum + row.scores[index]!.envelope, 0) / rows.length,
  mfcc: rows.reduce((sum, row) => sum + row.scores[index]!.mfcc, 0) / rows.length,
}))
console.log(JSON.stringify({ notes: rows.length, summary }, null, 2))
appendFileSync(
  join(SCORES, `${preset}--${instrument}-windows.json`),
  JSON.stringify({
    label: option('label') ?? '',
    root,
    modelPath,
    pad: argv.includes('--pad'),
    params: p,
    hold: option('hold'),
    heldOutFrom: option('held-out-from'),
    summary,
    rows,
  }) + '\n',
)
