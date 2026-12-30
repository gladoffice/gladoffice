// SPDX-License-Identifier: Apache-2.0
// Hum to score from the command line (docs/spec/music/hum.md, Agent and command line).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { readWav, writeWav } from '@gladoffice/audio-core'
import { encodeFlacFile } from '@gladoffice/audio-core/flac'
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
  // one op sent, one op applied
  expect(applied.json().detail.batch).toMatchObject({ total: 1, applied: 1 })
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
  // two ops sent alone: the first is named, as the editor's agent names it (music/hum.md)
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([op, { op: 'importScore', file: 'x.mid' }]))
  const both = await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)
  expect(both.code).not.toBe(0)
  expect(both.json().detail.failures[0]).toMatchObject({ op: 'transcribeAudio', index: 0 })
  writeFileSync(join(dir, 'quiet.wav'), writeWav([new Float32Array(RATE)], RATE))
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ ...op, file: 'quiet.wav' }]))
  const quiet = await cli(['music', 'apply', path, '--ops', 'ops.json', '--force'], dir)
  expect(quiet.code).not.toBe(0)
  expect(quiet.stdout).toMatch(/No melody was heard/)
  expect(readFileSync(path)).toEqual(before)
})

it('transcribeAudio checks the destination and the size before it hears anything', async () => {
  const dir = tempDir()
  const create = await cli(['music', 'create', '--out', 'song.gladmusic', '--bpm', '120'], dir)
  expect(create.code, create.stdout).toBe(0)
  const path = join(dir, 'song.gladmusic')
  const before = readFileSync(path)
  const send = async (op: Record<string, unknown>, mode: string[] = []) => {
    writeFileSync(
      join(dir, 'ops.json'),
      JSON.stringify([{ op: 'transcribeAudio', section: 'a', bar: 1, ...op }]),
    )
    return cli(['music', 'apply', path, '--ops', 'ops.json', '--force', ...mode], dir)
  }
  writeFileSync(join(dir, 'hum.wav'), sungWav([67, 69, 71, 72]))
  // a mistyped section or track is said as such, in every mode, and nothing is written
  const section = await send({ file: 'hum.wav', section: 'missing' }, ['--mode', 'best-effort'])
  const message = (r: { json(): { message?: string } }) => r.json().message
  expect(message(section)).toMatch(/no section "missing"/)
  const track = await send({ file: 'hum.wav', track: 'nope' }, ['--mode', 'best-effort'])
  expect(message(track)).toMatch(/"nope" is not a notes track/)
  // too large to read, too long to hear
  const big = new Uint8Array(16 * 2 ** 20 + 1)
  big.set(writeWav([new Float32Array(8)], 8000))
  writeFileSync(join(dir, 'big.wav'), big)
  expect(message(await send({ file: 'big.wav' }))).toMatch(/larger than 16 MiB/)
  writeFileSync(join(dir, 'long.wav'), writeWav([new Float32Array(181 * 4000)], 4000))
  expect(message(await send({ file: 'long.wav' }))).toMatch(/longer than 3 minutes/)
  // silence compresses: a small FLAC of a long stretch is refused while it decodes
  const silence = encodeFlacFile([new Float32Array(200 * 8000)], 8000, 16)
  expect(silence.length).toBeLessThan(2 ** 20)
  writeFileSync(join(dir, 'silence.flac'), silence)
  expect(message(await send({ file: 'silence.flac' }))).toMatch(/longer than 180 s/)
  // WAV and FLAC only, by the contents, not the name: compressed audio (silence in it would
  // decode to far more than its size) is refused before anything decodes it
  const mp3 = new Uint8Array(1024)
  mp3.set([0x49, 0x44, 0x33, 4])
  for (const name of ['take.wav', 'take.mp3']) {
    writeFileSync(join(dir, name), mp3)
    expect(message(await send({ file: name }))).toMatch(/not a WAV or FLAC file/)
  }
  // a missing file is refused as the caller's op
  const missing = (await send({ file: 'missing.wav' })).json()
  expect(missing.detail.failures[0]).toMatchObject({ op: 'transcribeAudio', index: 0 })
  expect(readFileSync(path)).toEqual(before)

  // a FLAC from a live encoder (no length in its STREAMINFO) is heard too
  const left = readWav(sungWav([67, 69, 71, 72])).channels[0]!
  const flac = encodeFlacFile([left], RATE, 16)
  flac[21] = flac[21]! & 0xf0
  flac.fill(0, 22, 26)
  writeFileSync(join(dir, 'hum.flac'), flac)
  const heard = await send({ file: 'hum.flac', track: 'melody', bpm: 120, downbeat: 0 })
  expect(heard.code, heard.stdout).toBe(0)
  const doc = parseMusicFile(readFileSync(path))
  expect(doc.sections[0]!.bars[0]!.notes.melody!.map((e) => e.pitch)).toEqual([67, 69, 71, 72])
})

