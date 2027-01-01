// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import {
  serveTimedWorker,
  type WorkerLike,
  type WorkerScope,
} from '@gladoffice/platform/timed-worker'
import { MAX_XML_PART_BYTES, PartTooLargeError } from '@gladoffice/platform/zip-parts'
import { runImportJob, type ImportRequest } from '../src/import-jobs'
import {
  createDocument,
  createImage,
  createPage,
  type ArtboardDocument,
  type CanvasElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'
import { importPptxOffThread, warmPptxImport } from '../src/open'

class ImportWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null
  onerror: WorkerLike['onerror'] = null
  private terminated = false
  private readonly scope: WorkerScope = {
    onmessage: null,
    postMessage: (data, transfer = []) => {
      const copy = structuredClone(data, { transfer })
      queueMicrotask(() => {
        if (!this.terminated) this.onmessage?.({ data: copy } as MessageEvent)
      })
    },
  }

  constructor() {
    serveTimedWorker(runImportJob, this.scope)
  }

  postMessage(data: unknown, transfer: Transferable[] = []) {
    const copy = structuredClone(data, { transfer })
    queueMicrotask(() => {
      if (!this.terminated) this.scope.onmessage?.({ data: copy } as MessageEvent)
    })
  }

  terminate() {
    this.terminated = true
  }
}

const png = 'data:image/png;base64,iVBORw0KGgo='
const { tiffInWorker, tiffOnPage } = vi.hoisted(() => ({
  tiffInWorker: vi.fn<() => Promise<string | null>>(),
  tiffOnPage: vi.fn<() => string | null>(),
}))
vi.mock('@gladoffice/docx-engine/tiff', () => ({
  tiffToDataUrlAsync: tiffInWorker,
  tiffToDataUrl: tiffOnPage,
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  tiffInWorker.mockReset()
  tiffOnPage.mockReset()
})

function fixture(path: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(path, import.meta.url)))
}

const twoMiB = 2 * 1024 * 1024
function largeDeck(path: string): Uint8Array {
  return zipSync({
    ...unzipSync(fixture(path)),
    'ppt/media/padding.bin': [new Uint8Array(twoMiB), { level: 0 }],
  })
}

// Keep ID references in the equality check, including the keys used for saving.
function repeatableDocument() {
  vi.spyOn(Date, 'now').mockReturnValue(1_790_000_000_000)
  let id = 0
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((values) => {
    const bytes = values as Uint8Array
    let n = ++id
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = n % 62
      n = Math.floor(n / 62)
    }
    return values
  })
  return () => {
    id = 0
  }
}

it("the PowerPoint import in a worker gives the page's deck", async () => {
  vi.stubGlobal('Worker', ImportWorker)
  vi.stubGlobal('document', {})
  const restartIds = repeatableDocument()
  for (const path of [
    '../../../fixtures/slides/07-images-crop-rotate-mask.pptx',
    '../../../fixtures/slides/10-notes-sections-links.pptx',
  ]) {
    const bytes = largeDeck(path)
    const progress = vi.fn()
    const inline = await importPptx(bytes, { name: 'Opening', progress })
    restartIds()
    const workerProgress = vi.fn()
    const imported = await importPptxOffThread(bytes, { name: 'Opening', progress: workerProgress })
    expect(imported).toEqual(inline)
    expect(workerProgress.mock.calls).toEqual(progress.mock.calls)
    restartIds()
  }
})

it('a picture on many slides comes from the import worker once', async () => {
  const src = `data:image/png;base64,${Buffer.from(new Uint8Array(3000).fill(7)).toString('base64')}`
  const picture = (id: string) =>
    ({ ...createImage({ src, width: 100, height: 100 }), id }) as CanvasElement
  const deck = createDocument({ width: 1920, height: 1080 })
  deck.pages = ['a', 'b', 'c'].map((id) => ({ ...createPage(), elements: [picture(id)] }))
  const { bytes } = await exportPptx(deck)
  const clone = vi.spyOn(globalThis, 'structuredClone')
  vi.stubGlobal('Worker', ImportWorker)
  vi.stubGlobal('document', {})
  const { doc } = await importPptxOffThread(bytes)
  const pictures = doc.pages.flatMap((p) => p.elements.map((e) => (e as { src: string }).src))
  expect(pictures).toEqual([src, src, src])
  const replies = clone.mock.calls.map(
    ([message]) => (message as { value?: { imported?: { doc: ArtboardDocument } } }).value,
  )
  const sent = replies.find((value) => value?.imported)!.imported!.doc
  const objects = sent.pages.map((p) => (p.elements[0] as { src: unknown }).src)
  expect(typeof objects[0]).toBe('object')
  expect(new Set(objects).size).toBe(1)
})

