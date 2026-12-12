// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { encodeAudio } from '../src/audio-encode'
import { MP3_EXPORT_ENABLED, audioExportFormats } from '../src/audio-formats'
import { encodeOpus } from '@gladoffice/audio-core/encoders/opus'
import { supportsOpus } from '@gladoffice/audio-core/encoders/opus-config'
import { truePeak } from '@gladoffice/music-core/true-peak'

const pcm = { left: new Float32Array(1000), right: new Float32Array(1000), sampleRate: 44100 }
afterEach(() => vi.unstubAllGlobals())

it('music audio exports only supported compressed formats', async () => {
  expect(MP3_EXPORT_ENABLED).toBe(true)
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('AudioEncoder', undefined)
  // M4A without the browser's AAC encoder: the bundled one (docs/spec/music/interchange.md)
  expect(await audioExportFormats()).toEqual(['mp3', 'm4a', 'flac'])
  const supported = vi.fn(async (_config: { codec: string }) => ({ supported: true }))
  vi.stubGlobal('AudioEncoder', { isConfigSupported: supported })
  vi.stubGlobal('AudioData', class {})
  expect(await audioExportFormats()).toEqual(['mp3', 'ogg', 'm4a', 'flac'])
  expect(supported).toHaveBeenCalledWith(
    expect.objectContaining({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 }),
  )
  supported.mockResolvedValue({ supported: false })
  expect(await audioExportFormats()).toEqual(['mp3', 'm4a', 'flac'])
  supported.mockRejectedValue(new Error('unsupported'))
  expect(await audioExportFormats()).toEqual(['mp3', 'm4a', 'flac'])
  vi.stubGlobal('WebAssembly', undefined)
  // FLAC is our own TypeScript encoder: it needs only the Worker
  expect(await audioExportFormats()).toEqual(['flac'])
  vi.stubGlobal('Worker', undefined)
  expect(await audioExportFormats()).toEqual([])
})

it("music probes Opus with the shared encoder's settings, without loading the encoder", async () => {
  vi.stubGlobal('Worker', class {})
  vi.stubGlobal('AudioData', class {})
  const supported = vi.fn(async (_config: { codec: string }) => ({ supported: true }))
  vi.stubGlobal('AudioEncoder', { isConfigSupported: supported })
  await audioExportFormats()
  const probed = supported.mock.calls.find(([config]) => config.codec === 'opus')?.[0]
  supported.mockClear()
  await supportsOpus()
  expect(probed).toEqual(supported.mock.calls[0]![0])
})

it('music compressed export runs in a worker without detaching playback', async () => {
  const workers: FakeWorker[] = []
  class FakeWorker {
    onmessage: ((event: { data: { bytes: Uint8Array } }) => void) | null = null
    onerror: ((event: { message: string }) => void) | null = null
    terminate = vi.fn()
    constructor() {
      workers.push(this)
    }
    postMessage = vi.fn(() =>
      queueMicrotask(() => this.onmessage?.({ data: { bytes: new Uint8Array([1, 2]) } })),
    )
  }
  vi.stubGlobal('Worker', FakeWorker)
  expect(await encodeAudio(pcm, 'mp3')).toEqual(new Uint8Array([1, 2]))
  expect(workers[0]!.postMessage).toHaveBeenCalledWith({ buffer: pcm, format: 'mp3' }, [])
  expect(pcm.left.byteLength).toBe(4000)
  expect(workers[0]!.terminate).toHaveBeenCalledOnce()
})

it('the encoding Worker masters a lossy export under -2.5 dBTP and leaves FLAC as it is', async () => {
  let handle: ((event: { data: unknown }) => Promise<void>) | undefined
  const posted: unknown[] = []
  vi.stubGlobal('addEventListener', (_: string, listener: typeof handle) => (handle = listener))
  vi.stubGlobal('postMessage', (data: unknown) => posted.push(data))
  vi.resetModules()
  await import('../src/audio-worker')
  // a quarter of the sample rate at 45°: samples at ±0.8, the wave between them √2 higher
  const loud = () => ({
    left: Float32Array.from({ length: 4000 }, (_, i) => Math.sin((Math.PI / 2) * i + Math.PI / 4)),
    right: new Float32Array(4000),
    sampleRate: 44100,
  })
  await handle!({ data: { buffer: loud(), format: 'mp3', masterOnly: true } })
  const { buffer } = posted.pop() as { buffer: { left: Float32Array; right: Float32Array } }
  expect(truePeak([buffer.left, buffer.right])).toBeLessThanOrEqual(10 ** (-2.5 / 20) + 1e-6)
  const flac = loud()
  const original = flac.left.slice()
  await handle!({ data: { buffer: flac, format: 'flac' } })
  expect(flac.left).toEqual(original)
})

it('music opus uses encoder pre-skip and trims the final granule', async () => {
  let options: { output: (chunk: unknown, meta: unknown) => void }
  let frames = 0
  const closed = vi.fn()
  vi.stubGlobal(
    'AudioData',
    class {
      constructor(public init: { numberOfFrames: number; sampleRate: number; timestamp: number }) {
        expect(init.sampleRate).toBe(48000)
        frames += init.numberOfFrames
      }
      close = closed
    },
  )
  vi.stubGlobal(
    'AudioEncoder',
    class {
      state = 'configured'
      static async isConfigSupported() {
        return { supported: true }
      }
      constructor(init: typeof options) {
        options = init
      }
      configure = vi.fn()
      encode = vi.fn()
      async flush() {
        if (!frames) return
        const head = new Uint8Array(19)
        head.set(new TextEncoder().encode('OpusHead'))
        new DataView(head.buffer).setUint16(10, 312, true)
        options.output(
          {
            byteLength: 2,
            timestamp: -6500,
            duration: 20000,
            copyTo: (target: Uint8Array) => target.set([0xf8, 0]),
          },
          { decoderConfig: { description: head } },
        )
        options.output(
          {
            byteLength: 2,
            timestamp: 13500,
            duration: 20000,
            copyTo: (target: Uint8Array) => target.set([0xf8, 0]),
          },
          {},
        )
        frames = 0
      }
      close = vi.fn()
    },
  )
  const bytes = await encodeOpus(pcm)
  const first = new DataView(bytes.buffer)
  expect(first.getUint16(38, true)).toBe(312)
  let last = 0
  for (let at = 0; at < bytes.length;) {
    last = at
    const n = bytes[at + 26]!
    at += 27 + n + bytes.subarray(at + 27, at + 27 + n).reduce((a, b) => a + b, 0)
  }
  expect(new DataView(bytes.buffer).getBigUint64(last + 6, true)).toBe(1400n)
  expect(closed).toHaveBeenCalled()
})
