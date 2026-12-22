// SPDX-License-Identifier: Apache-2.0
/**
 * Reference preparation and arbitrary-mode analysis for the three classic keyboards.
 * No waveforms are stored in a model: only frequency ratios and half-dB envelopes.
 *
 * bun tools/analyze/classic-keys.ts corpus
 * bun tools/analyze/classic-keys.ts fit bell|organ
 * bun tools/analyze/classic-keys.ts before bell|organ
 * bun tools/analyze/classic-keys.ts select bell <first-model.json> <second-model.json>
 */
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { defaultParams } from '../../src/model'
import { type ClassicModel } from '../../src/synth/instruments'
import { renderVoice } from '../../src/synth/voice-render'
import { registerData } from '../../src/synth/data'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { mulberry32 } from '../../src/synth/prng'
import {
  SR,
  CORPUS,
  VELOCITY,
  corpusAudio,
  corpusIndex,
  onset,
  soundingSeconds,
  readAudio,
  writeWav,
  type CorpusNote,
  type Dynamic,
  SAMPLES,
} from './audio'
import { distance, SCORES } from './score'
import { amplitudeDb, demodulate, longSpectrum, sampleGrid } from './spectral-partials'

const FREE = join(SAMPLES, 'free')
const GRID = [0, 5, 10, 20, 40, 70, 120, 200, 350, 550, 800, 1200, 1800, 2600, 4000, 6300, 10000]
const round = (v: number, n = 2) => Number(v.toFixed(n))
const key = (s: string) => {
  const m = /^([A-Ga-g])(#?)(\d)$/.exec(s)!
  return (
    12 * (Number(m[3]) + 1) +
    { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]!.toUpperCase()]! +
    (m[2] ? 1 : 0)
  )
}

function corpus() {
  for (const instrument of ['tubular-bells', 'tonewheel-organ']) {
    const source = join(FREE, instrument)
    const target = join(CORPUS, instrument)
    mkdirSync(target, { recursive: true })
    const entries: CorpusNote[] = []
    const sources = readFileSync(join(source, 'SOURCE.txt'), 'utf8')
    for (const file of readdirSync(source)) {
      if (!/\.(wav|mp3)$/.test(file)) continue
      let midi: number, dynamic: Dynamic, url: string
      if (instrument === 'tubular-bells') {
        const m = /chimes_(.*?)_(.*?)_/.exec(file)!
        // VCSL names middle C as C3; the strong modes cluster near 2:3:4 of C4.
        midi = key(m[1]!) + 12
        dynamic = m[2]!.startsWith('p') ? 'pp' : 'ff'
        url = sources
          .split('\n')
          .find((s) => s.endsWith(encodeURIComponent(file)) || s.endsWith(file))!
      } else {
        const block = sources.split('\n\n').find((s) => s.includes(`name: ${file}\n`))!
        midi = key(/title: Freesound - (.*?)\.wav/.exec(block)![1]!)
        dynamic = 'mf'
        url = /page: (.*)/.exec(block)![1]!
      }
      const x = readAudio(join(source, file))
      biquad(x, 'highpass', 45, Math.SQRT1_2, SR)
      biquad(x, 'highpass', 45, Math.SQRT1_2, SR)
      const trimmed = x.slice(onset(x))
      const name = file.replace(/\.(wav|mp3)$/, '.wav')
      writeWav(join(target, name), trimmed)
      entries.push({ midi, dynamic, file: name, source: url })
    }
    entries.sort((a, b) => a.midi - b.midi || VELOCITY[a.dynamic] - VELOCITY[b.dynamic])
    writeFileSync(join(target, 'index.json'), JSON.stringify(entries, null, 2) + '\n')
    console.log(instrument, entries.length, 'notes', entries.map((n) => n.midi).join(','))
  }
}

/**
 * The recording's top tube (E5) rings its minor-third hum, partial 1.24, louder than its octave,
 * so every melody above it sounded out of tune (music-classic-keys.md). As in the tube below:
 * the octave takes the level the third had, the third lies 14 dB under it and the other partials
 * below the octave 8 dB lower.
 */
export function correctTopTube(note: ClassicModel['notes'][number]): void {
  if (note.midi !== 76) return
  const near = (ratio: number, by: number) =>
    note.modes.find((m) => Math.abs(m.ratio - ratio) < by)!
  const [octave, third] = [near(2, 0.05), near(1.24, 0.03)]
  const peak = (m: { env: number[] }) => Math.max(...m.env)
  const add = (m: { env: number[] }, db: number) => (m.env = m.env.map((v) => v + db))
  add(octave, Math.max(0, peak(third) - peak(octave)))
  add(third, peak(octave) - 14 - peak(third))
  for (const m of note.modes) if (m !== third && m.ratio < 1.95) add(m, -8)
}

