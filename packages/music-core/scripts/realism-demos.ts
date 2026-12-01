// SPDX-License-Identifier: Apache-2.0
/**
 * Listening material and scores for the realism work (docs/spec/music.md, Realism): per
 * instrument, in `<out>/<menu family>/`, `<preset>-real.mp3` (notes of the reference
 * recordings), `-ours.mp3` (our voice on the same notes and dynamics) and `-previous.mp3`
 * (the voice it replaces), each note at the same RMS, about 11 s; `-phrase.mp3` and
 * `-phrase-previous.mp3`, a short phrase; `<preset>.json` and `index.json` (all records)
 * with each instrument's family, author, reference and licence, and its before/after
 * scores over the whole corpus.
 *
 *   bun scripts/realism-demos.ts <config.json> <out-dir> [preset …]
 *   bun scripts/realism-demos.ts --index <out-dir>   (rebuild index.json only)
 *
 * The config lists `{ preset, instrument?, reference?, previous? }`: `instrument` names a
 * reference corpus (tools/analyze/audio.ts), `reference` its `{ source, licence, url }`,
 * and `previous` how to render the earlier voice: `{ "root": "<music-core directory of an
 * older checkout>", "preset": "…" }` or `{ "module": "<file>", "render": "<export>" }` for
 * a function `(f, hold, params, sr, n, vel, seed) => Float64Array` with a
 * `<export>Seconds(hold)`. Without a corpus, the notes span the preset's range.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  defaultParams,
  DRUM_PRESETS,
  PRESETS,
  presetAuthor,
  presetGroup,
  presetSource,
  type InstrumentPreset,
} from '../src'
import { mtof, type VoiceContext } from '../src/synth/instruments/voice'
import { renderVoice } from '../src/synth/voice-render'
import { voiceOf } from '../src/synth/instruments/index'
import { mulberry32 } from '../src/synth/prng'
import {
  SR,
  VELOCITY,
  corpusAudio,
  corpusIndex,
  writeWav,
  type CorpusNote,
  type Dynamic,
} from '../tools/analyze/audio'
import { soundingSeconds } from '../tools/analyze/audio'
import { distance, renderNote } from '../tools/analyze/score'

type Render = (midi: number, vel: number, hold: number, context?: VoiceContext) => Float64Array

interface Entry {
  /** the new voice */
  preset: string
  /** the reference corpus, if a free recording exists */
  instrument?: string
  /** where the reference comes from and under which licence */
  reference?: { source: string; licence: string; url: string }
  /** how to render the voice it replaces, if any */
  previous?:
    | { root: string; preset: string }
    | { module: string; render: string; params?: Record<string, number> }
}

async function previousRenderer(previous: NonNullable<Entry['previous']>): Promise<Render> {
  if ('root' in previous) {
    const core = await import(join(previous.root, 'src/index.ts'))
    const voices = await import(join(previous.root, 'src/synth/instruments.ts'))
    const prng = await import(join(previous.root, 'src/synth/prng.ts'))
    return (midi, vel, hold) =>
      voices.renderVoice(
        previous.preset,
        core.defaultParams(previous.preset),
        [midi],
        hold,
        vel,
        SR,
        prng.mulberry32(1),
      )
  }
  const module = await import(previous.module)
  const render = module[previous.render]
  const seconds = module[`${previous.render}Seconds`]
  return (midi, vel, hold) =>
    render(
      mtof(midi),
      hold,
      previous.params ?? {},
      SR,
      Math.ceil(seconds(hold, previous.params) * SR),
      vel,
      1,
    )
}

const rms = (x: Float64Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / (x.length || 1))

/** Notes one after another, each cut to `seconds` with a 30 ms fade, at the same RMS. */
function sequence(clips: Float64Array[], seconds = 2.5, gap = 0.3): Float64Array {
  const len = Math.round(seconds * SR)
  const step = len + Math.round(gap * SR)
  const out = new Float64Array(step * clips.length)
  clips.forEach((clip, c) => {
    const n = Math.min(len, clip.length)
    const g = 0.1 / (rms(clip.subarray(0, Math.min(n, SR))) || 1)
    const fade = Math.round(0.03 * SR)
    for (let i = 0; i < n; i++) out[c * step + i] = clip[i]! * g * Math.min(1, (n - i) / fade)
  })
  return out
}

