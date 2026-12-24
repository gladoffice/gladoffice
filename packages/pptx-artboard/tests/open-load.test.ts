// SPDX-License-Identifier: Apache-2.0
// Opening a .pptx loads the page's own importer only when the worker cannot do the work
// (docs/spec/quality.md, Main-thread work). A file of its own: the mock counts every load.
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { serveTimedWorker, type WorkerLike } from '@gladoffice/platform/timed-worker'

const page = vi.hoisted(() => ({ loads: 0, refused: false }))
vi.mock('../src/index', async (original) => {
  page.loads++
  if (page.refused) throw new TypeError('Failed to fetch dynamically imported module')
  return original()
})

const deck = () =>
  new Uint8Array(readFileSync(new URL('./fixtures/time-field.pptx', import.meta.url)))

/** a worker whose script cannot be loaded, as offline without it in the cache */
class DeadWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null
  onerror: WorkerLike['onerror'] = null
  constructor() {
    queueMicrotask(() => this.onerror?.(new Event('error') as ErrorEvent))
  }
  postMessage() {}
  terminate() {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  Object.assign(page, { loads: 0, refused: false })
})

it("a deck opened in the worker does not load the page's importer", async () => {
  const { runImportJob } = await import('../src/import-jobs')
  class Local implements WorkerLike {
    onmessage: WorkerLike['onmessage'] = null
    onerror: WorkerLike['onerror'] = null
    scope = {
      onmessage: null as ((event: MessageEvent) => void) | null,
      postMessage: (data: unknown) =>
        queueMicrotask(() => this.onmessage?.({ data } as MessageEvent)),
    }
    constructor() {
      serveTimedWorker(runImportJob, this.scope)
    }
    postMessage(data: unknown) {
      queueMicrotask(() => this.scope.onmessage?.({ data } as MessageEvent))
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', Local)
  vi.stubGlobal('document', {})
  const { importPptxOffThread } = await import('../src/open')
  expect((await importPptxOffThread(deck(), { name: 'Deck' })).doc.name).toBe('Deck')
  expect(page.loads).toBe(0)
})

it("a picture for the save worker is read without the page's importer", async () => {
  const { loadDataUrl } = await import('../src/open')
  expect(await loadDataUrl('data:image/png;base64,AQID')).toEqual({
    bytes: new Uint8Array([1, 2, 3]),
    ext: 'png',
  })
  // no picture at all: left out with the notice, where a failed load refuses the save
  expect(await loadDataUrl('data:image/png;base64,A')).toBeNull()
  expect(page.loads).toBe(0)
})

it('when the worker fails the deck opens on the page; with that load refused too it is told, and the next open works', async () => {
  vi.stubGlobal('Worker', DeadWorker)
  vi.stubGlobal('document', {})
  const { importPptxOffThread } = await import('../src/open')
  page.refused = true
  await expect(importPptxOffThread(deck())).rejects.toThrow()
  expect(page.loads).toBeGreaterThan(0)
  page.refused = false
  expect((await importPptxOffThread(deck(), { name: 'Deck' })).doc.name).toBe('Deck')
})
