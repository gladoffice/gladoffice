// SPDX-License-Identifier: Apache-2.0
/**
 * A demo per instrument family (docs/spec/music.md, Instrument families): every preset in
 * turn plays a major scale up and down and a short phrase (drums: two bars of a rhythm
 * over their strokes), written as <family>.gladmusic, .wav and, with ffmpeg, .mp3.
 * Run: bun scripts/instrument-demos.ts <out-dir> [family …]
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  defaultMaster,
  defaultMix,
  defaultParams,
  encodeWav,
  renderScore,
  serializeText,
  type Bar,
  type InstrumentPreset,
  type MusicDoc,
  type NoteEvent,
  type Track,
} from '../src'
import { FAMILIES } from '../src/synth/instruments/index'
import type { Voice } from '../src/synth/instruments/voice'
import { loadDataFromDisk } from '../src/synth/data-disk'

const MAJOR = [0, 2, 4, 5, 7, 9, 11, 12]
const note = (pitch: number | null, base: 2 | 4 | 8, vel = 0.9): NoteEvent => ({
  pitch,
  dur: { base },
  vel,
})

/** A C about a third of the way up the range, moved so its octave fits in the range. */
function tonic([low, high]: [number, number]): number {
  let t = Math.round((low + Math.max(0, (high - low - 12) / 3)) / 12) * 12
  if (t < low) t += 12
  if (t + 12 > high) t = Math.max(low, high - 12)
  return t
}

/** Four bars of 4/4: scale up, scale down, a phrase, its answer. */
function melody(voice: Voice): NoteEvent[][] {
  if (voice.drum) {
    const strokes = [60, 62, 64, 65, 67]
    const bar = (shift: number) =>
      Array.from({ length: 8 }, (_, i) =>
        note(strokes[(i + shift) % strokes.length]!, 8, i % 2 ? 0.6 : 1),
      )
    return [bar(0), bar(1), bar(2), bar(3)]
  }
  const t = tonic(voice.range)
  const d = (k: number) => t + MAJOR[k]!
  return [
    MAJOR.map((_, k) => note(d(k), 8)),
    [...MAJOR].reverse().map((_, k) => note(d(7 - k), 8)),
    [note(d(0), 4), note(d(2), 8), note(d(4), 8), note(d(7), 4), note(d(4), 4)],
    [note(d(5), 8), note(d(4), 8), note(d(2), 8), note(d(1), 8), note(d(0), 2)],
  ]
}

function familyDoc(family: string, voices: Record<string, Voice>): MusicDoc {
  const names = Object.keys(voices) as InstrumentPreset[]
  const tracks: Track[] = names.map((name) => ({
    id: name,
    name,
    kind: 'notes',
    instrument: { preset: name, params: defaultParams(name) },
    mix: defaultMix({ gainDb: -6, reverbSend: 0.25 }),
  }))
  const rest: Bar = { notes: {} }
  const bars: Bar[] = names.flatMap((name) => [
    ...melody(voices[name]!).map((notes) => ({ notes: { [name]: notes } })),
    structuredClone(rest),
  ])
  return {
    format: 'gladmusic',
    schema: 1,
    meta: { title: `Instrument demo: ${family}` },
    global: { bpm: 96, key: 'C major', timeSig: [4, 4] },
    seed: 1,
    sections: [{ id: 'demo', name: 'Demo', bars }],
    form: ['demo'],
    tracks,
    master: { ...defaultMaster(), driveDb: 0 },
  }
}

loadDataFromDisk()
const [out, ...only] = process.argv.slice(2)
if (!out) throw new Error('usage: bun scripts/instrument-demos.ts <out-dir> [family …]')
mkdirSync(out, { recursive: true })
for (const [family, voices] of Object.entries(FAMILIES)) {
  if (!Object.keys(voices).length || (only.length && !only.includes(family))) continue
  const doc = familyDoc(family, voices)
  const began = performance.now()
  const { left, right, sampleRate } = renderScore(doc)
  const ms = performance.now() - began
  const base = join(out, family)
  writeFileSync(`${base}.gladmusic`, serializeText(doc))
  writeFileSync(`${base}.wav`, encodeWav([left, right], sampleRate, 16))
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-i',
    `${base}.wav`,
    '-codec:a',
    'libmp3lame',
    '-b:a',
    '128k',
    `${base}.mp3`,
  ])
  const peak = Math.max(
    ...[left, right].map((x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)),
  )
  console.log(
    `${family}: ${(left.length / sampleRate).toFixed(1)} s in ${Math.round(ms)} ms, peak ${peak.toFixed(2)}`,
  )
}