function fit(preset: string) {
  const organ = preset === 'organ'
  const instrument = organ ? 'tonewheel-organ' : 'tubular-bells'
  const option = (name: string) => {
    const at = process.argv.indexOf(`--${name}`)
    return at < 0 ? undefined : process.argv[at + 1]
  }
  const onlyMidi = option('midi')
  const onlyDynamic = option('dynamic')
  const gapHz = Number(option('gap') ?? 6)
  const maxModes = Number(option('modes') ?? 24)
  const output = join(import.meta.dirname, '../../models', `classic-${preset}.json`)
  const selected = corpusIndex(instrument).filter(
    (n) =>
      (!onlyMidi || n.midi === Number(onlyMidi)) && (!onlyDynamic || n.dynamic === onlyDynamic),
  )
  const notes = selected.map((note) => {
    const x = corpusAudio(instrument, note)
    const rmsLength = Math.min(x.length, SR / 2)
    const rms = Math.sqrt(x.subarray(0, rmsLength).reduce((s, v) => s + v * v, 0) / rmsLength)
    for (let i = 0; i < x.length; i++) x[i] = (x[i]! * 0.16) / rms
    const size = 1 << 17
    const db = longSpectrum(
      x,
      Math.round(0.03 * SR),
      Math.min(SR, x.length - Math.round(0.03 * SR)),
      size,
    )
    const binHz = SR / size
    const top = Math.max(...db)
    const candidates: { hz: number; db: number }[] = []
    for (let k = Math.ceil(65 / binHz); k < Math.min(db.length - 1, 16000 / binHz); k++) {
      if (db[k]! < top - 48 || db[k]! <= db[k - 1]! || db[k]! <= db[k + 1]!) continue
      const shift = (0.5 * (db[k - 1]! - db[k + 1]!)) / (db[k - 1]! - 2 * db[k]! + db[k + 1]!)
      candidates.push({ hz: (k + shift) * binHz, db: db[k]! })
    }
    const peaks: { hz: number; db: number }[] = []
    if (organ) {
      for (const k of [0.25, 0.5, ...Array.from({ length: 16 }, (_, i) => i + 1)]) {
        const nominal = mtof(note.midi) * k
        const p = candidates
          .filter((p) => Math.abs(p.hz - nominal) < Math.min(nominal * 0.02, 20))
          .sort((a, b) => b.db - a.db)[0]
        if (p) peaks.push(p)
      }
    } else {
      for (const p of candidates.sort((a, b) => b.db - a.db)) {
        if (peaks.every((q) => Math.abs(p.hz - q.hz) > gapHz)) peaks.push(p)
        if (peaks.length === maxModes) break
      }
    }
    peaks.sort((a, b) => a.hz - b.hz)
    const grid = organ ? [0, 5, 10, 20, 40, 70, 120, 200, 350, 550] : GRID
    const modes = peaks.map((peak) => {
      const gap = Math.min(
        ...peaks.filter((p) => p !== peak).map((p) => Math.abs(p.hz - peak.hz)),
        150,
      )
      const spacing = organ ? Math.min(mtof(note.midi), 150) : Math.max(8, gap)
      const z = demodulate(x, peak.hz, spacing, SR)
      const env = sampleGrid(amplitudeDb(z, 0, SR), grid, 1000 / spacing)
      if (!organ) {
        // Continue the last measured decay; never mistake the file boundary for damping.
        const last = Math.min(
          grid.length - 1,
          grid.findIndex((t) => t >= ((0.85 * x.length) / SR) * 1000) - 1,
        )
        if (last >= 2) {
          const slope = Math.min(
            -0.001,
            (env[last]! - env[last - 2]!) / (grid[last]! - grid[last - 2]!),
          )
          for (let j = last + 1; j < grid.length; j++)
            env[j] = env[last]! + slope * (grid[j]! - grid[last]!)
        }
      }
      return {
        ratio: round(
          organ ? Math.round((4 * peak.hz) / mtof(note.midi)) / 4 : peak.hz / mtof(note.midi),
          6,
        ),
        env: Array.from(env, (v) => Math.max(-110, Math.round(v * 2) / 2)),
      }
    })
    console.log(preset, note.midi, note.dynamic, modes.length, 'modes')
    const fitted = { midi: note.midi, velocity: VELOCITY[note.dynamic], modes }
    if (!organ) correctTopTube(fitted)
    return fitted
  })
  if (onlyMidi || onlyDynamic) {
    const previous = JSON.parse(readFileSync(output, 'utf8')) as { notes: typeof notes }
    notes.push(
      ...previous.notes.filter(
        (n) => !notes.some((p) => p.midi === n.midi && p.velocity === n.velocity),
      ),
    )
    notes.sort((a, b) => a.midi - b.midi || a.velocity - b.velocity)
  }
  const model = {
    version: 1,
    grid: organ ? [0, 5, 10, 20, 40, 70, 120, 200, 350, 550] : GRID,
    notes,
  }
  const text = JSON.stringify(model) + '\n'
  writeFileSync(join(FREE, instrument, 'classic-modes.json'), text)
  if (Buffer.byteLength(text) > 50000) throw new Error(`${preset} exceeds 50 KB`)
  writeFileSync(output, text)
  console.log(output, Buffer.byteLength(text), 'bytes')
}

