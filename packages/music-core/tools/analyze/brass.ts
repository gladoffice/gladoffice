// SPDX-License-Identifier: Apache-2.0
/** Brass model packing, real-player montage and baseline scoring; docs/spec/music-brass.md. */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  decodeModel,
  encodeModel,
  notePeak,
  type SpectralModel,
} from '../../src/synth/spectral/format'
import { biquad } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import {
  CORPUS,
  SR,
  VELOCITY,
  corpusAudio,
  corpusIndex,
  soundingSeconds,
  writeWav,
  type CorpusNote,
  SAMPLES,
} from './audio'

const PREVIOUS = join(SAMPLES, 'prev-synth/packages/music-core')

function compact(model: SpectralModel): SpectralModel {
  return {
    ...model,
    notes: model.notes.map((note) => ({
      ...note,
      partials: note.partials.filter((p) => Math.max(...p.env) >= notePeak(note) - 50),
    })),
  }
}

function pack(root: string, only?: string) {
  const read = (name: string) => decodeModel(readFileSync(join(root, `${name}.bin`)))
  for (const [name, raw] of [
    ['brass-trumpet', 'brass-trumpet'],
    ['brass-trumpet-vib', 'brass-trumpet-vib'],
    ['brass-horn', 'brass-horn'],
    ['brass-section-trombone', 'brass-trombone'],
  ] as const) {
    if (only && name !== only) continue
    const model = compact(read(raw))
    // The section shares the trumpet model; six-semitone trombone anchors keep its total small.
    if (name === 'brass-section-trombone')
      model.notes = model.notes.filter((note) => (note.midi - 40) % 6 === 0)
    const bytes = encodeModel(model)
    writeFileSync(join(import.meta.dirname, '../../models', `${name}.bin`), bytes)
    console.log(`${name}: ${bytes.length} bytes`)
  }
}

/** This is a virtual ensemble of real isolated players, not a recorded ensemble. */
function ensemble() {
  const folder = join(CORPUS, 'brass-section')
  mkdirSync(folder, { recursive: true })
  const straight = corpusIndex('trumpet-novib')
  const trombone = corpusIndex('trombone')
  const index: CorpusNote[] = []
  for (const note of corpusIndex('trumpet')) {
    const same = (n: CorpusNote) => n.midi === note.midi && n.dynamic === note.dynamic
    const second = trombone.find(same)
    const third = straight.find(same)
    if (!second || !third) continue
    const sources = [
      corpusAudio('trumpet', note),
      corpusAudio('trombone', second),
      corpusAudio('trumpet-novib', third),
    ]
    const clips = sources.map((x, player) => {
      for (let pass = 0; pass < 2; pass++) biquad(x, 'highpass', 40, Math.SQRT1_2, SR)
      const half = x.subarray(0, Math.min(x.length, SR / 2))
      const rms = Math.sqrt(half.reduce((s, v) => s + v * v, 0) / half.length)
      const ratio = 2 ** (((player - 1) * 5) / 1200)
      const start = Math.round(player * 0.009 * SR)
      const out = new Float64Array(start + Math.floor((x.length - 1) / ratio))
      for (let i = start; i < out.length; i++) {
        const at = (i - start) * ratio
        const k = Math.floor(at)
        out[i] = (x[k]! + (at - k) * (x[k + 1]! - x[k]!)) * (0.1 / rms)
      }
      return out
    })
    const out = new Float64Array(Math.max(...clips.map((x) => x.length)))
    for (const x of clips)
      for (let i = 0; i < x.length; i++) out[i] = out[i]! + x[i]! / Math.sqrt(3)
    const file = `${note.dynamic}-${note.midi}.wav`
    writeWav(join(folder, file), out)
    index.push({
      ...note,
      file,
      source: `Virtual section: ${note.source}; ${second.source}; ${third.source}`,
    })
  }
  writeFileSync(join(folder, 'index.json'), JSON.stringify(index, null, 1) + '\n')
  writeFileSync(
    join(folder, 'SOURCE.txt'),
    'Virtual ensemble assembled from isolated Iowa MIS recordings; not a recorded ensemble.\n' +
      'Author: Lawrence Fritts / University of Iowa Electronic Music Studios. Trumpet: Aren Van Houzen; tenor trombone performer not listed.\n' +
      'Pages: https://theremin.music.uiowa.edu/MISBbtrumpet.html and https://theremin.music.uiowa.edu/MIStenortrombone.html\n' +
      'File URLs: ../../iowa/trumpet/SOURCE.txt and ../../iowa/trombone/SOURCE.txt\n' +
      'Licence from https://theremin.music.uiowa.edu/MIS.html: "may be downloaded and used for any projects, without restrictions".\n' +
      'Derived: 2026-10-23; 40 Hz highpass, equal RMS, -5/0/+5 cents, 0/9/18 ms offsets.\n',
  )
  console.log(`brass-section: ${index.length} reference notes`)
}

/** Use today's distance metric on the previous renderer. */
async function previous(preset: string, instrument: string) {
  const { SCORES, distance } = await import('./score')
  const core = await import(join(PREVIOUS, 'src/index.ts'))
  const synth = await import(join(PREVIOUS, 'src/synth/instruments.ts'))
  const rows = []
  for (const note of corpusIndex(instrument)) {
    const reference = corpusAudio(instrument, note)
    const hold = Math.max(0.1, soundingSeconds(reference) - 0.1)
    const x = synth.renderVoice(
      preset,
      core.defaultParams(preset),
      [note.midi],
      hold,
      VELOCITY[note.dynamic],
      SR,
      mulberry32(1),
    )
    rows.push({ midi: note.midi, dynamic: note.dynamic, ...distance(x, reference) })
  }
  const summary = {
    envelope: rows.reduce((s, row) => s + row.envelope, 0) / rows.length,
    mfcc: rows.reduce((s, row) => s + row.mfcc, 0) / rows.length,
  }
  appendFileSync(
    join(SCORES, `${preset}--${instrument}.json`),
    JSON.stringify({ label: 'before', params: {}, seconds: 3, summary, rows }) + '\n',
  )
  console.log(`${preset} vs ${instrument}: ${JSON.stringify(summary)} (${rows.length} notes)`)
}

const [command, a, b] = process.argv.slice(2)
if (command === 'pack') pack(a!, b)
else if (command === 'ensemble') ensemble()
else if (command === 'previous') await previous(a!, b!)
else
  throw new Error(
    'usage: brass.ts pack <raw-directory> [model-name] | ensemble | previous <preset> <corpus>',
  )
