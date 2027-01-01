// SPDX-License-Identifier: Apache-2.0
// The browser client's first use (docs/spec/stt.md, 3): what is still to download, on the web
// and in the apps, which download the models from our site too.
import { afterEach, expect, it, vi } from 'vitest'
import { listedName, neededFiles } from '../src/model'

const inApp = vi.hoisted(() => ({ value: false }))
const larger = vi.hoisted(() => ({ state: 'none', bytes: 70 }))
vi.mock('@gladoffice/cutout/larger', () => ({ largerState: async () => ({ ...larger }) }))
const serve = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/heavy-files/native-page', () => ({ serveNativeOnnx: serve }))
vi.mock('@gladoffice/heavy-files/in-app', () => ({ filesInApp: () => inApp.value }))

const RUNTIME = 'ort-wasm-simd-threaded.wasm'
const page = 'https://gladoffice.test/'
const list = Object.fromEntries(
  neededFiles('base').map((name, i) => [
    listedName('base', name),
    [{ url: `models/${i}/${listedName('base', name)}`, size: 10, sha256: '' }],
  ]),
)

async function client(stored: string[], downloads: object = list, inside = false) {
  inApp.value = inside
  vi.resetModules()
  vi.stubGlobal('document', { baseURI: page })
  vi.stubGlobal('caches', {
    match: async (url: string) => (stored.includes(url) ? new Response() : undefined),
  })
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url.endsWith('downloads.json') ? downloads : { [RUNTIME]: [3] }),
  )
  return (await import('../src/client')).transcriber
}
const models = Object.values(list).map(([piece]) => page + piece!.url)
const runtime = `${page}ort/dev/${RUNTIME}`

afterEach(() => vi.unstubAllGlobals())

it('the first use reports what is still to download until every piece is stored', async () => {
  expect(await (await client([])).availability()).toEqual({ state: 'download', bytes: 53 })
  const some = await client([...models.slice(1), runtime])
  expect(await some.availability()).toEqual({ state: 'download', bytes: 10 })
  const all = await client([...models, runtime])
  expect(await all.availability()).toEqual({ state: 'ready', bytes: 50 })
})

it('in the apps the models download from our site and the runtime is there', async () => {
  const inside = await client([], list, true)
  expect(await inside.availability()).toEqual({ state: 'download', bytes: 50 })
  expect(await (await client(models, list, true)).availability()).toMatchObject({ state: 'ready' })
})

it('a build that lists no model says so, and a list that cannot be fetched rejects', async () => {
  expect(await (await client([], {})).availability()).toEqual({ state: 'missing' })
  expect(await (await client([])).availability('small')).toEqual({ state: 'missing' })
  const offline = await client([])
  vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')))
  await expect(offline.availability()).rejects.toThrow('Failed to fetch')
})

it('a worker whose runtime failed is replaced once a Cancel ends its last request', async () => {
  const workers: { stopped: boolean; onmessage: (event: unknown) => void }[] = []
  vi.stubGlobal(
    'Worker',
    class {
      stopped = false
      onmessage: (event: unknown) => void = () => {}
      constructor() {
        workers.push(this)
      }
      postMessage() {}
      terminate() {
        this.stopped = true
      }
    },
  )
  const transcriber = await client([])
  const cancel = new AbortController()
  const ask = (signal?: AbortSignal) =>
    transcriber.transcribe({ audio: new Float32Array(1) }, { signal })
  const [first, second] = [ask(), ask(cancel.signal)]
  workers[0]!.onmessage({ data: { type: 'error', id: 1, message: 'memory access out of bounds' } })
  await expect(first).rejects.toThrow('memory access')
  expect(workers[0]!.stopped).toBe(false)
  cancel.abort()
  await expect(second).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers[0]!.stopped).toBe(true)
  void ask()
  expect(workers).toHaveLength(2)
})

it('a worker whose runtime failed is replaced for the next request', async () => {
  const workers: { sent: { id?: number }[]; stopped: boolean }[] = []
  vi.stubGlobal(
    'Worker',
    class {
      sent: { id?: number }[] = []
      stopped = false
      onmessage: (event: unknown) => void = () => {}
      constructor() {
        workers.push(this)
      }
      postMessage(message: { id?: number }) {
        this.sent.push(message)
        const id = message.id
        const failure = workers.length === 1 ? 'memory access out of bounds' : 'AbortError'
        queueMicrotask(() => this.onmessage({ data: { type: 'error', id, message: failure } }))
      }
      terminate() {
        this.stopped = true
      }
    },
  )
  const transcriber = await client([])
  const ask = () => transcriber.transcribe({ audio: new Float32Array(1) })
  await expect(ask()).rejects.toThrow('memory access')
  await expect(ask()).rejects.toMatchObject({ name: 'AbortError' })
  // a Cancel keeps its worker, with the models open
  await expect(ask()).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers.map((w) => [w.stopped, w.sent.length])).toEqual([
    [true, 1],
    [false, 2],
  ])
})

