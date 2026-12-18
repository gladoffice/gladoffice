// SPDX-License-Identifier: Apache-2.0
// docs/spec/native-compute.md, MP3 encoding: the desktop app's native MP3 encoder first, the
// encode Worker's WebAssembly on any failure, in a browser, and at a rate MP3 has not.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { encode } from '../src/encode/save'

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
  onmessageerror = null
  constructor() {
    workers.push(this)
  }
  postMessage() {
    queueMicrotask(() => this.onmessage?.({ data: { bytes: new Uint8Array([7]) } }))
  }
  terminate() {}
}

const sound = () => [new Float32Array([0.5, -0.5]), new Float32Array([0.25, 0])]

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

it('Save As MP3 encodes natively in the desktop app, at the chosen bitrate', async () => {
  invokeNative.mockResolvedValue(new Uint8Array([1, 2]))
  expect(await encode('mp3', sound(), 44100, { kbps: 128 })).toEqual(new Uint8Array([1, 2]))
  expect(workers).toHaveLength(0)
  const [command, pcm, meta] = invokeNative.mock.calls[0]!
  expect(command).toBe('native_mp3_encode')
  expect([...new Float32Array((pcm as Uint8Array).buffer)]).toEqual([0.5, 0.25, -0.5, 0])
  expect(meta).toEqual({ rate: 44100, kbps: 128, channels: 2 })
})

it('Save into a mono 22.05 kHz MP3 encodes natively as one channel at its own rate', async () => {
  invokeNative.mockResolvedValue(new Uint8Array([1, 2]))
  const memo = [new Float32Array([0.5, -0.5])]
  expect(await encode('mp3', memo, 22050, { kbps: 64, inPlace: true })).toEqual(
    new Uint8Array([1, 2]),
  )
  const [, pcm, meta] = invokeNative.mock.calls[0]!
  expect([...new Float32Array((pcm as Uint8Array).buffer)]).toEqual([0.5, -0.5])
  expect(meta).toEqual({ rate: 22050, kbps: 64, channels: 1 })
})

it('a failed native encode runs the Worker’s WebAssembly encoder instead', async () => {
  invokeNative.mockRejectedValue(new Error('refused'))
  expect(await encode('mp3', sound(), 48000)).toEqual(new Uint8Array([7]))
  expect(workers).toHaveLength(1)
})

it('the browser, another format and a rate MP3 has not keep the Worker', async () => {
  caps.value = null
  expect(await encode('mp3', sound(), 44100)).toEqual(new Uint8Array([7]))
  caps.value = { mp3: true }
  expect(await encode('flac', sound(), 44100)).toEqual(new Uint8Array([7]))
  expect(await encode('mp3', sound(), 22050)).toEqual(new Uint8Array([7]))
  expect(invokeNative).not.toHaveBeenCalled()
  expect(workers).toHaveLength(3)
})

it('a Cancel during the native encode ends the save at once, without the Worker', async () => {
  const cancel = new AbortController()
  invokeNative.mockReturnValue(new Promise(() => {}))
  const saving = encode('mp3', sound(), 44100, { signal: cancel.signal })
  await vi.waitFor(() => expect(invokeNative).toHaveBeenCalled())
  cancel.abort()
  await expect(saving).rejects.toThrow()
  expect(workers).toHaveLength(0)
})
