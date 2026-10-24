// SPDX-License-Identifier: Apache-2.0
/**
 * Additional piano auditions, after scripts/realism-demos.ts: a chromatic run, a chord,
 * a phrase held as with the pedal, and velocity steps. Real chords/phrases sum individual
 * Iowa notes; this is a comparison of note synthesis, not a recorded ensemble performance.
 * bun tools/analyze/spectral-demos.ts <demo-dir> <previous music-core> [uncompressed candidate.bin]
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SPECTRAL } from '../../src/synth/instruments/spectral'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { mtof, type Voice } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { decodeModel } from '../../src/synth/spectral/format'
import { renderSpectral } from '../../src/synth/spectral/voice'
import { SR, VELOCITY, corpusIndex, soundingSeconds, writeWav } from './audio'
import { spectralAudio } from './spectral-audio'

const [out, previous, candidate] = process.argv.slice(2)
if (!out || !previous)
  throw new Error('usage: spectral-demos.ts <demo-dir> <starting core> <previous core>')
type Render = (midi: number, velocity: number, hold: number) => Float64Array
const renderer =
  (voice: Voice): Render =>
  (midi, velocity, hold) => {
    const p = Object.fromEntries(
      Object.entries(voice.params).map(([key, spec]) => [key, spec.default]),
    )
    return voice
      .render({
        f: mtof(midi),
        midi,
        vel: velocity,
        hold,
        p,
        sr: SR,
        n: Math.ceil(voice.seconds(p, hold) * SR),
        rng: mulberry32(1),
      })
      .map((value) => value * velocity)
  }
loadDataFromDisk()
const renderers: Record<string, Render> = { ours: renderer(SPECTRAL.piano) }
const initial = await import(join(previous, 'src/synth/instruments/spectral.ts'))
const initialData = await import(join(previous, 'src/synth/data-disk.ts'))
initialData.loadDataFromDisk()
renderers.previous = renderer(initial.SPECTRAL.piano)
if (candidate) {
  const model = decodeModel(readFileSync(candidate))
  renderers.candidate = renderer({
    ...SPECTRAL.piano,
    render: (input) => renderSpectral(model, input, 89),
  })
}
const corpus = corpusIndex('piano-full')
renderers.real = (midi, velocity, hold) => {
  const dynamic = velocity < 0.45 ? 'pp' : velocity < 0.8 ? 'mf' : 'ff'
  const note = corpus.find((note) => note.midi === midi && note.dynamic === dynamic)
  if (!note) throw new Error(`no Iowa ${dynamic} MIDI ${midi}`)
  const audio = spectralAudio('piano-full', note)
  const end = Math.min(audio.length, Math.round((hold + (midi >= 89 ? 4 : 0.15)) * SR))
  return audio
    .slice(0, end)
    .map((value, sample) => value * Math.min(1, (end - sample) / (0.03 * SR)))
}
const rms = (audio: Float64Array) =>
  Math.sqrt(audio.reduce((sum, value) => sum + value * value, 0) / audio.length) || 1
const write = (name: string, audio: Float64Array, targetRms: number) => {
  const wav = join(out, 'keys', `piano-${name}.wav`)
  const mp3 = wav.replace(/\.wav$/, '.mp3')
  const gain = targetRms / rms(audio)
  writeWav(
    wav,
    audio.map((value) => value * gain),
    16,
  )
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    wav,
    '-codec:a',
    'libmp3lame',
    '-b:a',
    '192k',
    mp3,
  ])
  return `keys/piano-${name}.mp3`
}
interface Event {
  midi: number
  at: number
  hold: number
  velocity: number
}
const mix = (render: Render, events: Event[]) => {
  const parts = events.map((event) => {
    const audio = render(event.midi, event.velocity, event.hold)
    const gain = 0.1 / rms(audio.subarray(0, Math.min(SR, audio.length)))
    return { at: Math.round(event.at * SR), audio, gain }
  })
  const audio = new Float64Array(
    Math.ceil(Math.max(...events.map((event) => event.at + event.hold + 4)) * SR),
  )
  for (const part of parts)
    for (let i = 0; i < Math.min(part.audio.length, audio.length - part.at); i++)
      audio[part.at + i] = audio[part.at + i]! + part.gain * part.audio[i]!
  return audio
}
const passages: Record<string, Event[]> = {
  chromatic: Array.from({ length: 25 }, (_, i) => ({
    midi: 48 + i,
    at: 0.28 * i,
    hold: 0.24,
    velocity: 0.6,
  })),
  chord: [48, 55, 60, 64, 67].map((midi) => ({ midi, at: 0, hold: 6, velocity: 0.6 })),
  pedal: [36, 43, 48, 52, 55, 60, 64, 67].map((midi, i) => ({
    midi,
    at: 0.4 * i,
    hold: 8 - 0.4 * i,
    velocity: 0.6,
  })),
  decay: [36, 60, 84, 96].map((midi, i) => ({ midi, at: 10.5 * i, hold: 10, velocity: 0.6 })),
}
const file = join(out, 'keys/piano.json')
const record = JSON.parse(readFileSync(file, 'utf8'))
/** Match RMS within a passage, reserving headroom for the sharpest hammer transient. */
const writeGroup = (prefix: string, clips: Record<string, Float64Array>) => {
  const crest = Math.max(
    ...Object.values(clips).map(
      (audio) => audio.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0) / rms(audio),
    ),
  )
  const target = Math.min(0.08, 0.9 / crest)
  return Object.fromEntries(
    Object.entries(clips).map(([version, audio]) => [
      prefix + version,
      write(prefix + version, audio, target),
    ]),
  )
}
// Refresh the original four-note comparison too, so later engine refinements cannot
// leave an older "ours" clip beside the new passages.
const intro: { midi: number; dynamic: 'pp' | 'mf' | 'ff'; audio: Float64Array; hold: number }[] =
  record.notes.map((note: { midi: number; dynamic: 'pp' | 'mf' | 'ff' }) => {
    const source = corpusIndex('piano').find(
      (n) => n.midi === note.midi && n.dynamic === note.dynamic,
    )!
    const audio = spectralAudio('piano', source)
    return { ...note, audio, hold: Math.min(2.4, Math.max(0.1, soundingSeconds(audio) - 0.1)) }
  })
