// SPDX-License-Identifier: Apache-2.0
// The desktop app's native tracer (docs/spec/native-compute.md, Trace image): the worker's
// choice and fallback, and the page's side in the client.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Regions } from '../src/regions'

const caps = vi.hoisted(() => ({ value: null as { trace?: boolean } | null }))
const invokeNative = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/platform/native-compute', async (actual) => ({
  ...(await actual<object>()),
  nativeCaps: async () => caps.value,
  invokeNative,
}))

const { nativeFirst } = await import('../src/native')

const map: Regions = {
  width: 2,
  height: 1,
  labels: new Uint32Array([0, 1]),
  color: new Uint8Array([4, 7]),
  scale: 1,
}
const PARAMS = [0, 90, 4, 45, 0, 10, 2]
const bytes = (text: string) => new TextEncoder().encode(text)

beforeEach(() => {
  invokeNative.mockReset()
  caps.value = null
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('nativeFirst', () => {
  it('takes the native text and leaves the WebAssembly alone', async () => {
    const wasm = vi.fn(() => 'wasm')
    const ask = vi.fn(async () => bytes('0 M 0 0 Z\n'))
    expect(await nativeFirst(wasm, ask)(map, PARAMS)).toBe('0 M 0 0 Z\n')
    expect(wasm).not.toHaveBeenCalled()
    expect(ask).toHaveBeenCalledWith(map.labels, { width: 2, height: 1, layers: 2, params: PARAMS })
  })

  it('leaves a cut-out trace to the WebAssembly (no faster natively)', async () => {
    const wasm = vi.fn(() => 'wasm')
    const ask = vi.fn(async () => bytes('native'))
    expect(await nativeFirst(wasm, ask)(map, [1, ...PARAMS.slice(1)])).toBe('wasm')
    expect(ask).not.toHaveBeenCalled()
  })

  it('traces with the WebAssembly when the native tracer fails or answers broken text', async () => {
    const wasm = vi.fn(() => 'wasm')
    expect(await nativeFirst(wasm, async () => Promise.reject(new Error('no')))(map, PARAMS)).toBe(
      'wasm',
    )
    expect(await nativeFirst(wasm, async () => new Uint8Array([0xff]))(map, PARAMS)).toBe('wasm')
    expect(wasm).toHaveBeenCalledTimes(2)
  })

  it('after one native failure the worker’s later traces skip the native copy of the map', async () => {
    const wasm = vi.fn(() => 'wasm')
    const ask = vi.fn(async () => Promise.reject(new Error('refused')))
    const text = nativeFirst(wasm, ask)
    expect(await text(map, PARAMS)).toBe('wasm')
    expect(await text(map, PARAMS)).toBe('wasm')
    expect(ask).toHaveBeenCalledTimes(1)
  })
})

class FakeWorker {
  static last: FakeWorker
  posted: { type: string; [key: string]: unknown }[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror = null
  constructor() {
    FakeWorker.last = this
  }
  postMessage(message: { type: string }) {
    this.posted.push(message)
  }
  terminate() {}
}

describe('TraceClient', () => {
  beforeEach(() => vi.stubGlobal('Worker', FakeWorker))
  afterEach(() => vi.unstubAllGlobals())

  async function client() {
    const { TraceClient } = await import('../src/client')
    return new TraceClient()
  }

  it('turns the native tracer on before the first request when the app has it', async () => {
    caps.value = { trace: true }
    const traced = (await client()).request({ type: 'pixels' })
    await vi.waitFor(() => expect(FakeWorker.last.posted).toHaveLength(2))
    expect(FakeWorker.last.posted.map((m) => m.type)).toEqual(['native', 'pixels'])
    FakeWorker.last.onmessage!({ data: { type: 'pixels', id: 0, rgba: null } })
    await traced
  })

  it('leaves it off in a browser', async () => {
    void (await client()).request({ type: 'pixels' })
    await vi.waitFor(() => expect(FakeWorker.last.posted).toHaveLength(1))
    expect(FakeWorker.last.posted[0]!.type).toBe('pixels')
  })

  it('runs the worker’s native call in the app and answers with the text or why not', async () => {
    caps.value = { trace: true }
    await client()
    const worker = FakeWorker.last
    const labels = new Uint32Array([0, 1])
    const meta = { width: 2, height: 1, layers: 2, params: PARAMS }
    invokeNative.mockResolvedValueOnce(bytes('text'))
    worker.onmessage!({ data: { type: 'native-trace', call: 3, labels, meta } })
    await vi.waitFor(() => expect(worker.posted.some((m) => m.type === 'native-reply')).toBe(true))
    expect(invokeNative).toHaveBeenCalledWith(
      'native_trace_run',
      new Uint8Array(labels.buffer),
      meta,
    )
    expect(worker.posted.find((m) => m.type === 'native-reply')).toEqual({
      type: 'native-reply',
      call: 3,
      text: bytes('text'),
    })
    invokeNative.mockRejectedValueOnce(new Error('refused'))
    worker.onmessage!({ data: { type: 'native-trace', call: 4, labels, meta } })
    await vi.waitFor(() =>
      expect(worker.posted.at(-1)).toEqual({ type: 'native-reply', call: 4, error: 'refused' }),
    )
  })
})
