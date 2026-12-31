// SPDX-License-Identifier: Apache-2.0
// The desktop app's larger models (docs/spec/desktop.md, Larger AI models).
import { createHash } from 'node:crypto'
import { beforeEach, expect, it, vi } from 'vitest'

const machine = vi.hoisted(() => ({
  app: 'desktop' as string | undefined,
  gb: 16,
  onnx: {} as { keep?: boolean } | null,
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
  nativeCaps: async () => ({ onnx: machine.onnx }),
}))
vi.mock('../src/folder', () => ({
  modelFolder: () => 'app://gladoffice/cutout/1/',
  modelsSite: () => 'https://site.test/',
}))

const FILE = 'larger/ppocr-v6-det'
const parts = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]
const pieces = parts.map((bytes, i) => ({
  url: `models/new/${FILE}.${i}.onnx`,
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
}))
const at = (i: number) => `https://site.test/${pieces[i]!.url}`

let stored: Map<string, Uint8Array>
let served: Map<string, Uint8Array>
let full: boolean
let asked: string[]
beforeEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
  Object.assign(machine, { app: 'desktop', gb: 16, onnx: { keep: true } })
  stored = new Map()
  served = new Map(parts.map((bytes, i) => [at(i), bytes]))
  full = false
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
    if (url.endsWith('downloads.json')) {
      // one file holds the model's bytes; the build lists the others too
      const { LARGER_MODELS } = await load()
      const files = LARGER_MODELS.ocr.files.map((name) => [
        name,
        name === `${FILE}.onnx` ? pieces : [],
      ])
      return Response.json(Object.fromEntries(files))
    }
    asked.push(url)
    return answer(served.get(url)) ?? new Response(null, { status: 404 })
  })
})
const load = () => import('../src/larger')

it("a larger model is offered in the desktop app only, with the app's own runtime and enough free memory", async () => {
  const { largerState } = await load()
  expect(await largerState('ocr')).toEqual({ state: 'offer', bytes: 5 })
  machine.gb = 1
  expect((await largerState('ocr')).state).toBe('none')
  Object.assign(machine, { gb: 16, onnx: null })
  expect((await largerState('ocr')).state).toBe('none')
  // an older app's runtime, which does not serve a worker on the processor
  machine.onnx = {}
  expect((await largerState('ocr')).state).toBe('none')
  Object.assign(machine, { onnx: { keep: true }, app: undefined })
  expect((await largerState('ocr')).state).toBe('none')
  expect(asked).toEqual([])
})

it('every model of the catalogue is offered from a build that lists its files', async () => {
  const { LARGER_MODELS, largerState } = await load()
  for (const id of ['ocr', 'speech'] as const) {
    const list = Object.fromEntries(LARGER_MODELS[id].files.map((file) => [file, pieces]))
    vi.stubGlobal('fetch', async () => Response.json(list))
    expect((await largerState(id)).state).toBe('offer')
  }
})

it('a download checks and keeps each piece, goes on where it stopped and drops an earlier version', async () => {
  const { downloadLarger, largerState } = await load()
  const old = `https://site.test/models/old/${FILE}.onnx`
  stored.set(old, new Uint8Array(9))
  const cancel = new AbortController()
  await expect(downloadLarger('ocr', () => cancel.abort(), cancel.signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect([...stored.keys()]).toEqual([at(0)])
  served.set(at(1), new Uint8Array([9, 9]))
  await expect(downloadLarger('ocr', () => {})).rejects.toThrow(/does not match/)
  served.set(at(1), parts[1]!)
  const progress: number[][] = []
  await downloadLarger('ocr', (...now) => progress.push(now))
  expect(progress.at(-1)).toEqual([2, 2])
  expect(asked.filter((url) => url === at(0))).toHaveLength(1)
  expect(await largerState('ocr')).toEqual({ state: 'ready', bytes: 5 })
})

it('a download the disk has no room for fails', async () => {
  full = true
  const { downloadLarger } = await load()
  await expect(downloadLarger('ocr', () => {})).rejects.toThrow('could not be stored')
})

it('a removed model is offered again, and other models stay', async () => {
  const { downloadLarger, largerState, removeLarger } = await load()
  const other = 'https://site.test/models/a/nafnet.onnx'
  stored.set(other, new Uint8Array(1))
  await downloadLarger('ocr', () => {})
  await removeLarger('ocr')
  expect([...stored.keys()]).toEqual([other])
  expect((await largerState('ocr')).state).toBe('offer')
})

it('the standard model does the work when the larger one is absent, unfit or fails, and says so once', async () => {
  const { downloadLarger, withLarger } = await load()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const tell = vi.fn()
  const larger = vi.fn(async () => 'larger')
  const run = () => withLarger('ocr', larger, async () => 'standard', tell)
  expect(await run()).toBe('standard')
  expect(tell).not.toHaveBeenCalled()
  await downloadLarger('ocr', () => {})
  machine.gb = 1
  expect(await run()).toBe('standard')
  expect(tell).toHaveBeenCalledOnce()
  machine.gb = 16
  expect(await run()).toBe('larger')
  larger.mockRejectedValue(new Error('out of memory'))
  expect(await run()).toBe('standard')
  larger.mockClear()
  expect(await run()).toBe('standard')
  expect(larger).not.toHaveBeenCalled()
  expect(tell).toHaveBeenCalledOnce()
})