/** A short phrase around `tonic`: a rising line, a turn, and a held last note. */
function phrase(render: Render, tonic: number, vel: number, legato = false): Float64Array {
  const beat = 0.42
  const notes: [number, number][] = [
    [0, 1],
    [4, 1],
    [7, 1],
    [12, 2],
    [11, 0.5],
    [9, 0.5],
    [7, 1],
    [5, 1],
    [4, 1],
    [2, 1],
    [0, 3],
  ]
  const parts: { at: number; x: Float64Array }[] = []
  let at = 0
  let previousMidi: number | undefined
  for (const [step, beats] of notes) {
    const midi = tonic + step
    parts.push({
      at,
      x: render(
        midi,
        vel,
        beats * beat * (legato ? 1 : 0.95),
        legato ? { previousMidi } : undefined,
      ),
    })
    previousMidi = midi
    at += Math.round(beats * beat * SR)
  }
  const out = new Float64Array(Math.max(...parts.map((p) => p.at + p.x.length)))
  for (const p of parts)
    for (let i = 0; i < p.x.length; i++) out[p.at + i] = out[p.at + i]! + p.x[i]!
  const g = 0.1 / (rms(out) || 1)
  return out.map((v) => v * g)
}

/** Up to four corpus notes: low, middle and high at mf (or the nearest dynamic), middle at ff. */
function pick(notes: CorpusNote[]): CorpusNote[] {
  const dynamics = ['mf', 'ff', 'pp'] as const
  const of = (d: string) => notes.filter((n) => n.dynamic === d)
  const main = dynamics.map(of).find((list) => list.length) ?? notes
  const at = (q: number) => main[Math.min(main.length - 1, Math.round(q * (main.length - 1)))]!
  const chosen = [at(0.1), at(0.5), at(0.9)]
  const loud = of('ff')
  if (loud.length && main !== loud) {
    const mid = at(0.5).midi
    chosen.push(loud.reduce((a, b) => (Math.abs(b.midi - mid) < Math.abs(a.midi - mid) ? b : a)))
  }
  return [...new Map(chosen.map((n) => [`${n.dynamic}-${n.midi}`, n])).values()]
}

/** The WAV as a 128 kbit/s MP3, without the WAV. */
function mp3(wav: string) {
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    wav,
    '-codec:a',
    'libmp3lame',
    '-b:a',
    '128k',
    wav.replace(/\.wav$/, '.mp3'),
  ])
  unlinkSync(wav)
}

function scoreAll(instrument: string, render: Render) {
  let envelope = 0
  let cepstral = 0
  const notes = corpusIndex(instrument)
  for (const note of notes) {
    const reference = corpusAudio(instrument, note)
    const hold = Math.max(0.1, soundingSeconds(reference) - 0.1)
    const d = distance(render(note.midi, VELOCITY[note.dynamic], hold), reference)
    envelope += d.envelope
    cepstral += d.mfcc
  }
  return { envelope: envelope / notes.length, mfcc: cepstral / notes.length, notes: notes.length }
}

/** Notes for a voice without a reference: low, middle and high of its range at mf, middle at ff. */
function rangeNotes(preset: string): CorpusNote[] {
  const [low, high] = PRESETS[preset as InstrumentPreset].range
  const drum = DRUM_PRESETS.includes(preset as InstrumentPreset)
  const at = (q: number) => (drum ? 60 : Math.round(low + q * (high - low)))
  const note = (midi: number, dynamic: Dynamic): CorpusNote => ({
    midi,
    dynamic,
    file: '',
    source: '',
  })
  return [note(at(0.15), 'mf'), note(at(0.5), 'mf'), note(at(0.85), 'mf'), note(at(0.5), 'ff')]
}

