// SPDX-License-Identifier: Apache-2.0
// Opening a package folder off the page (docs/spec/quality.md, Saves and opens off the page).
import { readFileSync } from 'node:fs'
import { docxToGladdoc } from '@gladoffice/gladdoc'
import { strToU8 } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { packPackage, unpackPackage, type PackageFiles } from '@gladoffice/platform/package-folder'
import { listingOf, PackageOverLimits } from '@gladoffice/platform/package-entries'
import { packageFormat } from '@gladoffice/platform/package-formats'
import { serveTimedWorker, type WorkerScope } from '@gladoffice/platform/timed-worker'
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE } from '@gladoffice/platform/zip-head'
import { gladFile } from './glad-file'
import { runFolderJob } from '../src/folder-job'

const posted: string[] = []
class FolderWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  private readonly scope: WorkerScope = {
    onmessage: null,
    postMessage: (data, transfer = []) => {
      const copy = structuredClone(data, { transfer })
      setTimeout(() => this.onmessage?.({ data: copy } as MessageEvent))
    },
  }
  constructor() {
    serveTimedWorker(runFolderJob, this.scope)
  }
  postMessage(data: { request: { op: string } }, transfer: Transferable[] = []) {
    posted.push(data.request.op)
    const copy = structuredClone(data, { transfer })
    setTimeout(() => this.scope.onmessage?.({ data: copy } as MessageEvent))
  }
  terminate() {}
}
class UnreachableWorker {
  onerror: ((event: ErrorEvent) => void) | null = null
  postMessage(data: object, transfer: Transferable[] = []) {
    structuredClone(data, { transfer })
    setTimeout(() => this.onerror?.(new Event('error') as ErrorEvent))
  }
  terminate() {}
}

const packed = await gladFile({ name: 'Poster' })
const design = (note = 'a'): PackageFiles => unpackPackage(packed).set('notes.txt', strToU8(note))
const load = async (worker: unknown) => {
  vi.stubGlobal('Worker', worker)
  vi.resetModules()
  return (await import('../src/folder-work')).folderWork
}
afterEach(() => {
  vi.unstubAllGlobals()
  posted.length = 0
})

it('a folder is listed, packed and compared in the worker with the answers of the page', async () => {
  const work = await load(FolderWorker)
  const listing = listingOf(design())
  const own = await (await packageFormat(GLAD_MIMETYPE))!.listedEntries(listing)
  expect(await work.format(GLAD_MIMETYPE)!.listedEntries(listing)).toEqual(own)
  expect(await work.pack(design())).toEqual(packPackage(design()))
  expect(await work.same(packPackage(design()), packPackage(design()))).toBe(true)
  expect(await work.same(packPackage(design()), packPackage(design('b')))).toBe(false)
  expect(posted).toEqual(['owned', 'pack', 'same', 'same'])
  expect(work.format('text/plain')).toBeUndefined()
})

it('a folder over its limits is refused with the error the page gives', async () => {
  const work = await load(FolderWorker)
  const listing = { ...listingOf(design()), size: () => 2 ** 40 }
  const refused = await work
    .format(GLAD_MIMETYPE)!
    .listedEntries(listing)
    .catch((e) => e)
  // the class of a module loaded again, so by its name and its own field
  expect(refused.constructor.name).toBe(PackageOverLimits.name)
  expect(refused.path).toBe('mimetype')
})

it('a file that cannot be read ends the listing instead of waiting for it', async () => {
  const work = await load(FolderWorker)
  const listing = { ...listingOf(design()), read: () => Promise.reject(new Error('gone')) }
  await expect(work.format(GLAD_MIMETYPE)!.listedEntries(listing)).rejects.toThrow('gone')
})

it('a file that cannot be read ends the listing on the page too, once the worker failed to load', async () => {
  const work = await load(UnreachableWorker)
  const listing = { ...listingOf(design()), read: () => Promise.reject(new Error('gone')) }
  const list = () => work.format(GLAD_MIMETYPE)!.listedEntries(listing)
  await expect(list()).rejects.toThrow('gone')
  await expect(list()).rejects.toThrow('gone')
}, 5000)

it('a file that cannot be read stops no other folder in the worker', async () => {
  const work = await load(FolderWorker)
  const terminate = vi.spyOn(FolderWorker.prototype, 'terminate')
  const unread = { ...listingOf(design()), read: () => Promise.reject(new Error('gone')) }
  const [bad, same] = await Promise.all([
    work
      .format(GLAD_MIMETYPE)!
      .listedEntries(unread)
      .catch((error: Error) => error.message),
    work.same(packed, packed),
  ])
  expect([bad, same]).toEqual(['gone', true])
  expect(terminate).not.toHaveBeenCalled()
})

it('a folder whose manifest cannot be read once is listed whole', async () => {
  const work = await load(FolderWorker)
  const source = new URL('../../../fixtures/docs/01-styles-headings.docx', import.meta.url)
  const listing = listingOf(new Map(docxToGladdoc(new Uint8Array(readFileSync(source)))))
  const own = await (await packageFormat(GLADDOC_MIMETYPE))!.listedEntries(listing)
  let late = true
  const read = async (path: string) => {
    if (path !== 'document.json' || !late) return listing.read(path)
    late = false
    throw new Error('late')
  }
  const listed = await work.format(GLADDOC_MIMETYPE)!.listedEntries({ ...listing, read })
  expect(late).toBe(false)
  expect(listed).toEqual(own)
  expect(listed).toContain('text/document.gdt')
})

it('a folder is listed on the page when the worker cannot load, and its entries are asked for again', async () => {
  const work = await load(UnreachableWorker)
  const own = await (await packageFormat(GLAD_MIMETYPE))!.listedEntries(listingOf(design()))
  await expect(work.pack(design())).rejects.toThrow('stopped')
  expect(await work.format(GLAD_MIMETYPE)!.listedEntries(listingOf(design()))).toEqual(own)
  expect(await work.pack(design())).toEqual(packPackage(design()))
})