it('the larger model can be chosen once it is downloaded', async () => {
  const transcriber = await client([])
  const state = async (now: string) => {
    larger.state = now
    return transcriber.availability('turbo')
  }
  expect(await state('none')).toEqual({ state: 'missing' })
  expect(await state('offer')).toEqual({ state: 'missing' })
  expect(await state('ready')).toEqual({ state: 'ready', bytes: 70 })
  // without the memory now, choosing it says so once and a smaller one does the work
  expect(await state('unfit')).toEqual({ state: 'ready', bytes: 70, unfit: true })
})

it('the larger model gets the app’s runtime, and leaves memory when nothing is transcribed for a while', async () => {
  vi.useFakeTimers()
  const workers: { stopped: boolean; onmessage: (event: unknown) => void }[] = []
  const sent = vi.fn()
  vi.stubGlobal(
    'Worker',
    class {
      stopped = false
      onmessage: (event: unknown) => void = () => {}
      constructor() {
        workers.push(this)
      }
      postMessage(message: unknown) {
        sent(message)
      }
      terminate() {
        this.stopped = true
      }
    },
  )
  const transcriber = await client([])
  const posted = (id: number) => vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(id))
  const ask = (model: 'base' | 'turbo') =>
    transcriber.transcribe({ audio: new Float32Array(1), model })
  const answer = (id: number) => {
    const progress = { stage: 'transcribe', done: 0.1 }
    workers[0]!.onmessage({ data: { type: 'progress', id, progress } })
    workers[0]!.onmessage({ data: { type: 'result', id, transcript: {} } })
  }
  const small = ask('base')
  answer(1)
  await small
  expect(serve).not.toHaveBeenCalled()
  vi.advanceTimersByTime(120_000)
  expect(workers[0]!.stopped).toBe(false)

  larger.state = 'unfit'
  const refused = ask('turbo')
  await posted(2)
  expect(sent.mock.lastCall![0]).toMatchObject({ unfit: true })
  answer(2)
  await refused
  expect(serve).not.toHaveBeenCalled()

  larger.state = 'ready'
  const first = ask('turbo')
  await posted(3)
  answer(3)
  await first
  expect(sent.mock.lastCall![0]).not.toHaveProperty('unfit')
  expect(serve).toHaveBeenCalledExactlyOnceWith(workers[0], { cpu: true })
  vi.advanceTimersByTime(100_000)
  // the running model's own memory is no longer free
  larger.state = 'unfit'
  const second = ask('turbo')
  await posted(4)
  expect(sent.mock.lastCall![0]).not.toHaveProperty('unfit')
  vi.advanceTimersByTime(1_000_000)
  expect(workers[0]!.stopped).toBe(false)
  answer(4)
  await second
  expect(serve).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(150_000)
  expect(workers[0]!.stopped).toBe(true)

  // one that failed is not tried again in this visit, nor offered, while its worker still runs too
  larger.state = 'ready'
  const third = ask('turbo')
  await posted(5)
  const answered = { language: 'en', duration: 0, segments: [], instead: 'base' }
  workers[1]!.onmessage({ data: { type: 'result', id: 5, transcript: answered } })
  await third
  expect(await transcriber.availability('turbo')).toEqual({ state: 'missing' })
  void ask('turbo')
  await posted(6)
  expect(sent.mock.lastCall![0]).toMatchObject({ unfit: true })
  expect(workers).toHaveLength(2)
  vi.useRealTimers()
})

it('a larger model cancelled while it opens still needs the memory the next time', async () => {
  serve.mockClear()
  larger.state = 'ready'
  const sent = vi.fn()
  vi.stubGlobal(
    'Worker',
    class {
      postMessage(message: unknown) {
        sent(message)
      }
      terminate() {}
    },
  )
  const transcriber = await client([])
  const cancel = new AbortController()
  const ask = (signal?: AbortSignal) =>
    transcriber.transcribe({ audio: new Float32Array(1), model: 'turbo' }, { signal })
  const first = ask(cancel.signal)
  await vi.waitFor(() => expect(serve).toHaveBeenCalledOnce())
  cancel.abort()
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  larger.state = 'unfit'
  expect(await transcriber.availability('turbo')).toMatchObject({ unfit: true })
  void ask()
  await vi.waitFor(() =>
    expect(sent.mock.lastCall![0]).toMatchObject({ type: 'transcribe', unfit: true }),
  )
})

it('a larger model that fails with no smaller one on the device is not offered again', async () => {
  larger.state = 'ready'
  vi.stubGlobal(
    'Worker',
    class {
      onmessage: (event: unknown) => void = () => {}
      postMessage({ id }: { id: number }) {
        queueMicrotask(() => this.onmessage({ data: { type: 'error', id, message: 'no memory' } }))
      }
      terminate() {}
    },
  )
  const transcriber = await client([])
  const ask = transcriber.transcribe({ audio: new Float32Array(1), model: 'turbo' })
  await expect(ask).rejects.toThrow('no memory')
  expect(await transcriber.availability('turbo')).toEqual({ state: 'missing' })
})
