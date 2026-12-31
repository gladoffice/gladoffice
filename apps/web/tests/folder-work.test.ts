// SPDX-License-Identifier: Apache-2.0
// Opening a package folder off the page (docs/spec/quality.md, Saves and opens off the page).
import { readFileSync } from 'node:fs'
import { docxToGladdoc } from '@gladoffice/gladdoc'
import { strToU8 } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { packPackage, unpackPackage, type PackageFiles } from '@gladoffice/platform/package-folder'
import { listingOf, PackageOverLimits } from '@gladoffice/platform/package-entries'
import { serveTimedWorker, type WorkerScope } from '@gladoffice/platform/timed-worker'
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE } from '@gladoffice/platform/zip-head'
import { fsaHandle } from '../../../packages/platform/tests/fsa-memory'
import { MemoryStorage } from '../../../packages/platform/tests/memory-storage'
import { gladFile, page } from './glad-file'
import { runFolderJob } from '../src/folder-job'
import { PACKAGE_FORMATS } from '../src/package-formats'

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
  const own = await (await PACKAGE_FORMATS[GLAD_MIMETYPE]!()).listedEntries(listing)
  expect(await work.format(GLAD_MIMETYPE)!.listedEntries(listing)).toEqual(own)
  expect(await work.pack(design())).toEqual(packPackage(design()))
  expect(await work.same(packPackage(design()), packPackage(design()))).toBe(true)
  expect(await work.same(packPackage(design()), packPackage(design('b')))).toBe(false)
  expect(posted).toEqual(['listedEntries', 'pack', 'same', 'same'])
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
  const own = await (await PACKAGE_FORMATS[GLADDOC_MIMETYPE]!()).listedEntries(listing)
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
  const own = await (await PACKAGE_FORMATS[GLAD_MIMETYPE]!()).listedEntries(listingOf(design()))
  await expect(work.pack(design())).rejects.toThrow('stopped')
  expect(await work.format(GLAD_MIMETYPE)!.listedEntries(listingOf(design()))).toEqual(own)
  expect(await work.pack(design())).toEqual(packPackage(design()))
})

/** loaded, but every call ends in a crash */
class CrashingWorker extends UnreachableWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  constructor() {
    super()
    setTimeout(() => this.onmessage?.({ data: { ready: true } } as MessageEvent))
  }
}

/** a design's folder open in a tab, the shell's worker being `worker` */
async function openedFolder(worker: unknown) {
  const work = await load(worker)
  const folders = await import('@gladoffice/platform/package-folder')
  const { setFolderWork } = await import('@gladoffice/platform/package-formats')
  const { createPlatform } = await import('@gladoffice/platform')
  setFolderWork(async () => work)
  const handle = fsaHandle('Poster.glad')
  const dir = folders.fsaDirectory(handle)
  await folders.writePackageFolder(dir, unpackPackage(packed))
  const { files } = createPlatform({ storage: new MemoryStorage() })
  const [opened] = await files.openHandles([handle])
  const save = async (pages: object[], replace = false) =>
    files.save(
      { ...opened!, bytes: await gladFile({ name: 'Poster', pages }) },
      { base: opened!.bytes, ...(replace && { replace }) },
    )
  return { work, dir, save, now: () => folders.readPackageFolder(dir) }
}
const twoPages = [page, { ...page, id: 'p2' }]

it('a folder Save is unpacked, compared and checked in the worker, and writes what the page writes', async () => {
  const saved: PackageFiles[] = []
  for (const worker of [FolderWorker, UnreachableWorker, CrashingWorker]) {
    const { dir, save, now } = await openedFolder(worker)
    // a checkout's line ends: no change, but not the same bytes
    const pages = await dir.directory('pages')
    const own = new TextDecoder().decode(await pages.read('p1.json'))
    await pages.write('p1.json', strToU8(own.replaceAll('\n', '\r\n')))
    posted.length = 0
    await save(twoPages)
    saved.push(await now())
    // unpacked first: the look at the disk comes right before the write
    if (worker === FolderWorker)
      expect(posted).toEqual([
        'unpack',
        'listedEntries',
        'pack',
        'same',
        'listedEntries',
        'refuses',
      ])
  }
  expect([...saved[0]!.keys()]).toContain('pages/p2.json')
  expect(new TextDecoder().decode(saved[0]!.get('pages/p1.json'))).toContain('\r\n')
  expect(saved[1]).toEqual(saved[0])
  expect(saved[2]).toEqual(saved[0])
})

it('an unchanged folder is not copied to the worker to be compared', async () => {
  const { save } = await openedFolder(FolderWorker)
  posted.length = 0
  await save(twoPages)
  expect(posted).not.toContain('same')
})

it('a folder changed on disk while the worker unpacks a Save is not written over', async () => {
  const { work, dir, save, now } = await openedFolder(FolderWorker)
  const { unpack } = work
  const theirs = strToU8(JSON.stringify({ ...page, background: '#123456' }))
  vi.spyOn(work, 'unpack').mockImplementation(async (bytes) => {
    const files = await unpack(bytes)
    await (await dir.directory('pages')).write('p1.json', theirs)
    return files
  })
  await expect(save(twoPages)).rejects.toMatchObject({ code: 'changed-on-disk' })
  const left = await now()
  expect(left.get('pages/p1.json')).toEqual(theirs)
  expect([...left.keys()]).not.toContain('pages/p2.json')
})

it('a folder the worker finds the reader would refuse is left as it was', async () => {
  const { dir, save, now } = await openedFolder(FolderWorker)
  await (await dir.directory('pages')).write('stray.json', strToU8('{}'))
  const before = await now()
  await expect(save(twoPages, true)).rejects.toThrow('cannot be saved into this folder')
  expect(posted).toContain('refuses')
  expect(await now()).toEqual(before)
})

it('a check in the worker that cannot read a file gives the reason the page gives', async () => {
  const work = await load(FolderWorker)
  const read = () => Promise.reject(new DOMException('gone', 'NotFoundError'))
  const listing = { ...listingOf(design()), read }
  expect(await (await PACKAGE_FORMATS[GLAD_MIMETYPE]!()).refuses(listing)).toBe('gone')
  expect(await work.format(GLAD_MIMETYPE)!.refuses(listing)).toBe('gone')
})
