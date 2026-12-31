// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 2 and 6: the speech worker's protocol, on a fake model.
import { describe, expect, it, vi } from 'vitest'
import type { OpenedSpeech } from '../src/engine'
import type { G2P } from '../src/g2p'
import type { PhonemeWord } from '../src/g2p/types'
import { speechHandler, type OpenSpeech, type TtsReply, type TtsRequest } from '../src/protocol'
import type { SpeechModel } from '../src/synth'

/** a word a run of letters, its phonemes the word itself; a full stop a mark */
const words = (text: string): PhonemeWord[] =>
  [...text.matchAll(/[a-z]+|\./g)].map((m) => ({
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
    phonemes: m[0],
    join: m[0] === '.' ? ' ' : '',
    ...(m[0] === '.' ? { punct: true } : {}),
  }))
const g2p: G2P = { zh: (text) => words(text), en: words }

const model = (gate?: Promise<void>): SpeechModel => ({
  async run(ids) {
    await gate
    const durations = ids.map(() => 4)
    return { audio: new Float32Array(ids.length * 4 * 600).fill(0.5), durations }
  },
})

const opened = (m = model()): OpenedSpeech => ({
  model: m,
  g2p,
  voice: async () => new Float32Array(510 * 256),
})
const speak = (id: number, text: string, whole = false): TtsRequest => ({
  type: 'speak',
  whole,
  id,
  request: { text, lang: 'en' },
  folder: 'https://x/tts/a/',
  ort: 'https://x/ort/b/',
})

