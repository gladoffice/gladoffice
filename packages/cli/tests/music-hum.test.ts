// SPDX-License-Identifier: Apache-2.0
// Hum to score from the command line (docs/spec/music/hum.md, Agent and command line).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { writeWav } from '@gladoffice/audio-core'
import { parseMusicFile } from '@gladoffice/music-core'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

const RATE = 22_050
/** A sung line in stereo at 120 BPM, one quarter per pitch from 0 s, a breath between. */
function sungWav(pitches: number[]): Uint8Array {
  const quarter = 0.5
  const left = new Float32Array(Math.round((pitches.length * quarter + 0.5) * RATE))
  pitches.forEach((midi, n) => {
    const f = 440 * 2 ** ((midi - 69) / 12)
    const from = Math.round(n * quarter * RATE)
    const length = Math.round((quarter - 0.06) * RATE)
    for (let i = 0; i < length; i++) {
      const env = Math.min(1, i / 400, (length - i) / 400)
      const t = i / RATE
      left[from + i] =
        0.3 * env * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t))
    }
  })
  return writeWav([left, left.slice()], RATE)
}

it('music run transcribes an audio file', async () => {
  const dir = tempDir()
  const create = await cli(
    [
      'music',
      'create',
      '--out',
      'song.gladmusic',
      '--key',
      'C major',
      '--bpm',
      '120',
      '--meter',
      '4/4',
    ],
    dir,
  )
  expect(create.code, create.stdout).toBe(0)
  const path = join(dir, 'song.gladmusic')
  writeFileSync(join(dir, 'hum.wav'), sungWav([67, 69, 71, 72, 74, 72, 71, 69]))
  const op = { op: 'transcribeAudio', file: 'hum.wav', section: 'a', bar: 1, track: 'melody' }
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ ...op, bpm: 120, downbeat: 0 }]))
  const applied = await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)
  expect(applied.code, applied.stdout).toBe(0)
  const doc = parseMusicFile(readFileSync(path))
  const bars = doc.sections[0]!.bars.slice(0, 2).map((bar) => bar.notes.melody!.map((e) => e.pitch))
  expect(bars).toEqual([
    [67, 69, 71, 72],
    [74, 72, 71, 69],
  ])

  // not alone, or a file with no melody in it: refused, nothing written
  const before = readFileSync(path)
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([op, { op: 'setMeta', title: 'x' }]))
  const mixed = await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)
  expect(mixed.code).not.toBe(0)
  expect(mixed.stdout).toMatch(/alone/)
  writeFileSync(join(dir, 'quiet.wav'), writeWav([new Float32Array(RATE)], RATE))
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ ...op, file: 'quiet.wav' }]))
  const quiet = await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)
  expect(quiet.code).not.toBe(0)
  expect(quiet.stdout).toMatch(/No melody was heard/)
  expect(readFileSync(path)).toEqual(before)
})