const introClips: Record<string, Float64Array> = {}
for (const [version, render] of Object.entries(renderers)) {
  const sequence = new Float64Array(Math.round(2.8 * SR) * intro.length)
  intro.forEach((note: (typeof intro)[number], index: number) => {
    const audio =
      version === 'real' ? note.audio : render(note.midi, VELOCITY[note.dynamic], note.hold)
    const n = Math.min(audio.length, Math.round(2.5 * SR))
    const gain = 0.1 / rms(audio.subarray(0, Math.min(n, SR)))
    for (let i = 0; i < n; i++)
      sequence[Math.round(index * 2.8 * SR) + i] =
        audio[i]! * gain * Math.min(1, (n - i) / (0.03 * SR))
  })
  introClips[version] = sequence
}
Object.assign(record.files, writeGroup('', introClips))
let beatAt = 0
passages.melody = [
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
].map(([step, beats]) => {
  const event = {
    midi: intro[1]!.midi + step!,
    at: beatAt,
    hold: beats! * 0.42 * 0.95,
    velocity: 0.6,
  }
  beatAt += beats! * 0.42
  return event
})
passages.release = [60, 84, 96].map((midi, i) => ({ midi, at: 2 * i, hold: 0.15, velocity: 0.6 }))
for (const [name, events] of Object.entries(passages)) {
  const clips = Object.fromEntries(
    Object.entries(renderers).map(([version, render]) => [version, mix(render, events)]),
  )
  Object.assign(record.files, writeGroup(`${name}-`, clips))
}
const velocities = [0.3, 0.45, 0.6, 0.8, 1]
const velocityClips = Object.fromEntries(
  Object.entries(renderers)
    .filter(([version]) => version !== 'real')
    .map(([version, render]) => [
      version,
      mix(
        render,
        velocities.map((velocity, i) => ({ midi: 60, at: 1.6 * i, hold: 1.3, velocity })),
      ),
    ]),
)
Object.assign(record.files, writeGroup('velocities-', velocityClips))
record.files.phrase = record.files['melody-ours']
record.files['phrase-previous'] = record.files['melody-previous']
record.passages = {
  source:
    'Real chords and phrases are superpositions of individual Iowa recordings, normalised per note.',
  chromatic: 'MIDI 48–72, mf, every key',
  chord: 'C major, mf, 6 seconds',
  pedal: 'C major arpeggio with overlapping held notes, mf, 8 seconds',
  decay: 'MIDI 36/60/84/96, mf, 10 seconds each',
  release: 'MIDI 60/84/96, 150 ms hold; damper stop and damperless treble',
  velocities: 'MIDI 60, velocities 0.3 / 0.45 / 0.6 / 0.8 / 1; equal RMS to isolate timbre',
  previous:
    'The spectral piano at the start of this task; the requested prev-synth snapshot has no piano preset.',
  candidate: candidate
    ? 'Uncompressed 260-note model, 128691 bytes; audition only, outside the shipped data budget.'
    : null,
}
writeFileSync(file, JSON.stringify(record, null, 1) + '\n')
const versions = ['real', 'ours', 'previous', ...(candidate ? ['candidate'] : [])]
const labels: Record<string, string> = {
  real: 'Iowa reference',
  ours: 'New synth · 50,865 B',
  previous: 'Starting synth',
  candidate: 'Dense candidate · 128,691 B',
}
const rows = [
  ['', 'Four notes'],
  ['chromatic-', 'Chromatic MIDI 48–72'],
  ['chord-', 'Six-second chord'],
  ['pedal-', 'Overlapping held phrase'],
  ['decay-', 'Ten-second decays'],
  ['release-', 'Key release'],
  ['velocities-', 'Velocity 0.3 / 0.45 / 0.6 / 0.8 / 1'],
]
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>GladOffice · Steinway piano comparison</title>
<style>html{color-scheme:light dark;font:16px system-ui}body{margin:2rem;max-width:100rem}table{border-collapse:collapse}th,td{padding:.7rem;border-bottom:1px solid;vertical-align:top;text-align:left}audio{width:16rem}p{max-width:75ch;line-height:1.5}</style>
<h1>Steinway Model B: recordings and synthesis</h1><p>All versions use the same notes and matched RMS loudness. The dense candidate is audition material outside the shipped 50 KB budget. Chords and phrases in the reference column sum individual Iowa notes; they are not recorded performances. The held phrase has overlapping keys, without sympathetic pedal coupling.</p>
<table><thead><tr><th>Passage</th>${versions.map((v) => `<th>${labels[v]}</th>`).join('')}</tr></thead><tbody>${rows
  .map(
    ([prefix, title]) =>
      `<tr><th>${title}</th>${versions
        .map((v) => {
          const file = record.files[prefix + v]
          return `<td>${file ? `<audio controls preload="none" src="${file}"></audio>` : 'No recording at intermediate velocities'}</td>`
        })
        .join('')}</tr>`,
  )
  .join('')}</tbody></table>
<p>Reference: <a href="https://theremin.music.uiowa.edu/MISpiano.html">University of Iowa MIS, Steinway Model B, Evan Mazunik (2001)</a>. Licence: “may be downloaded and used for any projects, without restrictions.” No recorded audio ships in the synthesizer.</p><p><a href="keys/piano.json">Scores and clip metadata</a></p><script>document.addEventListener('play', e => {for(const a of document.querySelectorAll('audio'))if(a!==e.target)a.pause()},true)</script></html>`
writeFileSync(join(out, 'piano-comparison.html'), html)
console.log(`wrote ${Object.keys(record.files).length} piano comparison files`)