/** `index.json`: every `<family>/<preset>.json` record under `out`, by family and name. */
function writeIndex(out: string) {
  const records = readdirSync(out, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) =>
      readdirSync(join(out, d.name))
        .filter((f) => f.endsWith('.json'))
        .map((f) => JSON.parse(readFileSync(join(out, d.name, f), 'utf8'))),
    )
    .filter((r) => typeof r?.name === 'string' && typeof r?.family === 'string')
    .sort((a, b) => a.family.localeCompare(b.family) || a.name.localeCompare(b.name))
  writeFileSync(join(out, 'index.json'), JSON.stringify(records, null, 1) + '\n')
}

async function main(argv: string[]) {
  if (argv[0] === '--index' && argv[1]) return writeIndex(argv[1])
  const [config, out, ...only] = argv
  if (!config || !out) throw new Error('usage: realism-demos.ts <config.json> <out-dir> [preset …]')
  const entries: Entry[] = JSON.parse(readFileSync(config, 'utf8'))
  for (const entry of entries) {
    if (only.length && !only.includes(entry.preset)) continue
    const preset = entry.preset as InstrumentPreset
    const family = presetGroup(preset)
    mkdirSync(join(out, family), { recursive: true })
    const previous = entry.previous ? await previousRenderer(entry.previous) : null
    const ours: Render = (midi, vel, hold, context) =>
      context
        ? renderVoice(preset, defaultParams(preset), [midi], hold, vel, SR, mulberry32(1), context)
        : renderNote(entry.preset, midi, vel, hold)
    const corpus = entry.instrument
    const notes = corpus ? pick(corpusIndex(corpus)) : rangeNotes(entry.preset)
    const refs = corpus ? notes.map((n) => corpusAudio(corpus, n)) : null
    const holds = notes.map((_, i) =>
      refs ? Math.min(2.4, Math.max(0.1, soundingSeconds(refs[i]!) - 0.1)) : 1.6,
    )
    const file = (kind: string) => `${family}/${entry.preset}-${kind}.wav`
    const clips: Record<string, Float64Array[]> = {
      ours: notes.map((n, i) => ours(n.midi, VELOCITY[n.dynamic], holds[i]!)),
    }
    if (refs) clips.real = refs
    if (previous)
      clips.previous = notes.map((n, i) => previous(n.midi, VELOCITY[n.dynamic], holds[i]!))
    const files: Record<string, string> = {}
    const write = (kind: string, x: Float64Array) => {
      writeWav(join(out, file(kind)), x, 16)
      mp3(join(out, file(kind)))
      files[kind] = file(kind).replace(/\.wav$/, '.mp3')
    }
    for (const [kind, list] of Object.entries(clips)) write(kind, sequence(list))
    const tonic = notes[Math.min(1, notes.length - 1)]!.midi
    const legato = voiceOf(preset)?.legato === true
    write('phrase', phrase(ours, tonic, 0.6, legato))
    if (previous) write('phrase-previous', phrase(previous, tonic, 0.6, legato))
    const scores = corpus
      ? {
          before: previous ? scoreAll(corpus, previous) : null,
          after: scoreAll(corpus, ours),
        }
      : null
    const record = {
      name: entry.preset,
      family,
      author: presetAuthor(preset),
      source: presetSource(preset) ?? null,
      reference: entry.reference ?? null,
      notes: notes.map((n) => ({ midi: n.midi, dynamic: n.dynamic, recording: n.source || null })),
      files,
      scores,
    }
    // each entry has its own record file, so runs in parallel never lose each other's
    writeFileSync(join(out, family, `${entry.preset}.json`), JSON.stringify(record, null, 1) + '\n')
    writeIndex(out)
    const show = (d: { envelope: number; mfcc: number } | null | undefined) =>
      d ? `${d.envelope.toFixed(2)} dB / ${d.mfcc.toFixed(1)}` : '-'
    console.log(`${entry.preset}: before ${show(scores?.before)}, after ${show(scores?.after)}`)
  }
}

await main(process.argv.slice(2))