/** Score the earlier voice with today's metric, so before/after use identical floors. */
async function before(preset: 'organ' | 'bell') {
  const root = join(SAMPLES, 'prev-synth/packages/music-core')
  const core = await import(join(root, 'src/index.ts'))
  const synth = await import(join(root, 'src/synth/instruments.ts'))
  const prng = await import(join(root, 'src/synth/prng.ts'))
  const instrument = preset === 'organ' ? 'tonewheel-organ' : 'tubular-bells'
  const rows = corpusIndex(instrument).map((note) => {
    const ref = corpusAudio(instrument, note)
    const hold = Math.max(0.1, soundingSeconds(ref) - 0.1)
    const audio = synth.renderVoice(
      preset,
      core.defaultParams(preset),
      [note.midi],
      hold,
      VELOCITY[note.dynamic],
      SR,
      prng.mulberry32(1),
    )
    return { midi: note.midi, dynamic: note.dynamic, ...distance(audio, ref) }
  })
  const mean = (k: 'envelope' | 'mfcc') => rows.reduce((sum, row) => sum + row[k], 0) / rows.length
  const summary = { envelope: mean('envelope'), mfcc: mean('mfcc') }
  mkdirSync(SCORES, { recursive: true })
  appendFileSync(
    join(SCORES, `${preset}--${instrument}.json`),
    JSON.stringify({ label: 'before', params: {}, seconds: 3, summary, rows }) + '\n',
  )
  console.log(preset, 'before (current metric)', summary)
}

/** Keep the closer fit for each note, using the runtime and the same score metric. */
function selectBell(first: string, second: string) {
  loadDataFromDisk()
  const bytes = [readFileSync(first), readFileSync(second)]
  const models = bytes.map((data) => JSON.parse(data.toString()) as ClassicModel)
  const notes: ClassicModel['notes'] = []
  const counts = [0, 0]
  const p = defaultParams('bell')
  for (const note of corpusIndex('tubular-bells')) {
    const reference = corpusAudio('tubular-bells', note)
    const hold = Math.max(0.1, soundingSeconds(reference) - 0.1)
    const scores = bytes.map((data) => {
      registerData('classic-bell.json', data)
      const audio = renderVoice(
        'bell',
        p,
        [note.midi],
        hold,
        VELOCITY[note.dynamic],
        SR,
        mulberry32(1),
      )
      return distance(audio, reference)
    })
    const winner = scores[1]!.envelope < scores[0]!.envelope ? 1 : 0
    counts[winner] = counts[winner]! + 1
    notes.push(
      models[winner]!.notes.find(
        (n) => n.midi === note.midi && n.velocity === VELOCITY[note.dynamic],
      )!,
    )
    console.log(
      note.midi,
      note.dynamic,
      scores.map((s) => round(s.envelope)),
      'fit',
      winner + 1,
    )
  }
  const model: ClassicModel = { ...models[0]!, notes }
  const text = JSON.stringify(model) + '\n'
  if (Buffer.byteLength(text) > 50000) throw new Error('bell exceeds 50 KB')
  writeFileSync(join(import.meta.dirname, '../../models/classic-bell.json'), text)
  console.log('Selected note fits:', counts, Buffer.byteLength(text), 'bytes')
}

if (import.meta.main) {
  const [command, preset] = process.argv.slice(2)
  const known = preset === 'bell' || preset === 'organ'
  if (command === 'corpus') corpus()
  else if (command === 'select' && preset === 'bell' && process.argv[4] && process.argv[5])
    selectBell(process.argv[4], process.argv[5])
  else if (command === 'fit' && known) fit(preset)
  else if (command === 'before' && known) await before(preset)
  else throw new Error('usage: classic-keys.ts corpus | fit|before bell|organ')
}
