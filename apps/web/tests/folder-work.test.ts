// SPDX-License-Identifier: Apache-2.0
// Opening a package folder off the page (docs/spec/quality.md, Saves and opens off the page).
import { strToU8 } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { packPackage, unpackPackage, type PackageFiles } from '@gladoffice/platform/package-folder'
import { listingOf, PackageOverLimits } from '@gladoffice/platform/package-entries'
import { packageFormat } from '@gladoffice/platform/package-formats'
import { serveTimedWorker, type WorkerScope } from '@gladoffice/platform/timed-worker'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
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
  // as the page's own format answers
  expect(await work.format(GLAD_MIMETYPE)!.listedEntries(listing)).toBeNull()
})

it('a file that cannot be read ends the listing on the page too, once the worker failed to load', async () => {
  const work = await load(UnreachableWorker)
  const listing = { ...listingOf(design()), read: () => Promise.reject(new Error('gone')) }
  const list = () => work.format(GLAD_MIMETYPE)!.listedEntries(listing)
  expect(await list()).toBeNull()
  // the worker is not asked for again: the job runs on the page
  expect(await list()).toBeNull()
}, 5000)

it('a file that cannot be read stops no other folder in the worker', async () => {
  const work = await load(FolderWorker)
  const terminate = vi.spyOn(FolderWorker.prototype, 'terminate')
  const unread = { ...listingOf(design()), read: () => Promise.reject(new Error('gone')) }
  const [bad, same] = await Promise.all([
    work.format(GLAD_MIMETYPE)!.listedEntries(unread),
    work.same(packed, packed),
  ])
  expect([bad, same]).toEqual([null, true])
  expect(terminate).not.toHaveBeenCalled()
})

it('a folder is listed on the page when the worker cannot load, and its entries are asked for again', async () => {
  const work = await load(UnreachableWorker)
  const own = await (await packageFormat(GLAD_MIMETYPE))!.listedEntries(listingOf(design()))
  await expect(work.pack(design())).rejects.toThrow('stopped')
  expect(await work.format(GLAD_MIMETYPE)!.listedEntries(listingOf(design()))).toEqual(own)
  expect(await work.pack(design())).toEqual(packPackage(design()))
})
