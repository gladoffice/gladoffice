// SPDX-License-Identifier: Apache-2.0
// A file in the cloud as a handle (docs/spec/cloud-storage.md, 3).
import type { CloudContent, CloudFile } from '../src/cloud-file'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cloudHandle, cloudRecords, setCloudHost, type CloudHost } from '../src/cloud-handle'
import { pathHandleStorage } from '../src/desktop'
import { createPlatform } from '../src/platform'
import type { BrowserFileHandle, OfficeFile, StoredHandle } from '../src/types'
import { CloningStorage } from './memory-storage'

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (file?: OfficeFile) => new TextDecoder().decode(file?.bytes)
const report: CloudFile = {
  provider: 'google-drive',
  id: 'f1',
  name: 'report.txt',
  mimeType: 'text/plain',
}
let content: string
let host: { [name in keyof CloudHost]: ReturnType<typeof vi.fn<CloudHost[name]>> }
let raw: CloningStorage
const platform = (storage = raw) => createPlatform({ storage: cloudRecords(storage) })

beforeEach(() => {
  content = 'monday'
  raw = new CloningStorage()
  host = {
    read: vi.fn<CloudHost['read']>(async (_id, kept): Promise<CloudContent | undefined> =>
      kept && new TextDecoder().decode(kept) === content
        ? undefined
        : { file: report, bytes: bytes(content), modified: 5 },
    ),
    write: vi.fn<CloudHost['write']>(async (file, written) => {
      content = new TextDecoder().decode(written)
      const { fresh: _, ...made } = file
      return made
    }),
  }
  setCloudHost(host)
})
afterEach(() => setCloudHost(undefined))

it('a cloud file is stored without functions and comes back whole', async () => {
  const [file] = await platform().files.openHandles([cloudHandle(report)])
  expect(text(file)).toBe('monday')
  expect(await raw.get('handles', file!.id)).toEqual({ id: file!.id, cloud: report })
  // another session: the same id, and its Save says what it may replace
  const later = platform()
  await later.files.save({ ...file!, bytes: bytes('tuesday') }, { base: file!.bytes })
  expect(host.write).toHaveBeenCalledWith(report, bytes('tuesday'), [
    bytes('monday'),
    bytes('tuesday'),
  ])
  const [again] = await later.files.openHandles([cloudHandle(report)])
  expect(again!.id).toBe(file!.id)
})

it('a new file keeps its id through a failed save, and is recorded once it is made', async () => {
  const fresh: CloudFile = { ...report, id: 'made', fresh: true }
  const files = platform().files
  const file = { id: 'a', name: 'report.txt', mimeType: '', lastModified: 1, bytes: bytes('new') }
  host.write.mockRejectedValueOnce(new Error('cut'))
  const target = () => ({ saveAs: true, target: cloudHandle(fresh) })
  await expect(files.save(file, target())).rejects.toThrow('cut')
  expect(await raw.get('handles', 'a')).toBeUndefined()
  await files.save(file, target())
  expect(host.write).toHaveBeenLastCalledWith(fresh, bytes('new'), [])
  expect(await raw.get('handles', 'a')).toEqual({ id: 'a', cloud: { ...report, id: 'made' } })
  await files.save(file, { ...target(), replace: true })
  expect(host.write).toHaveBeenLastCalledWith(fresh, bytes('new'), undefined)
})

it('an AI reads no cloud file, also where a Save As went elsewhere unrecorded', async () => {
  const { files } = platform()
  const [file] = await files.openHandles([cloudHandle(report)])
  const write = raw.write.bind(raw)
  raw.write = () => Promise.reject(new Error('full'))
  const target = cloudHandle({ ...report, id: 'copy', fresh: true })
  await expect(files.save(file!, { saveAs: true, target })).rejects.toThrow()
  raw.write = write
  host.read.mockClear()
  expect(text(await files.get(file!.id, { ask: true, agent: true }))).toBe('monday')
  expect(host.read).not.toHaveBeenCalled()
})

it('a file emptied in the cloud opens empty', async () => {
  const [file] = await platform().files.openHandles([cloudHandle(report)])
  content = ''
  expect(text(await platform().files.get(file!.id, { ask: true }))).toBe('')
})

it('nothing in the background reads a cloud file', async () => {
  const [file] = await platform().files.openHandles([cloudHandle(report)])
  content = 'theirs'
  host.read.mockClear()
  const { files } = platform()
  expect(text(await files.get(file!.id))).toBe('monday')
  expect(text(await files.get(file!.id, { disk: true }))).toBe('monday')
  expect(text(await files.get(file!.id, { ask: true, agent: true }))).toBe('monday')
  await files.recall!(file!.id)
  expect(files.diskReader!(file!.id)).toBeUndefined()
  await files.recent()
  await files.limitCopies!(0, new Set())
  expect(host.read).not.toHaveBeenCalled()
  await expect(files.save(file!, { agent: true })).rejects.toThrow('ask the user')
  expect(host.write).not.toHaveBeenCalled()
  // the user opens it
  expect(text(await files.get(file!.id, { ask: true }))).toBe('theirs')
  host.read.mockRejectedValueOnce(new Error('offline'))
  const kept = await files.get(file!.id, { ask: true })
  expect(text(kept)).toBe('theirs')
  expect(files.isUnreadCopy!(kept!)).toBe(true)
})

it('a build that no longer has the cloud opens the kept copy', async () => {
  const [file] = await platform().files.openHandles([cloudHandle(report)])
  const without = createPlatform({ storage: raw })
  expect(text(await without.files.get(file!.id, { ask: true }))).toBe('monday')
})

it('a local file still opens beside a cloud file', async () => {
  const { files } = platform()
  await files.openHandles([cloudHandle(report)])
  const local: BrowserFileHandle = {
    name: 'local.txt',
    getFile: async () => new File(['local'], 'local.txt'),
    // as a browser's own handle does
    isSameEntry: async () => Promise.reject(new TypeError('not a FileSystemHandle')),
    createWritable: () => Promise.reject(new Error('unused')),
  }
  const storage = new CloningStorage()
  const known = { id: 'c', cloud: report } as unknown as StoredHandle
  await storage.write([{ store: 'handles', key: 'c', value: known }])
  const get = storage.write.bind(storage)
  // functions do not clone; the browser's own handles do
  storage.write = (mutations) => get(mutations.filter(({ store }) => store !== 'handles'))
  expect(text((await platform(storage).files.openHandles([local]))[0])).toBe('local')
})

it('the desktop app keeps a cloud file beside a path', async () => {
  const kept = () => cloudRecords(pathHandleStorage(raw))
  const path = {
    kind: 'file',
    name: 'a.txt',
    path: '/home/a/a.txt',
  } as unknown as BrowserFileHandle
  await kept().write([
    { store: 'handles', key: 'c', value: { id: 'c', handle: cloudHandle(report) } },
    { store: 'handles', key: 'p', value: { id: 'p', handle: path } },
  ])
  expect(await raw.get('handles', 'c')).toEqual({ id: 'c', cloud: report })
  expect(await raw.get('handles', 'p')).toEqual({ id: 'p', path: '/home/a/a.txt' })
  const [cloud, local] = await Promise.all(
    ['c', 'p'].map((key) => kept().get<StoredHandle>('handles', key)),
  )
  expect(cloud!.handle).toMatchObject({ name: 'report.txt', cloud: report })
  expect(local!.handle).toMatchObject({ path: '/home/a/a.txt' })
})
