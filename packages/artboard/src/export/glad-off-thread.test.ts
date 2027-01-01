// SPDX-License-Identifier: Apache-2.0
import { createHash, randomBytes } from 'node:crypto'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { packPackage, unpackPackage } from '@gladoffice/platform/package-folder'
import {
  serveTimedWorker,
  type ServeHandle,
  type WorkerLike,
  type WorkerScope,
} from '@gladoffice/platform/timed-worker'
import type { CanvasElement } from '../types'
import { createDocument, createImage, createPage } from '../utils/factory'
import { GLADOFFICE_MIME } from './formats'
import { newNotes, type GladReadNotes } from './glad-files'

const picture =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const media = new TextEncoder().encode('future format')
const path = `media/${createHash('sha256').update(media).digest('hex').slice(0, 16)}.future`
const box = { x: 10, y: 20, width: 100, height: 50 }
const unknown = { ...box, id: 'future', type: 'future-element', details: { media: path } }
const twoMiB = 2 * 1024 * 1024

function futureFile(large = false) {
  const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
  const entries = new Map([
    ['mimetype', new TextEncoder().encode(GLADOFFICE_MIME)],
    [
      'document.json',
      encode({ schema: 6, minor: 2, name: 'Future', width: 100, height: 100, pages: ['p'] }),
    ],
    [
      'pages/p.json',
      encode({
        id: 'p',
        pauses: [1200],
        elements: [
          { ...box, id: 'g', type: 'group', children: [unknown] },
          { ...box, id: 't', type: 'text', text: 'Hello', fontSize: 'huge' },
        ],
      }),
    ],
    [path, media],
  ])
  if (large) entries.set('media/padding.png', new Uint8Array(twoMiB))
  return packPackage(entries)
}

function stateProxy<T>(value: T): T {
  if (!value || typeof value !== 'object') return value
  return new Proxy(value, {
    get: (target, key, receiver) => stateProxy(Reflect.get(target, key, receiver)),
  })
}

/** Use the worker protocol and clone on both sides of the boundary. */
function page(handle: ServeHandle<never, unknown>) {
  const started = vi.fn<(worker: WorkerLike) => void>()
  const posted = vi.fn()
  const transferred = vi.fn()
  vi.stubGlobal('document', {})
  vi.stubGlobal(
    'Worker',
    class implements WorkerLike {
      onmessage: ((event: MessageEvent) => void) | null = null
      onerror: ((event: ErrorEvent) => void) | null = null
      private readonly scope: WorkerScope = {
        onmessage: null,
        postMessage: (data, transfer) => {
          const copy = structuredClone(data, { transfer })
          if (transfer?.length) transferred(transfer)
          queueMicrotask(() => this.onmessage?.({ data: copy } as MessageEvent))
        },
      }
      constructor() {
        started(this)
        serveTimedWorker(handle, this.scope)
      }
      postMessage(data: unknown, transfer?: Transferable[]) {
        const copy = structuredClone(data, { transfer })
        posted(copy)
        queueMicrotask(() => this.scope.onmessage?.({ data: copy } as MessageEvent))
      }
      terminate() {
        this.scope.onmessage = null
      }
    },
  )
  return { started, posted, transferred }
}

async function gladJob() {
  const { createGladJob } = await import('./glad-jobs')
  return createGladJob()
}