describe('speech worker protocol', () => {
  it('answers a whole request with one result and its WAV file', async () => {
    const replies: TtsReply[] = []
    const handle = speechHandler(
      async () => opened(),
      (reply) => replies.push(reply),
    )
    await handle(speak(1, 'one two. three.', true))
    // each chunk is told as it is made: a long speech is not silent (agent-rpc.md, Long calls)
    expect(replies.map((r) => r.type)).toEqual(['spoken', 'spoken', 'result', 'done'])
    const reply = replies[2]!
    if (reply.type !== 'result') throw new Error('no result')
    expect(reply.result.words.map((w) => w.text)).toEqual(['one', 'two.', 'three.'])
    expect(new TextDecoder().decode(reply.result.wav.subarray(0, 4))).toBe('RIFF')
    expect(reply.result.wav.length).toBe(44 + reply.result.audio.length * 2)
  })

  it('reports the download, streams the chunks and opens the model once', async () => {
    const replies: TtsReply[] = []
    const transfers: unknown[] = []
    const open = vi.fn(async (_f, progress: (l: number, t: number) => void) => {
      progress(5, 10)
      return opened()
    })
    const handle = speechHandler(open, (reply, transfer) => {
      replies.push(reply)
      transfers.push(transfer)
    })
    await handle(speak(1, 'one two. three.'))
    await handle(speak(2, 'four.'))
    expect(open).toHaveBeenCalledOnce()
    expect(replies.map((r) => r.type)).toEqual([
      'progress',
      'chunk',
      'chunk',
      'done',
      'chunk',
      'done',
    ])
    const chunk = replies[1]!
    if (chunk.type !== 'chunk') throw new Error('no chunk')
    expect(chunk.chunk.words.map((w) => w.text)).toEqual(['one', 'two.'])
    // the audio is transferred, not copied
    expect(transfers[1]).toEqual([chunk.chunk.audio.buffer])
  })

  it('stops a request on Cancel and keeps nothing of a cancelled first download', async () => {
    const replies: TtsReply[] = []
    const forget = vi.fn(async () => {})
    let abortSeen = false
    const open = vi.fn(
      (_f: unknown, _p: unknown, signal: AbortSignal) =>
        new Promise<OpenedSpeech>((_resolve, reject) =>
          signal.addEventListener('abort', () => {
            abortSeen = true
            reject(signal.reason)
          }),
        ),
    )
    const handle = speechHandler(open, (reply) => replies.push(reply), forget)
    const first = handle(speak(1, 'one.'))
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce())
    await handle({ type: 'cancel', id: 1 })
    await first
    expect(abortSeen).toBe(true)
    expect(replies).toEqual([{ type: 'error', id: 1, message: 'AbortError' }])
    await vi.waitFor(() => expect(forget).toHaveBeenCalledWith('https://x/tts/a/'))
    // the next request opens again
    open.mockImplementationOnce(async () => opened())
    await handle(speak(2, 'two.'))
    expect(open).toHaveBeenCalledTimes(2)
    expect(replies.at(-1)).toEqual({ type: 'done', id: 2 })
  })

  it('a request after a cancelled first download waits until what was stored is forgotten', async () => {
    const replies: TtsReply[] = []
    let forgotten = () => {}
    const forget = vi.fn(() => new Promise<void>((resolve) => (forgotten = resolve)))
    const open = vi.fn(
      (_f: unknown, _p: unknown, signal: AbortSignal) =>
        new Promise<OpenedSpeech>((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        ),
    )
    const handle = speechHandler(open, (reply) => replies.push(reply), forget)
    const first = handle(speak(1, 'one.'))
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce())
    await handle({ type: 'cancel', id: 1 })
    // Retry at once: it must not download while the cancelled download is being forgotten
    open.mockImplementationOnce(async () => opened())
    const retry = handle(speak(2, 'two.'))
    await vi.waitFor(() => expect(forget).toHaveBeenCalledOnce())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(open).toHaveBeenCalledOnce()
    expect(replies).toEqual([])
    forgotten()
    await first
    await retry
    expect(replies[0]).toEqual({ type: 'error', id: 1, message: 'AbortError' })
    expect(open).toHaveBeenCalledTimes(2)
    expect(replies.at(-1)).toEqual({ type: 'done', id: 2 })
  })

  it('a running request stops at once on Cancel, and a queued one never starts', async () => {
    const replies: TtsReply[] = []
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const handle = speechHandler(
      async () => opened(model(gate)),
      (reply) => replies.push(reply),
    )
    const running = handle(speak(1, 'one. two.'))
    const queued = handle(speak(2, 'three.'))
    await new Promise((r) => setTimeout(r, 0))
    await handle({ type: 'cancel', id: 2 })
    await handle({ type: 'cancel', id: 1 })
    await running
    release()
    await queued
    expect(replies).toEqual([
      { type: 'error', id: 1, message: 'AbortError' },
      { type: 'error', id: 2, message: 'AbortError' },
    ])
  })

  it('a failure that is not a cancel keeps what was stored of the folder', async () => {
    const forget = vi.fn(async () => {})
    const open = vi.fn<OpenSpeech>().mockRejectedValueOnce(new Error('offline'))
    const replies: TtsReply[] = []
    await speechHandler(open, (reply) => replies.push(reply), forget)(speak(1, 'one.'))
    expect(replies).toEqual([{ type: 'error', id: 1, message: 'offline' }])
    expect(forget).not.toHaveBeenCalled()
  })

  it('the robot voice is spoken without opening the model', async () => {
    const replies: TtsReply[] = []
    const open = vi.fn<OpenSpeech>().mockRejectedValue(new Error('offline'))
    const handle = speechHandler(open, (reply) => replies.push(reply))
    await handle({ type: 'prepare' })
    expect(replies).toEqual([])
    const request = { text: 'One. Two.', voice: 'robot' }
    await handle({ type: 'speak', id: 1, request, folder: '', ort: '' })
    expect(replies.map((r) => r.type)).toEqual(['chunk', 'chunk', 'done'])
    expect(open).not.toHaveBeenCalled()
  })

  it('a model that fails to run is opened again for the next request', async () => {
    const replies: TtsReply[] = []
    const broken: SpeechModel = {
      run: async () => Promise.reject(new Error('native run failed')),
    }
    const open = vi.fn(async () => opened(broken))
    const handle = speechHandler(open, (reply) => replies.push(reply))
    await handle(speak(1, 'one.'))
    expect(replies).toEqual([{ type: 'error', id: 1, message: 'native run failed' }])
    // the worker's next open is WebAssembly's (worker.ts); here, a model that works
    open.mockImplementationOnce(async () => opened())
    await handle(speak(2, 'two.'))
    expect(open).toHaveBeenCalledTimes(2)
    expect(replies.at(-1)).toEqual({ type: 'done', id: 2 })
  })
})
