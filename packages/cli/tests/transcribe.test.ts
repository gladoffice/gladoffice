// SPDX-License-Identifier: Apache-2.0
// Speech to text in the CLI (docs/spec/stt.md, 5), with the Node engine stubbed: the real
// models are not in CI until their pack is published.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import { nodeTranscriber } from '@gladoffice/stt/node'
import { run, tempDir } from './helpers'

const engine = vi.hoisted(() => ({
  transcribe: vi.fn(async (request: { audio: Float32Array; language?: string }) => ({
    language: request.language ?? 'en',
    duration: Math.round(request.audio.length / 16),
    segments: [
      {
        start: 0,
        end: 900,
        text: 'Hello there.',
        words: [
          { t0: 0, t1: 400, text: 'Hello', p: 0.9 },
          { t0: 400, t1: 900, text: 'there.', p: 0.8 },
        ],
      },
    ],
  })),
  availability: vi.fn(async () => ({ state: 'ready', bytes: 1 })),
}))
vi.mock('@gladoffice/stt/node', () => ({ nodeTranscriber: vi.fn(() => engine) }))

const env: NodeJS.ProcessEnv = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
delete env.GLADOFFICE_STT_DIR
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

let dir: string

beforeAll(() => {
  dir = tempDir()
  // one second of stereo at 8 kHz: the CLI makes it 16 kHz mono
  writeFileSync(
    join(dir, 'talk.wav'),
    writeWav([new Float32Array(8000), new Float32Array(8000)], 8000),
  )
})

describe('transcribe', () => {
  it('writes SRT from a WAV file', async () => {
    const r = await cli(['transcribe', 'talk.wav', '--out', 'talk.srt'], dir)
    expect(r.code, r.stderr).toBe(0)
    expect(readFileSync(join(dir, 'talk.srt'), 'utf8').replace(/\r\n/g, '\n')).toContain(
      '00:00:00,000 --> 00:00:00,900\nHello there.',
    )
    const request = engine.transcribe.mock.calls.at(-1)![0]
    expect(request.audio.length).toBe(16000)
    expect(r.json().detail).toMatchObject({ language: 'en', seconds: 1, cues: 1, words: 2 })
    expect(nodeTranscriber).toHaveBeenCalledWith(join(__dirname, '../../stt/files'))
  })

  it('writes text, JSON, VTT and ASS, and passes the language and model', async () => {
    for (const format of ['txt', 'json', 'vtt', 'ass']) {
      const out = `talk-${format}.${format}`
      const r = await cli(
        ['transcribe', 'talk.wav', '--lang', 'zh', '--model', 'small', '--out', out],
        dir,
      )
      expect(r.code, r.stderr).toBe(0)
      const file = readFileSync(join(dir, out), 'utf8')
      if (format === 'txt') expect(file).toBe('Hello there.\n')
      if (format === 'json') expect(JSON.parse(file).segments[0].words).toHaveLength(2)
      if (format === 'vtt') expect(file.startsWith('WEBVTT')).toBe(true)
      if (format === 'ass') expect(file).toContain('{\\k')
    }
    expect(engine.transcribe.mock.calls.at(-1)![0]).toMatchObject({
      language: 'zh',
      model: 'small',
    })
  })

  it('refuses a sound longer than an hour before it decodes it', async () => {
    // an hour and a second, a sample a second
    writeFileSync(join(dir, 'long.wav'), writeWav([new Float32Array(3601)], 1))
    engine.transcribe.mockClear()
    const r = await cli(['transcribe', 'long.wav', '--out', 'long.srt'], dir)
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('long.wav is longer than an hour')
    expect(engine.transcribe).not.toHaveBeenCalled()
  })

  it('refuses a bad language, model or format, and says when the models are missing', async () => {
    for (const argv of [
      ['--lang', 'xx'],
      ['--model', 'huge'],
      ['--format', 'doc'],
    ]) {
      const r = await cli(['transcribe', 'talk.wav', '--out', 'bad.srt', ...argv], dir)
      expect(r.code, argv.join(' ')).not.toBe(0)
    }
    engine.availability.mockResolvedValueOnce({ state: 'missing' } as never)
    const r = await cli(['transcribe', 'talk.wav', '--out', 'none.srt'], dir)
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('speech to text is not available')
  })
})