it('the PowerPoint import on the page only posts to the worker', async () => {
  const postMessage = vi.spyOn(ImportWorker.prototype, 'postMessage')
  vi.stubGlobal('Worker', ImportWorker)
  vi.stubGlobal('document', {})
  const bytes = fixture('./fixtures/time-field.pptx')
  const copy = bytes.slice()
  const ids = vi.spyOn(crypto, 'getRandomValues')
  const promise = importPptxOffThread(bytes, { name: 'Time field' })
  expect(postMessage).toHaveBeenCalledOnce()
  const [message, transfer] = postMessage.mock.calls[0]!
  const { id, request } = message as { id: number; request: ImportRequest }
  expect(id).toBe(1)
  expect(request.name).toBe('Time field')
  expect(request.bytes).toBe(bytes)
  expect(transfer).toEqual([])
  expect(ids).not.toHaveBeenCalled()
  expect((await promise).doc.name).toBe('Time field')
  // Compare the binary directly so Vitest does not expand every byte into an object entry.
  expect(Buffer.compare(bytes, copy)).toBe(0)
})

it('without a worker the import runs on the page, with progress and cancel', async () => {
  const progress = vi.fn()
  const bytes = fixture('./fixtures/group-tiff.pptx')
  const { doc } = await importPptxOffThread(bytes, { name: 'Pictures', progress })
  expect(doc.name).toBe('Pictures')
  expect(doc.pages).toHaveLength(1)
  expect(progress).toHaveBeenCalledWith(1, 1)

  const controller = new AbortController()
  const reason = new Error('Opening cancelled')
  await expect(
    importPptxOffThread(bytes, {
      progress: () => controller.abort(reason),
      signal: controller.signal,
    }),
  ).rejects.toBe(reason)
})

it('warmPptxImport starts the worker the next import uses', async () => {
  const started = vi.fn()
  const postMessage = vi.spyOn(ImportWorker.prototype, 'postMessage')
  const terminate = vi.spyOn(ImportWorker.prototype, 'terminate')
  vi.stubGlobal('document', {})
  vi.stubGlobal(
    'Worker',
    class extends ImportWorker {
      constructor() {
        super()
        started(this)
      }
    },
  )
  warmPptxImport()
  expect(started).toHaveBeenCalledOnce()
  expect(postMessage).not.toHaveBeenCalled()

  const bytes = largeDeck('./fixtures/group-tiff.pptx')
  expect((await importPptxOffThread(bytes, { name: 'First' })).doc.name).toBe('First')
  expect(postMessage.mock.contexts[0]).toBe(started.mock.calls[0]![0])
  expect(started).toHaveBeenCalledOnce()
  expect(terminate).toHaveBeenCalledOnce()

  expect((await importPptxOffThread(bytes, { name: 'Second' })).doc.name).toBe('Second')
  expect(started).toHaveBeenCalledTimes(2)
  expect(terminate).toHaveBeenCalledTimes(2)
})

it('draws deferred TIFF pictures on the page and preserves the report if a picture fails', async () => {
  vi.stubGlobal('Worker', ImportWorker)
  vi.stubGlobal('document', {})
  tiffInWorker.mockResolvedValue(null)
  const restartIds = repeatableDocument()
  const bytes = largeDeck('./fixtures/group-tiff.pptx')
  for (const raster of [png, null]) {
    tiffOnPage.mockReturnValue(raster)
    const inline = await importPptx(bytes, { rasterize: async () => raster })
    restartIds()
    expect(await importPptxOffThread(bytes)).toEqual(inline)
    restartIds()
  }
  expect(tiffInWorker).toHaveBeenCalled()
  expect(tiffOnPage).toHaveBeenCalled()
})