beforeEach(() => vi.resetModules())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('warmGladWorker starts the .glad worker the next read or write uses', async () => {
  const { warmGladWorker } = await import('./glad-worker')
  const { readGlad } = await import('./glad-package')
  const { started, posted } = page(await gladJob())
  const bytes = futureFile(true)
  vi.useFakeTimers()
  try {
    warmGladWorker()
    warmGladWorker()
    expect(started).toHaveBeenCalledOnce()
    expect(posted).not.toHaveBeenCalled()
    await Promise.resolve() // the worker's ready message arrives before the read

    const opened = readGlad(bytes, { ignored: [] })
    expect(vi.getTimerCount()).toBe(0)
    await expect(opened).resolves.toMatchObject({ name: 'Future' })
    expect(started).toHaveBeenCalledOnce()
    expect(posted).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})

it('a .glad worker that fails during warm-up is replaced on the next read', async () => {
  const { warmGladWorker } = await import('./glad-worker')
  const { readGlad } = await import('./glad-package')
  const { started, posted } = page(await gladJob())
  warmGladWorker()
  const [warmed] = started.mock.calls[0]!
  const terminate = vi.spyOn(warmed, 'terminate')
  warmed.onerror?.(new Event('error', { cancelable: true }) as ErrorEvent)
  expect(terminate).toHaveBeenCalledOnce()

  await expect(readGlad(futureFile(true), { ignored: [] })).resolves.toMatchObject({
    name: 'Future',
  })
  expect(started).toHaveBeenCalledTimes(2)
  expect(posted).toHaveBeenCalledOnce()
})

it('writeGlad in a worker writes the bytes the page wrote', async () => {
  const { writeGlad } = await import('./glad-package')
  const { opaqueElement } = await import('./glad-unknown')
  const doc = createDocument({ name: 'Future', width: 100, height: 100 })
  doc.pages[0]!.elements = [
    createImage({ src: picture }),
    {
      ...unknown,
      [opaqueElement]: {
        original: unknown,
        media: { [path]: Buffer.from(media).toString('base64') },
      },
    } as unknown as CanvasElement,
  ]
  const expected = await writeGlad(doc)
  expect(unpackPackage(expected).get(path)).toEqual(media)
  const { transferred } = page(await gladJob())
  const cache = new Map()
  const digest = vi.spyOn(crypto.subtle, 'digest')
  const proxied = stateProxy(doc)
  expect(await writeGlad(proxied, cache)).toEqual(expected)
  expect(digest).toHaveBeenCalledTimes(1)
  expect(transferred).toHaveBeenCalledTimes(1)
  expect(transferred.mock.calls[0]![0][0].byteLength).toBe(0)
  digest.mockClear()

  expect(await writeGlad(proxied, cache)).toEqual(expected)
  expect(digest).not.toHaveBeenCalled()
  expect(cache.size).toBe(0)
  expect(await writeGlad(proxied, new Map())).toEqual(expected)
  expect(digest).toHaveBeenCalledTimes(1)
})

it('a picture on many pages goes to the .glad worker and back once', async () => {
  const { readGlad, writeGlad } = await import('./glad-package')
  // the same picture, over the size a worker reads (bytes after the PNG's end)
  const bytes = Buffer.concat([Buffer.from(picture.split(',')[1]!, 'base64'), randomBytes(twoMiB)])
  const src = `data:image/png;base64,${bytes.toString('base64')}`
  const doc = createDocument({ name: 'Backdrops', width: 100, height: 100 })
  doc.pages = [1, 2, 3].map(() => ({ ...createPage(), elements: [createImage({ src })] }))
  const expected = await writeGlad(doc)
  const clone = vi.spyOn(globalThis, 'structuredClone')
  page(await gladJob())
  expect(await writeGlad(doc)).toEqual(expected)
  const opened = await readGlad(expected)
  expect(opened.pages.map((p) => (p.elements[0] as { src: string }).src === src)).toEqual([
    true,
    true,
    true,
  ])
  const text = JSON.stringify(
    clone.mock.calls.map(([message]) => message),
    (_key, value) =>
      typeof value === 'string' || Array.isArray(value) || value?.constructor === Object
        ? value
        : undefined,
  )
  expect(clone.mock.calls.length).toBeGreaterThan(3)
  expect(text).not.toContain(src.slice(0, 2000))
})

it('readGlad in a worker keeps unknown elements and the notes', async () => {
  const { readGlad, writeGlad } = await import('./glad-package')
  const bytes = futureFile(true)
  const expectedNotes = { ignored: [], resets: [] }
  const expected = await readGlad(bytes, expectedNotes)
  const { posted } = page(await gladJob())
  const ignored = ['already reported']
  const notes: GladReadNotes = { ignored }

  const opened = await readGlad(bytes, notes)
  expect(opened).toEqual(expected)
  expect(notes).toEqual({
    newer: { schema: 6, minor: 2 },
    ignored: ['already reported', 'pages/p.json: pauses'],
  })
  expect(notes.ignored).toBe(ignored)
  expect(posted.mock.calls[0]![0].request.notes.resets).toBeUndefined()
  const resets: string[] = []
  const fullNotes = { ignored: [], resets }
  expect(await readGlad(bytes, fullNotes)).toEqual(expected)
  expect(fullNotes).toEqual(expectedNotes)
  expect(fullNotes.resets).toBe(resets)
  expect(resets).toContain('pages/p.json: elements[1].fontSize: "huge" was reset to 24')
  expect(Buffer.compare(bytes, futureFile(true))).toBe(0)

  const saved = unpackPackage(await writeGlad(opened))
  expect(saved.get(path)).toEqual(media)
  const pageJson = JSON.parse(new TextDecoder().decode(saved.get('pages/p.json')))
  expect(pageJson.elements[0].children[0]).toEqual(unknown)
})

it('a worker error keeps its message', async () => {
  const { readGlad, writeGlad } = await import('./glad-package')
  const job = await gladJob()
  page((request, call) => {
    if ((request as { op: string }).op === 'write') throw new RangeError('The design is too large')
    return job(request, call)
  })
  await expect(readGlad(new Uint8Array(twoMiB))).rejects.toMatchObject({
    name: 'Error',
    message: 'Not a valid .glad design file: not a GladOffice package',
  })
  await expect(
    writeGlad(createDocument({ name: 'Design', width: 100, height: 100 })),
  ).rejects.toMatchObject({ name: 'RangeError', message: 'The design is too large' })
})

it('writeGlad on the page only posts to the worker', async () => {
  const { writeGlad } = await import('./glad-package')
  const doc = createDocument({ name: 'Design', width: 100, height: 100 })
  doc.pages[0]!.elements = [createImage({ src: picture })]
  const digest = vi.spyOn(crypto.subtle, 'digest')
  const reply = new Uint8Array([42])
  const { posted } = page(() => ({ bytes: reply, resets: ['name: was reset'] }))

  const notes = newNotes()
  expect(await writeGlad(doc, undefined, notes)).toEqual(reply)
  expect(notes.resets).toEqual(['name: was reset'])
  expect(posted).toHaveBeenCalledExactlyOnceWith({
    id: expect.any(Number),
    request: expect.objectContaining({ op: 'write' }),
  })
  expect(digest).not.toHaveBeenCalled()
})

it('readGlad on the page only posts to the worker', async () => {
  const { readGlad } = await import('./glad-package')
  const doc = createDocument({ name: 'Design', width: 100, height: 100 })
  const bytes = new Uint8Array(twoMiB)
  const { posted } = page(() => ({ doc: { doc, opaque: [] } }))

  expect(await readGlad(bytes)).toEqual(doc)
  expect(posted).toHaveBeenCalledExactlyOnceWith({
    id: expect.any(Number),
    request: expect.objectContaining({ op: 'read', bytes: expect.any(Uint8Array) }),
  })
  expect(Buffer.compare(posted.mock.calls[0]![0].request.bytes, bytes)).toBe(0)
})

it('a .glad file under 2 MiB is read on the page', async () => {
  const { readGlad } = await import('./glad-package')
  const { started } = page(await gladJob())
  const notes: GladReadNotes = { ignored: [] }
  const doc = await readGlad(futureFile(), notes)
  expect(doc.name).toBe('Future')
  expect(notes.ignored).toEqual(['pages/p.json: pauses'])
  expect(started).not.toHaveBeenCalled()
})

it('a .glad read with a prepare hook runs inline on a page', async () => {
  const { readGlad } = await import('./glad-package')
  const { posted } = page(() => {
    throw new Error('prepare must run inline')
  })
  const prepare = vi.fn((entries: ReturnType<typeof unpackPackage>) => {
    const root = JSON.parse(new TextDecoder().decode(entries.get('document.json')))
    entries.set(
      'document.json',
      new TextEncoder().encode(JSON.stringify({ ...root, name: 'Prepared' })),
    )
  })

  const doc = await readGlad(futureFile(true), { ignored: [] }, prepare)
  expect(doc.name).toBe('Prepared')
  expect(prepare).toHaveBeenCalledOnce()
  expect(posted).not.toHaveBeenCalled()
})

it('a worker that cannot start uses the caller’s media cache', async () => {
  const { writeGlad } = await import('./glad-package')
  vi.stubGlobal('document', {})
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        throw new Error('Worker unavailable')
      }
    },
  )
  const doc = createDocument({ name: 'Photos', width: 100, height: 100 })
  doc.pages[0]!.elements = [createImage({ src: picture })]
  const cache = new Map()
  const digest = vi.spyOn(crypto.subtle, 'digest')

  const first = await writeGlad(doc, cache)
  expect(cache.size).toBe(1)
  expect(await writeGlad(doc, cache)).toEqual(first)
  expect(digest).toHaveBeenCalledTimes(1)
})

