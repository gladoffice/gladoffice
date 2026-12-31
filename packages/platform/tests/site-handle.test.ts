// SPDX-License-Identifier: Apache-2.0
// A file another website sent, as a handle (docs/spec/open-api.md, 3).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cloudHandle, cloudRecords } from '../src/cloud-handle'
import { createPlatform } from '../src/platform'
import { setSiteSend, siteHandle, siteRecords, type SiteSend } from '../src/site-handle'
import type { BrowserFileHandle, OfficeFile } from '../src/types'
import { CloningStorage, MemoryStorage } from './memory-storage'

const bytes = (text: string) => new TextEncoder().encode(text)
const text = (file?: OfficeFile) => new TextDecoder().decode(file?.bytes)
const site = { site: 'https://files.example.com', nonce: 'n1', name: 'report.txt' }
let raw: MemoryStorage
let send: ReturnType<typeof vi.fn<SiteSend>>
const platform = (pick?: BrowserFileHandle) =>
  createPlatform({
    storage: cloudRecords(siteRecords(raw)),
    pickers: () => (pick ? { showSaveFilePicker: async () => pick } : {}),
  })
const sent = () => siteHandle(site, new File(['monday'], 'report.txt'))

beforeEach(() => {
  raw = new CloningStorage()
  send = vi.fn<SiteSend>(async () => {})
  setSiteSend(send)
})
afterEach(() => setSiteSend(undefined))

it('a sent file is stored without functions and comes back whole', async () => {
  const [file] = await platform().files.openHandles([sent()])
  expect(text(file)).toBe('monday')
  expect(await raw.get('handles', file!.id)).toEqual({ id: file!.id, site })
  // another session: its Save goes to the site, and the same file sent again is the same id
  const later = platform()
  await later.files.save({ ...file!, bytes: bytes('tuesday') }, { base: file!.bytes })
  expect(send).toHaveBeenCalledWith(site, bytes('tuesday'))
  expect((await later.files.openHandles([sent()]))[0]!.id).toBe(file!.id)
  const other = siteHandle({ ...site, nonce: 'n2' }, new File(['monday'], 'report.txt'))
  expect((await later.files.openHandles([other]))[0]!.id).not.toBe(file!.id)
  // a cloud file's record beside it stays what it was
  const cloud = { provider: 'google-drive', id: 'f1', name: 'a.txt', mimeType: '' } as const
  await raw.write([{ store: 'handles', key: 'c', value: { id: 'c', cloud } }])
  expect(await later.files.recall!('c')).toBe(true)
  expect(await sent().isSameEntry!(cloudHandle(cloud))).toBe(false)
})

it('the app’s own platform keeps a sent file, with Google Drive in the build and without', async () => {
  for (const cloud of [null, { app: '', helper: '', api: '' }]) {
    raw = new CloningStorage()
    vi.resetModules()
    vi.stubGlobal('__GLADOFFICE_CLOUD_STORAGE__', cloud)
    vi.doMock('../src/storage', async (original) => ({
      ...(await original<object>()),
      IndexedDbStorage: class {
        constructor() {
          return raw
        }
      },
    }))
    try {
      const app = await import('../src/index')
      const handle = app.siteHandle(site, new File(['monday'], 'report.txt'))
      const [file] = await app.platform.files.openHandles([handle])
      expect(text(file)).toBe('monday')
      expect(await raw.get('handles', file!.id)).toEqual({ id: file!.id, site })
    } finally {
      vi.doUnmock('../src/storage')
      vi.unstubAllGlobals()
    }
  }
})

it('it is never read back, and Save As leaves the site', async () => {
  // the picked file's handle is a plain object here, which a clone refuses
  raw = new MemoryStorage()
  const [file] = await platform().files.openHandles([sent()])
  let written = ''
  const target = {
    name: 'mine.txt',
    getFile: async () => new File([written], 'mine.txt'),
    createWritable: async () => ({
      write: async (data: Uint8Array) => void (written = new TextDecoder().decode(data)),
      close: async () => {},
    }),
  } as BrowserFileHandle
  const { files } = platform(target)
  // opened again from Recent files: the kept copy
  expect(text(await files.get(file!.id, { ask: true }))).toBe('monday')
  expect(files.diskReader!(file!.id)).toBeUndefined()
  await expect(files.save(file!, { agent: true })).rejects.toThrow('ask the user to save it')
  await files.save({ ...file!, bytes: bytes('mine') }, { saveAs: true })
  expect(written).toBe('mine')
  await files.save({ ...file!, bytes: bytes('mine too') })
  expect(written).toBe('mine too')
  expect(send).not.toHaveBeenCalled()
})
