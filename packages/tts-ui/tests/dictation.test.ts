// SPDX-License-Identifier: Apache-2.0
// Dictation with a stand-in for the microphone: what the room sounds like is `level`.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SttModel, SttProgress, Transcript } from '@gladoffice/stt'

let level = 0
let takes = 0
const track = { stop: vi.fn() }
const stream = { active: true, getTracks: () => [track] }

type Options = { signal?: AbortSignal; onProgress?: (p: SttProgress) => void }
const { transcribe } = vi.hoisted(() => ({
  transcribe:
    vi.fn<
      (request: { audio: Float32Array; model?: SttModel }, options?: Options) => Promise<Transcript>
    >(),
}))
vi.mock('@gladoffice/stt/client', () => ({ transcriber: { transcribe } }))

const said = (text: string, language = 'en'): Transcript => ({
  language,
  duration: 1000,
  segments: text
    ? text.split('|').map((part) => ({ start: 0, end: 1, text: ` ${part}`, words: [] }))
    : [],
})

class Recorder {
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable = (_: unknown) => {}
  onstop = () => {}
  start() {
    this.state = 'recording'
    takes++
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable({ data: new Blob(['x']) })
    this.onstop()
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  level = takes = 0
  stream.active = true
  track.stop.mockClear()
  transcribe.mockReset().mockResolvedValue(said(''))
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => stream) },
  })
  const analyser = {
    fftSize: 0,
    getFloatTimeDomainData: (samples: Float32Array) => samples.fill(level),
  }
  vi.stubGlobal('MediaRecorder', Recorder)
  vi.stubGlobal(
    'AudioContext',
    class {
      resume = async () => {}
      close = async () => {}
      createAnalyser = () => analyser
      createMediaStreamSource = () => ({ connect: () => {} })
    },
  )
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      decodeAudioData = async () => ({ getChannelData: () => new Float32Array(16) })
    },
  )
  Blob.prototype.arrayBuffer ??= async () => new ArrayBuffer(1)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function start(model: SttModel = 'base') {
  const { dictate } = await import('../src/dictation')
  const texts: [string, boolean][] = []
  const steps: (number | null)[] = []
  const smaller: boolean[] = []
  const ending = new AbortController()
  const left = new AbortController()
  const done = dictate({
    request: { model },
    onProgress: (share, stoodIn) => {
      steps.push(share)
      smaller.push(stoodIn)
    },
    onText: (text, spaced) => texts.push([text, spaced]),
    signal: ending.signal,
    dropped: left.signal,
  })
  done.catch(() => {})
  await vi.advanceTimersByTimeAsync(0)
  return { texts, steps, smaller, ending, left, done }
}
async function sound(volume: number, ms: number) {
  level = volume
  await vi.advanceTimersByTimeAsync(ms)
}

it('a dictation whose larger model fails goes on with the smaller one, and says so', async () => {
  const { smaller, ending, done } = await start('turbo')
  expect(smaller).toEqual([false])
  transcribe.mockResolvedValueOnce({ ...said('Hello.'), instead: 'base' })
  await sound(0.1, 1000)
  await sound(0, 1000)
  expect(smaller).toEqual([false, true])
  // the next phrase does not wait for the larger model to fail again
  await sound(0.1, 1000)
  await sound(0, 1000)
  expect(transcribe.mock.calls.map(([{ model }]) => model)).toEqual(['turbo', 'turbo', 'base'])
  ending.abort()
  await vi.advanceTimersByTimeAsync(200)
  await done
})

it('the model is there before the microphone opens, and a pause ends a phrase', async () => {
  let loaded!: () => void
  transcribe.mockImplementationOnce((_request, options) => {
    options!.onProgress!({ stage: 'download', loaded: 1, total: 4 })
    return new Promise((resolve) => (loaded = () => resolve(said(''))))
  })
  const { texts, steps, ending, done } = await start()
  expect(steps).toEqual([0.25])
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
  loaded()
  await vi.advanceTimersByTimeAsync(0)
  expect(steps).toEqual([0.25, null])

  transcribe.mockResolvedValueOnce(said('Hello there.|How are you?'))
  await sound(0.1, 1000)
  expect(transcribe).toHaveBeenCalledTimes(1)
  await sound(0, 1000)
  expect(texts).toEqual([['Hello there. How are you?', true]])

  // what was said until Stop still comes, and the microphone is off
  transcribe.mockResolvedValueOnce(said('再见。|好', 'zh'))
  await sound(0.1, 500)
  ending.abort()
  await done
  expect(texts[1]).toEqual(['再见。好', false])
  expect(track.stop).toHaveBeenCalled()
})

it('silence is never transcribed, and a forgotten dictation turns the microphone off', async () => {
  const { done } = await start()
  await sound(0.001, 125_000)
  await done
  expect(transcribe).toHaveBeenCalledTimes(1)
  // a silent take is thrown away every few seconds: the room is not kept
  expect(takes).toBeGreaterThan(15)
  expect(track.stop).toHaveBeenCalled()
})

it('speech without a pause is cut within what the model reads at once', async () => {
  const { ending, done } = await start()
  await sound(0.1, 60_000)
  expect(transcribe).toHaveBeenCalledTimes(3)
  ending.abort()
  await done
})

it('a long phrase is cut at a short quiet, not inside a word', async () => {
  const { ending, done } = await start()
  await sound(0.1, 21_000)
  expect(transcribe).toHaveBeenCalledTimes(1)
  await sound(0, 200)
  expect(transcribe).toHaveBeenCalledTimes(2)
  ending.abort()
  await done
})

it('a dictation that is dropped throws away what waits', async () => {
  const { texts, left, done } = await start()
  transcribe.mockImplementation(
    (_request, options) =>
      new Promise((_resolve, reject) =>
        options!.signal!.addEventListener('abort', () => reject(new Error('stopped'))),
      ),
  )
  await sound(0.1, 500)
  await sound(0, 1000)
  left.abort()
  await done
  expect(texts).toEqual([])
  expect(track.stop).toHaveBeenCalled()
})

it('a sound system that does not start turns the microphone off', async () => {
  vi.stubGlobal(
    'AudioContext',
    class {
      constructor() {
        throw new Error('no context')
      }
    },
  )
  const { done } = await start()
  await expect(done).rejects.toThrow('no context')
  expect(track.stop).toHaveBeenCalled()
})

it('a failed transcription turns the microphone off and rejects', async () => {
  const { done } = await start()
  transcribe.mockRejectedValueOnce(new Error('no memory'))
  await sound(0.1, 500)
  await sound(0, 1500)
  await expect(done).rejects.toThrow('no memory')
  expect(track.stop).toHaveBeenCalled()
})

it('Stop during the download never opens the microphone', async () => {
  transcribe.mockImplementationOnce(
    (_request, options) =>
      new Promise((_resolve, reject) =>
        options!.signal!.addEventListener('abort', () => reject(new Error('stopped'))),
      ),
  )
  const { ending, done } = await start()
  ending.abort()
  await done
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
})
