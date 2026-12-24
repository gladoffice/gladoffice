// SPDX-License-Identifier: Apache-2.0
// A video's speech as captions through design apply (docs/spec/stt.md, 5), the engine stubbed.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import { run, tempDir } from './helpers'

const engine = vi.hoisted(() => ({
  transcribe: vi.fn(async (request: { audio: Float32Array }) => ({
    language: 'en',
    duration: Math.round(request.audio.length / 16),
    segments: [
      {
        start: 3200,
        end: 4000,
        text: 'Hello there.',
        words: [
          { t0: 3200, t1: 3500, text: 'Hello', p: 0.9 },
          { t0: 3600, t1: 4000, text: 'there.', p: 0.9 },
        ],
      },
    ],
  })),
  availability: vi.fn(async () => ({ state: 'ready', bytes: 1 })),
}))
vi.mock('@gladoffice/stt/node', () => ({ nodeTranscriber: vi.fn(() => engine) }))

it('design apply transcribeCaptions replaces the captions with the video speech', async () => {
  const dir = tempDir()
  const file = join(dir, 'clip.glad')
  expect((await run(['design', 'create', '--kind', 'video', '--out', file, '--json'])).code).toBe(0)
  const wav = join(dir, 'voice.wav')
  // a second of a quiet tone at 8 kHz, on the Voice lane from 3 s
  writeFileSync(
    wav,
    writeWav([Float32Array.from({ length: 8000 }, (_, i) => 0.1 * Math.sin(i))], 8000),
  )
  const ops = join(dir, 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify([
      { op: 'addAudioClip', file: wav, start: 3000, lane: 'voice' },
      { op: 'addCaption', start: 0, text: 'Old' },
    ]),
  )
  expect((await run(['design', 'apply', file, '--ops', ops, '--json'])).code).toBe(0)
  writeFileSync(ops, JSON.stringify([{ op: 'transcribeCaptions', model: 'base' }]))
  const r = await run(['design', 'apply', file, '--ops', ops, '--json'])
  expect(r.code, r.stdout).toBe(0)
  const audio = engine.transcribe.mock.calls.at(-1)![0].audio
  // the video's whole length at 16 kHz, the tone from 3 s
  expect(audio.length).toBeGreaterThanOrEqual(16000 * 4)
  expect(
    Math.max(...audio.subarray(16000 * 3 + 100, 16000 * 3 + 4000).map(Math.abs)),
  ).toBeGreaterThan(0.05)
  expect(Math.max(...audio.subarray(0, 16000 * 2).map(Math.abs))).toBe(0)
  const read = await run(['design', 'read', file, '--json'])
  const cues = read.json().detail.video.captions.cues
  expect(cues).toEqual([expect.objectContaining({ start: 3200, end: 4000, text: 'Hello there.' })])

  // a clip the video does not have
  writeFileSync(ops, JSON.stringify([{ op: 'transcribeCaptions', from: 'nowhere' }]))
  const gone = await run(['design', 'apply', file, '--ops', ops, '--json'])
  expect(gone.code).not.toBe(0)
  expect(gone.stdout + gone.stderr).toContain('nowhere')
})
