// SPDX-License-Identifier: Apache-2.0
// The folder form at the platform boundary (docs/spec/gladdoc.md, Folder form): a folder
// opens as the package's ZIP bytes and a save writes the bytes back as its files.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8 } from 'fflate'
import { createPlatform } from '../src/platform'
import { PlatformError } from '../src/errors'
import {
  fsaDirectory,
  packPackage,
  readPackageFolder,
  unpackPackage,
  writePackageFolder,
} from '../src/package-folder'
import { fsaHandle } from './fsa-memory'
import { MemoryStorage } from './memory-storage'

const DOC = 'application/vnd.gladoffice.document+zip'
const zip = (entries: Record<string, string>) =>
  packPackage(new Map(Object.entries(entries).map(([name, text]) => [name, strToU8(text)])))

describe('package folders in the platform', () => {
  it('a .gladdoc folder saved with Save As is written in its own folder, then saved in place', async () => {
    const picked = fsaHandle('Projects')
    await fsaDirectory(picked).write('notes.txt', strToU8('mine'))
    const platform = createPlatform({
      storage: new MemoryStorage(),
      pickers: () => ({ showDirectoryPicker: async () => picked }),
    })
    expect(platform.files.canSaveFolders?.()).toBe(true)
    const first = zip({ mimetype: DOC, 'body.gdt': 'one\n', 'comments/a.json': '{}' })
    const saved = await platform.files.save(
      { id: 'doc', name: 'Report.gladdoc', bytes: first, mimeType: DOC, lastModified: 1 },
      { saveAs: true, folder: true, extensions: ['gladdoc'] },
    )
    expect(saved.name).toBe('Report.gladdoc')
    const folder = await fsaDirectory(picked).directory('Report.gladdoc')
    expect([...(await readPackageFolder(folder)).keys()]).toEqual([
      'mimetype',
      'body.gdt',
      'comments/a.json',
    ])
    expect(await fsaDirectory(picked).read('notes.txt')).toEqual(strToU8('mine'))

    // the next Save goes to the same folder, without a picker
    const second = zip({ mimetype: DOC, 'body.gdt': 'two\n' })
    await platform.files.save({ ...saved, bytes: second })
    const files = await readPackageFolder(folder)
    expect([...files.keys()]).toEqual(['mimetype', 'body.gdt'])
    expect(strFromU8(files.get('body.gdt')!)).toBe('two\n')
  })

  it('a dropped .gladdoc folder opens as its ZIP form and keeps its folder for Save', async () => {
    const handle = fsaHandle('Report.gladdoc')
    await writePackageFolder(
      fsaDirectory(handle),
      unpackPackage(zip({ mimetype: DOC, 'body.gdt': 'one\n' })),
    )
    const platform = createPlatform({ storage: new MemoryStorage() })
    const [opened] = await platform.files.openHandles([handle])
    expect(opened!.name).toBe('Report.gladdoc')
    expect(opened!.mimeType).toBe(DOC)
    expect([...unpackPackage(opened!.bytes).keys()]).toEqual(['mimetype', 'body.gdt'])
    expect((await platform.files.recent()).map((file) => file.id)).toEqual([opened!.id])
    await platform.files.save({
      ...opened!,
      bytes: zip({ mimetype: DOC, 'body.gdt': 'one\n', 'notes/x.json': '{}' }),
    })
    expect([...(await readPackageFolder(fsaDirectory(handle))).keys()]).toEqual([
      'mimetype',
      'body.gdt',
      'notes/x.json',
    ])
  })

  it('a dropped .gladsheet folder opens as its ZIP form (docs/spec/gladsheet.md)', async () => {
    const SHEET = 'application/vnd.gladoffice.spreadsheet+zip'
    const handle = fsaHandle('Budget.gladsheet')
    await writePackageFolder(
      fsaDirectory(handle),
      unpackPackage(zip({ mimetype: SHEET, 'workbook.json': '{}', 'sheets/k3f9qa.gst': '' })),
    )
    const platform = createPlatform({ storage: new MemoryStorage() })
    const [opened] = await platform.files.openHandles([handle])
    expect(opened!.name).toBe('Budget.gladsheet')
    expect(opened!.mimeType).toBe(SHEET)
    const entries = [...unpackPackage(opened!.bytes).keys()]
    expect(entries[0]).toBe('mimetype')
    expect(entries.sort()).toEqual(['mimetype', 'sheets/k3f9qa.gst', 'workbook.json'])
  })

  it('a folder that is not a package does not open, and folders are not offered without a directory picker', async () => {
    const handle = fsaHandle('Holiday')
    await fsaDirectory(handle).write('photo.jpg', strToU8('x'))
    const platform = createPlatform({ storage: new MemoryStorage(), pickers: () => ({}) })
    const failure = await platform.files.openHandles([handle]).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(PlatformError)
    expect((failure as PlatformError).code).toBe('not-a-package')
    expect(platform.files.canSaveFolders?.()).toBe(false)
  })

  it('Open folder opens a package folder and says when a folder is not one', async () => {
    const report = fsaHandle('Report.gladdoc')
    await writePackageFolder(
      fsaDirectory(report),
      unpackPackage(zip({ mimetype: DOC, 'body.gdt': 'one\n' })),
    )
    const holiday = fsaHandle('Holiday')
    await fsaDirectory(holiday).write('photo.jpg', strToU8('x'))
    let picked: unknown = report
    const platform = createPlatform({
      storage: new MemoryStorage(),
      pickers: () => ({
        showDirectoryPicker: async () => {
          if (!picked) throw new DOMException('closed', 'AbortError')
          return picked as typeof report
        },
      }),
    })
    const [opened] = await platform.files.openFolder!()
    expect(opened!.name).toBe('Report.gladdoc')
    expect((await platform.files.recent()).map((file) => file.id)).toEqual([opened!.id])
    picked = holiday
    const failure = await platform.files.openFolder!().catch((error: unknown) => error)
    expect((failure as PlatformError).code).toBe('not-a-package')
    // a closed dialog opens nothing
    picked = undefined
    expect(await platform.files.openFolder!()).toEqual([])
  })

  it('Open folder opens a .glad folder as its ZIP, kind second (docs/spec/editors/design.md, The folder form)', async () => {
    const GLAD = 'application/vnd.gladoffice.design+zip'
    const deck = fsaHandle('Pitch.glad')
    const files = { mimetype: GLAD, kind: 'deck', 'document.json': '{"schema": 4}\n' }
    await writePackageFolder(fsaDirectory(deck), unpackPackage(zip(files)))
    const platform = createPlatform({
      storage: new MemoryStorage(),
      pickers: () => ({ showDirectoryPicker: async () => deck }),
    })
    const [opened] = await platform.files.openFolder!()
    expect(opened!.name).toBe('Pitch.glad')
    expect(opened!.mimeType).toBe(GLAD)
    expect(opened!.bytes).toEqual(zip(files))
  })
})
