// SPDX-License-Identifier: Apache-2.0
// docs/spec/native-compute.md, MP3 encoding: Music's MP3 export (and the video background
// music that uses it) encodes natively in the desktop app, else in its Worker.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { encodeAudio } from '../src/audio-encode'

const caps = vi.hoisted(() => ({ value: null as { mp3?: boolean } | null }))
const invokeNative = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/platform/native-compute', async (actual) => ({
  ...(await actual<object>()),
  nativeCaps: async () => caps.value,
  invokeNative,
}))

const workers: unknown[] = []
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror = null
  constructor() {
    workers.push(this)
  }
  // the Worker masters a lossy export first; for the native encoder it only masters
  postMessage(message: { buffer: unknown; masterOnly?: boolean }) {
    const data = message.masterOnly ? { buffer: message.buffer } : { bytes: new Uint8Array([7]) }
    queueMicrotask(() => this.onmessage?.({ data }))
  }
  terminate() {}
}

const song = () => ({
  left: new Float32Array([0.5, -0.5]),
  right: new Float32Array([0.25, 0]),
  sampleRate: 44100,
})

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  workers.length = 0
  caps.value = { mp3: true }
  invokeNative.mockReset()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('Music’s MP3 export encodes natively in the desktop app at 192 kbit/s', async () => {
  invokeNative.mockResolvedValue(new Uint8Array([1, 2]))
  expect(await encodeAudio(song(), 'mp3')).toEqual(new Uint8Array([1, 2]))
  expect(workers).toHaveLength(1)
  const [command, pcm, meta] = invokeNative.mock.calls[0]!
  expect(command).toBe('native_mp3_encode')
  expect([...new Float32Array((pcm as Uint8Array).buffer)]).toEqual([0.5, 0.25, -0.5, 0])
  expect(meta).toEqual({ rate: 44100, kbps: 192, channels: 2 })
})

it('a Cancel during the native encode ends the export at once, without the encoding Worker', async () => {
  const cancel = new AbortController()
  invokeNative.mockReturnValue(new Promise(() => {}))
  const exporting = encodeAudio(song(), 'mp3', { signal: cancel.signal })
  await vi.waitFor(() => expect(invokeNative).toHaveBeenCalled())
  cancel.abort()
  await expect(exporting).rejects.toThrow()
  expect(workers).toHaveLength(1)
})

it('a failed native encode, the browser and other formats use the Worker', async () => {
  invokeNative.mockRejectedValue(new Error('refused'))
  expect(await encodeAudio(song(), 'mp3')).toEqual(new Uint8Array([7]))
  expect(await encodeAudio(song(), 'flac')).toEqual(new Uint8Array([7]))
  caps.value = null
  expect(await encodeAudio(song(), 'mp3')).toEqual(new Uint8Array([7]))
  expect(invokeNative).toHaveBeenCalledTimes(1)
  // the failed native encode: one Worker mastered, one encoded
  expect(workers).toHaveLength(4)
})