it('transcribeAudio refusals keep the op and their codes, and one op is one record', async () => {
  const dir = tempDir()
  const create = await cli(['music', 'create', '--out', 'song.gladmusic', '--bpm', '120'], dir)
  expect(create.code, create.stdout).toBe(0)
  const path = join(dir, 'song.gladmusic')
  const bars = parseMusicFile(readFileSync(path)).sections[0]!.bars.length
  const send = async (op: Record<string, unknown>, runEnv: NodeJS.ProcessEnv = env) => {
    writeFileSync(
      join(dir, 'ops.json'),
      JSON.stringify([{ op: 'transcribeAudio', section: 'a', bar: 1, track: 'melody', ...op }]),
    )
    return run(['music', 'apply', path, '--ops', 'ops.json', '--force', '--json'], {
      cwd: dir,
      env: runEnv,
    })
  }
  const before = readFileSync(path)
  // a short FLAC of many channels at a high rate: refused by its samples, every channel counted
  const many = encodeFlacFile(
    Array.from({ length: 8 }, () => new Float32Array(12 * 192_000)),
    192_000,
    16,
  )
  expect(many.length).toBeLessThan(16 * 2 ** 20)
  writeFileSync(join(dir, 'many.flac'), many)
  const manyRefusal = (await send({ file: 'many.flac' })).json()
  expect(manyRefusal.message).toMatch(/more than 17280000 samples/)
  expect(manyRefusal.detail.failures[0]).toMatchObject({ op: 'transcribeAudio', index: 0 })
  // audio the tracker cannot hear (a 40 Hz sample rate) is the op's refusal
  writeFileSync(join(dir, 'low.wav'), writeWav([new Float32Array(400).fill(0.2)], 40))
  const low = (await send({ file: 'low.wav' })).json()
  expect(low.detail.failures[0]).toMatchObject({ op: 'transcribeAudio', index: 0 })
  // outside the allowed roots: the op, with the file code and the roots to recover with
  const elsewhere = tempDir()
  writeFileSync(join(elsewhere, 'hum.wav'), sungWav([67, 69, 71, 72]))
  const outside = await send(
    { file: join(elsewhere, 'hum.wav') },
    { ...env, GLADOFFICE_ALLOWED_ROOTS: dir },
  )
  const refusal = outside.json()
  expect(refusal.code).toBe('outside_allowed_roots')
  expect(refusal.detail.failures[0]).toMatchObject({
    op: 'transcribeAudio',
    index: 0,
    code: 'outside_allowed_roots',
  })
  expect(refusal.detail.allowed_roots).toBeDefined()
  expect(readFileSync(path)).toEqual(before)

  // two bars at the last bar add one: still one op applied and one record
  writeFileSync(join(dir, 'hum.wav'), sungWav([67, 69, 71, 72, 74, 72, 71, 69]))
  const two = await send({ file: 'hum.wav', bar: bars, bpm: 120, downbeat: 0 })
  expect(two.code, two.stdout).toBe(0)
  expect(two.json().detail.batch).toMatchObject({ total: 1, applied: 1 })
  expect(two.json().detail.records).toHaveLength(1)
  expect(parseMusicFile(readFileSync(path)).sections[0]!.bars).toHaveLength(bars + 1)
})
