// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/tts.md, 6 and 11: the page's side of speech, on a fake worker.
import { afterEach, describe, expect, it, vi } from 'vitest'

// the stand-in workers count the messages they get; the native runtime's hello is not one
vi.mock('@gladoffice/heavy-files/native-page', () => ({ serveNativeOnnx: () => {} }))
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

const idOf = (message: TtsRequest) => {
  if (message.type === 'prepare') throw new Error('prepare has no id')
  return message.id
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

  it('the robot voice is asked of the worker in a build without speech files too', async () => {
    vi.stubEnv('GLADOFFICE_TTS', '')
    vi.stubGlobal('Worker', FakeWorker)
    FakeWorker.all = []
    const { speech } = await import('../src/client')
    speech.prepareRobot!()
    void speech.speakAll({ text: 'hi', voice: 'robot' })
    await vi.waitFor(() =>
      expect(FakeWorker.all[0]?.sent.map((m) => m.type)).toEqual(['prepare', 'speak']),
    )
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
    const onSpoken = vi.fn()
    const pending = speech.speakAll({ text: 'hi', lang: 'en' }, { onSpoken })
    await vi.waitFor(() => expect(FakeWorker.all[0]?.sent).toHaveLength(1))
    const worker = FakeWorker.all[0]!
    const sent = worker.sent[0]!
    if (sent.type !== 'speak') throw new Error('not a request')
    expect(sent.whole).toBe(true)
    worker.reply({ type: 'spoken', id: sent.id })
    await vi.waitFor(() => expect(onSpoken).toHaveBeenCalledOnce())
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
    expect(worker.sent[1]).toEqual({ type: 'cancel', id: idOf(worker.sent[0]!) })
    // the worker is kept: the model stays open
    expect(worker.terminate).not.toHaveBeenCalled()
  })

  /** the folders' lists as the build serves them, and a cache holding `stored` */
  function serve(stored: boolean) {
    const lists: Record<string, unknown> = {
      'tts/abc/files.json': { 'model.onnx.gz': [1_000_000], 'voices/zf_044.bin.gz': [500] },
      'ort/dev/files.json': { 'ort-wasm-simd-threaded.wasm': [2_000_000] },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const found = Object.entries(lists).find(([path]) => url.endsWith(path))
        return found
          ? new Response(JSON.stringify(found[1]), {
              headers: { 'content-type': 'application/json' },
            })
          : new Response('', { status: 404 })
      }),
    )
    vi.stubGlobal('caches', { match: vi.fn(async () => (stored ? new Response('') : undefined)) })
  }

  it('on the web the first use reports its download size until the model is stored', async () => {
    vi.stubEnv('GLADOFFICE_TTS', 'tts/abc/')
    serve(false)
    const { speech } = await import('../src/client')
    const found = await speech.availability()
    expect(found.state).toBe('download')
    expect(found.state === 'download' && found.bytes).toBeGreaterThan(3_000_000)
    serve(true)
    expect((await speech.availability()).state).toBe('ready')
  })

  it('a file list that cannot be fetched is a failed download, not a build without speech', async () => {
    vi.stubEnv('GLADOFFICE_TTS', 'tts/abc/')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    )
    const { speech } = await import('../src/client')
    await expect(speech.availability()).rejects.toThrow('Failed to fetch')
  })

  it('in the desktop app the speech files are built in: ready, and loading them shows no download', async () => {
    vi.stubEnv('GLADOFFICE_TTS', 'tts/abc/')
    vi.doMock('@gladoffice/heavy-files/in-app', () => ({ filesInApp: () => true }))
    vi.stubGlobal('Worker', FakeWorker)
    FakeWorker.all = []
    serve(false)
    const { speech } = await import('../src/client')
    expect((await speech.availability()).state).toBe('ready')
    const progress: number[] = []
    const pending = speech.speakAll(
      { text: 'hi', lang: 'en' },
      { onDownload: (p) => progress.push(p.loaded) },
    )
    await vi.waitFor(() => expect(FakeWorker.all[0]?.sent).toHaveLength(1))
    const worker = FakeWorker.all[0]!
    const id = idOf(worker.sent[0]!)
    worker.reply({ type: 'progress', id, loaded: 5, total: 10 })
    worker.reply({
      type: 'result',
      id,
      result: {
        audio: new Float32Array(1),
        sampleRate: 24_000,
        duration: 0,
        words: [],
        wav: new Uint8Array(0),
      },
    })
    worker.reply({ type: 'done', id })
    await pending
    expect(progress).toEqual([])
    vi.doUnmock('@gladoffice/heavy-files/in-app')
  })
})
