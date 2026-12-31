// SPDX-License-Identifier: Apache-2.0
// Offline speech in the CLI and MCP (docs/spec/tts.md, 9), with the Node engine stubbed:
// the real model is not in CI until its pack is published.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { nodeSpeech } from '@gladoffice/tts/node'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir } from './helpers'

const engine = vi.hoisted(() => ({
  speakAll: vi.fn(async (request: { text: string }) => ({
    // half a second at 24 kHz, two words
    audio: new Float32Array(12000).fill(0.25),
    sampleRate: 24000,
    duration: 0.5,
    words: [
      { t0: 0, t1: 0.2, text: request.text.split(' ')[0] ?? '' },
      { t0: 0.25, t1: 0.5, text: 'there.' },
    ],
  })),
  availability: vi.fn(async () => ({ state: 'ready', bytes: 1 })),
}))
vi.mock('@gladoffice/tts/node', () => ({ nodeSpeech: vi.fn(() => engine) }))

const env: NodeJS.ProcessEnv = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
delete env.GLADOFFICE_TTS_DIR
const cli = (argv: string[], cwd: string, callEnv = env) =>
  run([...argv, '--json'], { cwd, env: callEnv })

let ctx: McpContext
let client: Client
let dir: string

beforeAll(async () => {
  dir = tempDir()
  ctx = createContext({ cwd: dir, env, log: () => {} })
  const server = await createMcpServer(ctx, { registry: defaultRegistry() })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  client = new Client({ name: 'tts', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client.close()
  disposeContext(ctx)
})

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args })
  const text = (r.content as { type: string; text?: string }[]).find((c) => c.type === 'text')?.text
  return { isError: r.isError === true, text: text ?? '', json: () => JSON.parse(text ?? '') }
}

describe('tts', () => {
  it('tts writes a WAV and returns word times', async () => {
    const r = await cli(['tts', '--text', 'Hello there.', '--out', 'hello.wav'], dir)
    expect(r.code, r.stderr).toBe(0)
    const detail = r.json().detail
    expect(detail).toMatchObject({ seconds: 0.5, sampleRate: 24000, lang: 'en', voice: 'af_maple' })
    expect(detail.words).toEqual([
      { t0: 0, t1: 0.2, text: 'Hello' },
      { t0: 0.25, t1: 0.5, text: 'there.' },
    ])
    const wav = readWav(new Uint8Array(readFileSync(join(dir, 'hello.wav'))))
    expect(wav.sampleRate).toBe(24000)
    expect(wav.channels).toHaveLength(1)
    expect(wav.channels[0]).toHaveLength(12000)
    expect(nodeSpeech).toHaveBeenCalledWith(join(__dirname, '../../tts/files'))
  })

  it('repeated tts calls open one engine per speech folder', async () => {
    const dirA = tempDir()
    const dirB = tempDir()
    const before = vi.mocked(nodeSpeech).mock.calls.length
    for (const [i, folder] of [dirA, dirA, dirA, dirB, dirA].entries()) {
      const r = await cli(['tts', '--text', 'Hello.', '--out', `speech-${i}.wav`], dir, {
        ...env,
        GLADOFFICE_TTS_DIR: folder,
      })
      expect(r.code, r.stderr).toBe(0)
    }
    expect(nodeSpeech).toHaveBeenCalledTimes(before + 2)
    expect(nodeSpeech).toHaveBeenCalledWith(dirA)
    expect(nodeSpeech).toHaveBeenCalledWith(dirB)
  })

  it('tts writes SRT, VTT and ASS captions', async () => {
    for (const ext of ['srt', 'vtt', 'ass']) {
      const r = await cli(
        ['tts', '--text', 'Hello there.', '--out', `c-${ext}.wav`, '--captions', `c.${ext}`],
        dir,
      )
      expect(r.code, r.stderr).toBe(0)
      const file = readFileSync(join(dir, `c.${ext}`), 'utf8')
      expect(file, ext).toContain('there.')
      if (ext === 'srt') expect(file).toContain('00:00:00,000 --> 00:00:00,500')
      if (ext === 'vtt') expect(file.startsWith('WEBVTT')).toBe(true)
      if (ext === 'ass') expect(file).toContain('{\\k')
    }
    const bad = await cli(['tts', '--text', 'Hi', '--out', 'x.wav', '--captions', 'x.txt'], dir)
    expect(bad.code).not.toBe(0)
  })

  it('tts refuses an unknown voice', async () => {
    const r = await cli(['tts', '--text', 'Hi', '--out', 'v.wav', '--voice', 'nobody'], dir)
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('af_maple')
    const missing = await cli(['tts', '--out', 'v.wav'], dir)
    expect(missing.code).not.toBe(0)
  })

  it('without speech files tts says so', async () => {
    engine.availability.mockResolvedValueOnce({ state: 'missing' } as never)
    const r = await cli(['tts', '--text', 'Hi', '--out', 'none.wav'], dir)
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('speech is not available')
    expect(r.stdout + r.stderr).toContain('use voice robot')
  })

  it('the robot voice speaks without speech files', async () => {
    engine.availability.mockClear()
    const r = await cli(['tts', '--text', 'Hi', '--out', 'robot.wav', '--voice', 'robot'], dir)
    expect(r.code, r.stderr).toBe(0)
    expect(r.json().detail).toMatchObject({ voice: 'robot', lang: 'en' })
    expect(engine.availability).not.toHaveBeenCalled()
  })

  it('audio_apply inserts speech', async () => {
    const path = join(dir, 'voice.wav')
    writeFileSync(path, writeWav([new Float32Array(8000), new Float32Array(8000)], 8000))
    const r = await call('audio_apply', {
      file: path,
      ops: [{ op: 'tts', text: 'Hello there.', at: 1 }],
    })
    expect(r.isError, r.text).toBe(false)
    const wav = readWav(new Uint8Array(readFileSync(path)))
    // half a second at 8 kHz after the first second
    expect(wav.channels[0]).toHaveLength(8000 + 4000)
    expect(wav.channels[1]![9000]).toBeCloseTo(0.25, 2)
  })

  it('the tts tool is called through the MCP server', async () => {
    const out = join(dir, 'mcp.wav')
    const r = await call('tts', {
      text: '你好',
      out,
      speed: 1.5,
      captions: join(dir, 'mcp.srt'),
    })
    expect(r.isError, r.text).toBe(false)
    expect(r.json().detail).toMatchObject({ lang: 'zh', voice: 'zf_044' })
    expect(engine.speakAll).toHaveBeenLastCalledWith({ text: '你好', speed: 1.5 })
    expect(readWav(new Uint8Array(readFileSync(out))).channels[0]).toHaveLength(12000)
    const bad = await call('tts', { text: 'Hi', out: join(dir, 'b.wav'), speed: 9 })
    expect(bad.isError).toBe(true)
  })
})
