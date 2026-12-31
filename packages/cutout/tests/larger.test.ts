// SPDX-License-Identifier: Apache-2.0
// The desktop app's larger models (docs/spec/desktop.md, Larger AI models).
import { createHash } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'

const machine = vi.hoisted(() => ({
  app: 'desktop' as string | undefined,
  gb: 16,
  gpu: true,
  onnx: true,
}))
vi.mock('@gladoffice/platform', () => ({
  platform: {
    get app() {
      return machine.app
    },
  },
}))
vi.mock('@gladoffice/platform/native-compute', () => ({
  freeMemoryGb: async () => machine.gb,
  nativeCaps: async () => (machine.onnx ? { onnx: { providers: ['cpu'] } } : {}),
}))
vi.mock('@gladoffice/heavy-files/native-page', () => ({ nativeGpu: async () => machine.gpu }))
vi.mock('@gladoffice/heavy-files/ort', () => ({ hasGpu: async () => false }))
vi.mock('../src/folder', async (original) => ({
  ...(await original<object>()),
  modelFolder: () => 'app://gladoffice/cutout/1/',
  modelsSite: () => 'https://site.test/',
}))

const FILE = 'larger/realesrgan-x4plus_fp16'
const parts = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]
const pieces = parts.map((bytes, i) => ({
  url: `models/new/${FILE}.${i}.onnx`,
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
}))
const at = (i: number) => `https://site.test/${pieces[i]!.url}`

let ocrFiles: readonly string[]
let stored: Map<string, Uint8Array>
let served: Map<string, Uint8Array>
let full: boolean
let asked: string[]
beforeEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
  Object.assign(machine, { app: 'desktop', gb: 16, gpu: true, onnx: true })
  stored = new Map()
  served = new Map(parts.map((bytes, i) => [at(i), bytes]))
  full = false
  ocrFiles = []
  asked = []
  const answer = (bytes?: Uint8Array) =>
    bytes && new Response(new Uint8Array(bytes), { headers: { 'content-type': 'x/y' } })
  const match = async (url: string) => answer(stored.get(url))
  const store = {
    match,
    put: async (url: string, response: Response) => {
      if (full) throw new DOMException('full', 'QuotaExceededError')
      stored.set(url, new Uint8Array(await response.arrayBuffer()))
    },
    keys: async () => [...stored.keys()].map((url) => ({ url })),
    delete: async (url: string) => stored.delete(url),
  }
  vi.stubGlobal('caches', { match, open: async () => store, keys: async () => ['m'] })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    init?.signal?.throwIfAborted()
    if (url.endsWith('downloads.json'))
      return Response.json(
        Object.fromEntries([`${FILE}.onnx`, ...ocrFiles].map((name) => [name, pieces])),
      )
    asked.push(url)
    return answer(served.get(url)) ?? new Response(null, { status: 404 })
  })
})
const load = () => import('../src/larger')

it('a larger model is offered in the desktop app only, with a GPU and enough free memory', async () => {
  const { largerState } = await load()
  expect(await largerState('upscale')).toEqual({ state: 'offer', bytes: 5 })
  machine.gb = 1
  expect((await largerState('upscale')).state).toBe('none')
  Object.assign(machine, { gb: 16, gpu: false })
  expect((await largerState('upscale')).state).toBe('none')
  Object.assign(machine, { gpu: true, app: undefined })
  expect((await largerState('upscale')).state).toBe('none')
  expect(asked).toEqual([])
})

it("a model that needs the app's own runtime is not offered without it", async () => {
  const { LARGER_MODELS, largerState } = await load()
  ocrFiles = LARGER_MODELS.ocr.files
  machine.gpu = false
  expect((await largerState('ocr')).state).toBe('offer')
  machine.onnx = false
  expect((await largerState('ocr')).state).toBe('none')
})

it('a download checks and keeps each piece, goes on where it stopped and drops an earlier version', async () => {
  const { downloadLarger, largerState } = await load()
  const old = `https://site.test/models/old/${FILE}.onnx`
  stored.set(old, new Uint8Array(9))
  const cancel = new AbortController()
  await expect(
    downloadLarger('upscale', () => cancel.abort(), cancel.signal),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect([...stored.keys()]).toEqual([at(0)])
  served.set(at(1), new Uint8Array([9, 9]))
  await expect(downloadLarger('upscale', () => {})).rejects.toThrow(/does not match/)
  served.set(at(1), parts[1]!)
  const progress: number[][] = []
  await downloadLarger('upscale', (...now) => progress.push(now))
  expect(progress.at(-1)).toEqual([2, 2])
  expect(asked.filter((url) => url === at(0))).toHaveLength(1)
  expect(await largerState('upscale')).toEqual({ state: 'ready', bytes: 5 })
})

it('a download the disk has no room for fails', async () => {
  full = true
  const { downloadLarger } = await load()
  await expect(downloadLarger('upscale', () => {})).rejects.toThrow('could not be stored')
})

it('a removed model is offered again, and other models stay', async () => {
  const { downloadLarger, largerState, removeLarger } = await load()
  const other = 'https://site.test/models/a/nafnet.onnx'
  stored.set(other, new Uint8Array(1))
  await downloadLarger('upscale', () => {})
  await removeLarger('upscale')
  expect([...stored.keys()]).toEqual([other])
  expect((await largerState('upscale')).state).toBe('offer')
})

it('the standard model does the work when the larger one is absent, unfit or fails, and says so once', async () => {
  const { downloadLarger, largerState, withLarger } = await load()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const tell = vi.fn()
  const larger = vi.fn(async () => 'larger')
  const run = (signal?: AbortSignal) =>
    withLarger('upscale', larger, async () => 'standard', tell, signal)
  expect(await run()).toBe('standard')
  expect(tell).not.toHaveBeenCalled()
  await downloadLarger('upscale', () => {})
  // from its start and while it stays open, its own memory is not free
  larger.mockImplementationOnce(async () => {
    machine.gb = 1
    expect((await largerState('upscale')).state).toBe('ready')
    return 'larger'
  })
  expect(await run()).toBe('larger')
  expect(await run()).toBe('larger')
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_001)
  expect(await run()).toBe('standard')
  expect(tell).toHaveBeenCalledOnce()
  machine.gb = 16
  // a job cancelled while it runs is no failure
  const cancelled = new AbortController()
  larger.mockImplementationOnce(async () => {
    cancelled.abort()
    throw cancelled.signal.reason
  })
  await expect(run(cancelled.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(await run()).toBe('larger')
  larger.mockRejectedValue(new Error('out of memory'))
  expect(await run()).toBe('standard')
  larger.mockClear()
  expect(await run()).toBe('standard')
  expect(larger).not.toHaveBeenCalled()
  expect(tell).toHaveBeenCalledOnce()
})
