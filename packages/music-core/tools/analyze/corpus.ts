// SPDX-License-Identifier: Apache-2.0
/**
 * Adds single-note recordings to the reference corpus (tools/analyze/audio.ts): each file
 * is decoded to mono 44.1 kHz, cut from 5 ms before its onset to 0.3 s after it stops
 * sounding (at most `--max` seconds) and written as `<dynamic>-<midi>.wav`. The pitch and
 * dynamic come from the file name, as the University of Iowa names them
 * (`Piano.ff.Bb0.aiff`, `Flute.vib.ff.C5.stereo.aif`).
 *
 *   bun tools/analyze/corpus.ts <instrument> [--max 8] <file …>
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { CORPUS, onset, readAudio, writeWav, type CorpusNote, type Dynamic } from './audio'
import { soundingSeconds } from './score'

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** The dynamic and MIDI pitch in an Iowa-style file name, or null. */
export function parseName(name: string): { dynamic: Dynamic; midi: number } | null {
  const parts = basename(name).split('.')
  const dynamic = parts.find((p) => p === 'pp' || p === 'mf' || p === 'ff') as Dynamic | undefined
  const pitch = parts
    .map((p) => /^([A-G])(b|#)?(-?\d)$/.exec(p))
    .find((m): m is RegExpExecArray => m !== null)
  if (!dynamic || !pitch) return null
  const shift = pitch[2] === 'b' ? -1 : pitch[2] === '#' ? 1 : 0
  return { dynamic, midi: 12 * (Number(pitch[3]) + 1) + STEPS[pitch[1]!]! + shift }
}

function main(argv: string[]) {
  const [instrument, ...rest] = argv
  if (!instrument) throw new Error('usage: corpus.ts <instrument> [--max 8] <file …>')
  const maxAt = rest.indexOf('--max')
  const max = maxAt < 0 ? 8 : Number(rest.splice(maxAt, 2)[1])
  const dir = join(CORPUS, instrument)
  mkdirSync(dir, { recursive: true })
  const notes: CorpusNote[] = []
  for (const path of rest) {
    const id = parseName(path)
    if (!id) {
      console.warn(`skipped (no dynamic or pitch in the name): ${path}`)
      continue
    }
    const x = readAudio(path)
    const start = onset(x)
    const note = x.subarray(start)
    const end = Math.min(
      note.length,
      Math.round((soundingSeconds(note) + 0.3) * 44_100),
      max * 44_100,
    )
    const file = `${id.dynamic}-${id.midi}.wav`
    writeWav(join(dir, file), note.subarray(0, end))
    notes.push({ ...id, file, source: basename(path) })
  }
  notes.sort((a, b) => a.midi - b.midi || a.dynamic.localeCompare(b.dynamic))
  writeFileSync(join(dir, 'index.json'), JSON.stringify(notes, null, 1) + '\n')
  console.log(`${instrument}: ${notes.length} notes in ${dir}`)
}

if (process.argv[1]?.endsWith('corpus.ts')) main(process.argv.slice(2))
