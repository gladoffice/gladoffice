// SPDX-License-Identifier: Apache-2.0
// The reference recording from the command line (docs/spec/music/reference.md).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { readWav, writeWav } from '@gladoffice/audio-core'
import { parseMusicFile } from '@gladoffice/music-core'
import { sha256Hex } from '@gladoffice/platform/sha256'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const RATE = 44_100

async function song(dir: string, ops: object[] = []): Promise<string> {
  const create = await cli(['music', 'create', '--out', 'song.gladmusic', '--bpm', '120'], dir)
  expect(create.code, create.stdout).toBe(0)
  const path = join(dir, 'song.gladmusic')
  if (ops.length) {
    writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
    const applied = await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)
    expect(applied.code, applied.stdout).toBe(0)
  }
  return path
}

/** one second of silence, then a steady 0.5 to the end */
function stepWav(seconds: number): Uint8Array {
  const samples = new Float32Array(seconds * RATE)
  samples.fill(0.5, RATE)
  return writeWav([samples], RATE)
}

it('music render aligns reference only to the score length', async () => {
  const dir = tempDir()
  const bytes = stepWav(3)
  writeFileSync(join(dir, 'take.wav'), bytes)
  const reference = { name: 'take.wav', hash: sha256Hex(bytes), size: bytes.length }
  const path = await song(dir, [{ op: 'setReference', ...reference, offsetMs: 1000 }])
  const score = await cli(['music', 'render', path, '--out', 'score.wav'], dir)
  expect(score.code, score.stdout).toBe(0)
  const alone = await cli(
    ['music', 'render', path, '--out', 'ref.wav', '--reference', 'take.wav', '--mix', 'reference'],
    dir,
  )
  expect(alone.code, alone.stdout).toBe(0)
  expect(alone.stdout).not.toContain('reference_mismatch')
  const scoreFrames = readWav(new Uint8Array(readFileSync(join(dir, 'score.wav')))).channels[0]!
  const [left, right] = readWav(new Uint8Array(readFileSync(join(dir, 'ref.wav')))).channels
  // as long as the score's export, the head before bar 1 trimmed, silence after the recording
  expect(left!.length).toBe(scoreFrames.length)
  expect(left![0]).toBeCloseTo(0.5, 3)
  expect(right![RATE]).toBeCloseTo(0.5, 3)
  expect(left![2 * RATE + 10]).toBe(0)

  // a negative offset: silence before the recording starts
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'setReference', offsetMs: -500 }]))
  expect((await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)).code).toBe(0)
  await cli(
    [
      'music',
      'render',
      path,
      '--out',
      'pad.wav',
      '--reference',
      'take.wav',
      '--mix',
      'reference',
      '--force',
    ],
    dir,
  )
  const padded = readWav(new Uint8Array(readFileSync(join(dir, 'pad.wav')))).channels[0]!
  expect(padded[Math.round(1.4 * RATE)]).toBe(0)
  expect(padded[Math.round(1.6 * RATE)]).toBeCloseTo(0.5, 3)
})

it('music render mixes a reference', async () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'take.wav'), stepWav(2))
  // a song described with another recording: rendered anyway, with a warning
  const path = await song(dir, [
    { op: 'setReference', name: 'other.wav', hash: 'c'.repeat(64), size: 1, volume: 0.5 },
  ])
  const both = await cli(
    ['music', 'render', path, '--out', 'both.wav', '--reference', 'take.wav'],
    dir,
  )
  expect(both.code, both.stdout).toBe(0)
  expect(both.stdout).toContain('reference_mismatch')
  await cli(['music', 'render', path, '--out', 'score.wav'], dir)
  const mixed = readWav(new Uint8Array(readFileSync(join(dir, 'both.wav')))).channels[0]!
  const plain = readWav(new Uint8Array(readFileSync(join(dir, 'score.wav')))).channels[0]!
  const at = Math.round(1.5 * RATE)
  expect(mixed[at]! - plain[at]!).toBeCloseTo(0.25, 2)

  const bad = await cli(['music', 'render', path, '--out', 'x.wav', '--mix', 'reference'], dir)
  expect(bad.code).not.toBe(0)
  expect(bad.stdout).toMatch(/needs --reference/)
})

it('music detectTempo writes the tempo', async () => {
  const dir = tempDir()
  const path = await song(dir)
  // eight sung quarters at 90 BPM
  const quarter = 60 / 90
  const samples = new Float32Array(Math.round(8.5 * quarter * RATE))
  ;[60, 62, 64, 65, 67, 65, 64, 62].forEach((midi, n) => {
    const f = 440 * 2 ** ((midi - 69) / 12)
    const from = Math.round(n * quarter * RATE)
    for (let i = 0; i < Math.round((quarter - 0.08) * RATE); i++)
      samples[from + i] = 0.3 * Math.sin((2 * Math.PI * f * i) / RATE)
  })
  writeFileSync(join(dir, 'take.wav'), writeWav([samples], RATE))
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'detectTempo', file: 'take.wav' }]))
  const applied = await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)
  expect(applied.code, applied.stdout).toBe(0)
  expect(parseMusicFile(readFileSync(path)).global.bpm).toBe(90)

  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'detectTempo' }]))
  const bare = await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)
  expect(bare.code).not.toBe(0)
  expect(bare.stdout).toMatch(/needs file/)
})