it('a picture file used three times is sent and drawn once, and each use that fails is reported', async () => {
  vi.stubGlobal('Worker', ImportWorker)
  vi.stubGlobal('document', {})
  const parts = unzipSync(fixture('./fixtures/group-tiff.pptx'))
  const slide = 'ppt/slides/slide1.xml'
  parts[slide] = strToU8(strFromU8(parts[slide]!).replace(/<p:pic>.*?<\/p:pic>/s, '$&$&$&'))
  const bytes = zipSync(parts)
  tiffInWorker.mockResolvedValue(null)
  const restartIds = repeatableDocument()
  for (const raster of [png, null]) {
    tiffInWorker.mockClear()
    tiffOnPage.mockClear()
    tiffOnPage.mockReturnValue(raster)
    const inline = await importPptx(bytes, { rasterize: async () => raster })
    restartIds()
    const clone = vi.spyOn(globalThis, 'structuredClone')
    expect(await importPptxOffThread(bytes)).toEqual(inline)
    restartIds()
    const sent = clone.mock.calls
      .map(([m]) => (m as { value?: { deferred?: { bytes: unknown }[] } }).value?.deferred)
      .find(Boolean)!
    clone.mockRestore()
    expect(sent).toHaveLength(3)
    expect(new Set(sent.map((picture) => picture.bytes)).size).toBe(1)
    expect(tiffInWorker).toHaveBeenCalledOnce()
    expect(tiffOnPage).toHaveBeenCalledOnce()
  }
})

it('a TIFF drawn by the worker needs no page rasterization', async () => {
  vi.stubGlobal('Worker', ImportWorker)
  vi.stubGlobal('document', {})
  const restartIds = repeatableDocument()
  const bytes = largeDeck('./fixtures/group-tiff.pptx')
  tiffInWorker.mockResolvedValue(png)
  const inline = await importPptx(bytes, { rasterize: async () => png })
  restartIds()
  expect(await importPptxOffThread(bytes)).toEqual(inline)
  expect(tiffInWorker).toHaveBeenCalled()
  expect(tiffOnPage).not.toHaveBeenCalled()
})

it('the import runs inline without a page even when Worker is available', async () => {
  const postMessage = vi.spyOn(ImportWorker.prototype, 'postMessage')
  vi.stubGlobal('Worker', ImportWorker)
  const progress = vi.fn()
  const { doc } = await importPptxOffThread(largeDeck('./fixtures/group-tiff.pptx'), { progress })
  expect(postMessage).not.toHaveBeenCalled()
  expect(doc.pages).toHaveLength(1)
  expect(progress).toHaveBeenCalledWith(1, 1)
})

it('worker import errors retain their messages and the XML limit used by the editor', async () => {
  vi.stubGlobal('Worker', ImportWorker)
  vi.stubGlobal('document', {})
  const malformed = new Uint8Array(twoMiB)
  const originalError = await importPptx(malformed).catch((error: Error) => error)
  expect(originalError).toBeInstanceOf(Error)
  await expect(importPptxOffThread(malformed)).rejects.toMatchObject({
    name: (originalError as Error).name,
    message: (originalError as Error).message,
  })

  const deck = Buffer.from(largeDeck('./fixtures/group-tiff.pptx'))
  const part = 'ppt/slides/slide1.xml'
  const declared = MAX_XML_PART_BYTES + 1
  // The last entry for this path is in the ZIP central directory.
  deck.writeUInt32LE(declared, deck.lastIndexOf(part) - 46 + 24)
  const error = await importPptxOffThread(new Uint8Array(deck)).catch((error: Error) => error)
  expect(error).toBeInstanceOf(PartTooLargeError)
  const expected = new PartTooLargeError(part, declared, MAX_XML_PART_BYTES)
  expect(error).toMatchObject({
    part,
    bytes: declared,
    limit: MAX_XML_PART_BYTES,
    name: expected.name,
    message: expected.message,
  })
})

it('aborting the import terminates its worker and rejects with the signal reason', async () => {
  vi.stubGlobal('Worker', ImportWorker)
  vi.stubGlobal('document', {})
  const terminate = vi.spyOn(ImportWorker.prototype, 'terminate')
  const controller = new AbortController()
  const promise = importPptxOffThread(largeDeck('./fixtures/group-tiff.pptx'), {
    signal: controller.signal,
  })
  controller.abort()
  await expect(promise).rejects.toBe(controller.signal.reason)
  expect(terminate).toHaveBeenCalledOnce()
})