/** a deck PowerPoint offers to repair: two shapes of a slide with one id */
function deckToRepair() {
  const text = (value: string) => strToU8(value)
  return zipSync(
    {
      '[Content_Types].xml': text(
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="webp" ContentType="image/webp"/></Types>',
      ),
      'ppt/presentation.xml': text('<p:presentation/>'),
      'ppt/slides/slide1.xml': text(
        '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="A"/></p:nvSpPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="2" name="B"/></p:nvSpPr></p:sp></p:spTree></p:cSld></p:sld>',
      ),
      'ppt/media/image1.png': new Uint8Array(5000).fill(7),
    },
    { mtime: new Date(2026, 0, 2) },
  )
}

it("an export's zip and the Office repair run in the .glad worker, byte for byte as on the page", async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const { repairOffPage, zipOffPage } = await import('./glad-package')
    const { repairPackage } = await import('@gladoffice/ooxml-repair')
    const { posted } = page(await gladJob())
    const files = {
      '01-home.svg': strToU8('<svg/>'.repeat(9000)),
      'a/b.bin': Uint8Array.from({ length: 70_000 }, (_, i) => (i * i) % 251),
    }
    const zip = await zipOffPage(files)
    expect(zip.type).toBe('application/zip')
    expect(new Uint8Array(await zip.arrayBuffer())).toEqual(zipSync(files))
    // the page keeps its own bytes: a font or a picture is used again by the next export
    expect(files['a/b.bin']).toHaveLength(70_000)

    const deck = deckToRepair()
    const repaired = await repairOffPage(deck)
    expect(repaired).toEqual(await repairPackage(deck, 'pptx'))
    expect(repaired).not.toEqual(deck)
    expect(posted.mock.calls.map(([call]) => call.request.op)).toEqual(['zip', 'repair'])
  } finally {
    vi.useRealTimers()
  }
})

it('an export whose worker stops is refused, one whose worker cannot load is made on the page', async () => {
  const { zipOffPage } = await import('./glad-package')
  const { started } = page(() => new Promise(() => {}))
  const stopped = zipOffPage({ 'a.txt': strToU8('a') })
  await Promise.resolve()
  await Promise.resolve()
  started.mock.calls[0]![0].onerror!({ preventDefault() {} } as ErrorEvent)
  await expect(stopped).rejects.toThrow('The worker stopped before it finished.')

  vi.stubGlobal(
    'Worker',
    class {
      onerror: ((event: ErrorEvent) => void) | null = null
      postMessage() {
        this.onerror?.({ preventDefault() {} } as ErrorEvent)
      }
      terminate() {}
    },
  )
  const made = await zipOffPage({ 'a.txt': strToU8('a') })
  expect(unzipSync(new Uint8Array(await made.arrayBuffer()))).toEqual({ 'a.txt': strToU8('a') })
})
