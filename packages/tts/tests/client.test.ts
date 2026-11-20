// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/tts.md, 6 and 11: the page's side of speech, on a fake worker.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TtsReply, TtsRequest } from '../src/protocol'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((event: { data: TtsReply }) => void) | null = null
  onerror = null
  sent: TtsRequest[] = []
  terminate = vi.fn()
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(message: TtsRequest) {
    this.sent.push(message)
  }
  reply(data: TtsReply) {
    this.onmessage?.({ data })
  }
}

const chunk = (start: number) => ({
  audio: new Float32Array(4),
  sampleRate: 24_000,
  start,
  words: [{ t0: start, t1: start + 0.1, text: 'hi' }],
})

describe('speech client', () => {
  it('a build without speech files reports them missing', async () => {
    vi.stubEnv('GLADOFFICE_TTS', '')
    const { speech } = await import('../src/client')
    expect(await speech.availability()).toEqual({ state: 'missing' })
    await expect(speech.speakAll({ text: 'hi' })).rejects.toThrow(/not available/)
  })

  it('streams chunks with the download progress, and keeps one worker', async () => {
    vi.stubEnv('GLADOFFICE_TTS', 'tts/abc/')
    vi.stubGlobal('Worker', FakeWorker)
    FakeWorker.all = []
    const { speech } = await import('../src/client')
    const progress: number[] = []
    const got: number[] = []
    const streaming = (async () => {
      for await (const c of speech.speak(
        { text: 'hi', lang: 'en' },
        { onDownload: (p) => progress.push(p.loaded) },
      ))
        got.push(c.start)
    })()
    await vi.waitFor(() => expect(FakeWorker.all[0]?.sent).toHaveLength(1))
    const worker = FakeWorker.all[0]!
    const sent = worker.sent[0]!
    if (sent.type !== 'speak') throw new Error('not a request')
    expect(sent.folder).toMatch(/\/tts\/abc\/$/)
    expect(sent.whole).toBe(false)
    worker.reply({ type: 'progress', id: sent.id, loaded: 5, total: 10 })
    worker.reply({ type: 'chunk', id: sent.id, chunk: chunk(0) })
    worker.reply({ type: 'chunk', id: sent.id, chunk: chunk(1) })
    worker.reply({ type: 'done', id: sent.id })
    await streaming
    expect(progress).toEqual([5])
    expect(got).toEqual([0, 1])
    void speech.speakAll({ text: 'again' })
    await vi.waitFor(() => expect(worker.sent).toHaveLength(2))
    expect(FakeWorker.all).toHaveLength(1)
  })

  it('asks the worker for the whole speech with its WAV file', async () => {
    vi.stubEnv('GLADOFFICE_TTS', 'tts/abc/')
    vi.stubGlobal('Worker', FakeWorker)
    FakeWorker.all = []
    const { speech } = await import('../src/client')
    const pending = speech.speakAll({ text: 'hi', lang: 'en' })
    await vi.waitFor(() => expect(FakeWorker.all[0]?.sent).toHaveLength(1))
    const worker = FakeWorker.all[0]!
    const sent = worker.sent[0]!
    if (sent.type !== 'speak') throw new Error('not a request')
    expect(sent.whole).toBe(true)
    const wav = new Uint8Array([82, 73, 70, 70])
    worker.reply({
      type: 'result',
      id: sent.id,
      result: {
        audio: new Float32Array(8),
        sampleRate: 24_000,
        duration: 8 / 24_000,
        words: [],
        wav,
      },
    })
    worker.reply({ type: 'done', id: sent.id })
    const result = await pending
    expect(result.audio).toHaveLength(8)
    expect(result.wav).toBe(wav)
  })

  it('Cancel tells the worker and rejects as a cancellation at once', async () => {
    vi.stubEnv('GLADOFFICE_TTS', 'tts/abc/')
    vi.stubGlobal('Worker', FakeWorker)
    FakeWorker.all = []
    const { speech } = await import('../src/client')
    const abort = new AbortController()
    const result = speech.speakAll({ text: 'hi' }, { signal: abort.signal })
    await vi.waitFor(() => expect(FakeWorker.all[0]?.sent).toHaveLength(1))
    abort.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    const worker = FakeWorker.all[0]!
    expect(worker.sent[1]).toEqual({ type: 'cancel', id: worker.sent[0]!.id })
    // the worker is kept: the model stays open
    expect(worker.terminate).not.toHaveBeenCalled()
  })
})
