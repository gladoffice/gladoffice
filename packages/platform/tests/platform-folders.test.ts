// SPDX-License-Identifier: Apache-2.0
// The folder form at the platform boundary (docs/spec/gladdoc.md, Folder form): a folder
// opens as the package's ZIP bytes and a save writes the bytes back as its files.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8 } from 'fflate'
import { createPlatform } from '../src/platform'
import { PlatformError } from '../src/errors'
import type { BrowserFileHandle } from '../src/types'
import {
  fsaDirectory,
  packPackage,
  readPackageFolder,
  unpackPackage,
  writePackageFolder,
} from '../src/package-folder'
import { sameFolder } from '../src/folder-changes'
import { packageFormat, setFolderWork } from '../src/package-formats'
import { fsaHandle } from './fsa-memory'
import { MemoryStorage } from './memory-storage'
import './doc-format'

const DOC = 'application/vnd.gladoffice.document+zip'
/** a .gladdoc manifest naming `body.gdt`: what a later save may replace or remove */
const MANIFEST = { 'document.json': '{"parts":[{"file":"body.gdt"}]}' }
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
    const first = zip({ mimetype: DOC, ...MANIFEST, 'body.gdt': 'one\n', 'parts/a.json': '{}' })
    const saved = await platform.files.save(
      { id: 'doc', name: 'Report.gladdoc', bytes: first, mimeType: DOC, lastModified: 1 },
      { saveAs: true, folder: true, extensions: ['gladdoc'] },
    )
    expect(saved.name).toBe('Report.gladdoc')
    const folder = await fsaDirectory(picked).directory('Report.gladdoc')
    expect([...(await readPackageFolder(folder)).keys()]).toEqual([
      'mimetype',
      'body.gdt',
      'document.json',
      'parts/a.json',
    ])
    expect(await fsaDirectory(picked).read('notes.txt')).toEqual(strToU8('mine'))

    // the next Save goes to the same folder, without a picker
    const second = zip({ mimetype: DOC, ...MANIFEST, 'body.gdt': 'two\n' })
    await platform.files.save({ ...saved, bytes: second })
    const files = await readPackageFolder(folder)
    expect([...files.keys()]).toEqual(['mimetype', 'body.gdt', 'document.json'])
    expect(strFromU8(files.get('body.gdt')!)).toBe('two\n')
  })

  it('a folder whose worker fails is read again and packed on the page', async () => {
    const handle = fsaHandle('Report.gladdoc')
    const packed = zip({ mimetype: DOC, ...MANIFEST, 'body.gdt': 'one\n' })
    await writePackageFolder(fsaDirectory(handle), unpackPackage(packed))
    const format = await packageFormat(DOC)
    setFolderWork(async () => ({
      format: () => format,
      unpack: async (bytes) => unpackPackage(bytes),
      pack: async (files) => {
        for (const bytes of files.values()) structuredClone(bytes, { transfer: [bytes.buffer] })
        throw new Error('The worker stopped before it finished.')
      },
      same: async () => false,
    }))
    try {
      const platform = createPlatform({ storage: new MemoryStorage() })
      expect((await platform.files.openHandles([handle]))[0]!.bytes).toEqual(packed)
    } finally {
      // nor is a folder lost when the worker's code cannot load
      setFolderWork(() => Promise.reject(new Error('offline')))
      const platform = createPlatform({ storage: new MemoryStorage() })
      expect((await platform.files.openHandles([handle]))[0]!.bytes).toEqual(packed)
      setFolderWork(undefined)
    }
  })

  it('two packages are compared on the page when the worker crashes on them', async () => {
    const one = zip({ mimetype: DOC, 'body.gdt': 'one\n' })
    setFolderWork(async () => ({
      format: () => undefined,
      unpack: async (bytes) => unpackPackage(bytes),
      pack: async () => one,
      same: () => Promise.reject(new Error('The worker stopped before it finished.')),
    }))
    try {
      expect(await sameFolder(one, one)).toBe(true)
      expect(await sameFolder(one, zip({ mimetype: DOC, 'body.gdt': 'two\n' }))).toBe(false)
    } finally {
      setFolderWork(undefined)
    }
  })

  it('a dropped .gladdoc folder opens as its ZIP form and keeps its folder for Save', async () => {
    const handle = fsaHandle('Report.gladdoc')
    await writePackageFolder(
      fsaDirectory(handle),
      unpackPackage(zip({ mimetype: DOC, ...MANIFEST, 'body.gdt': 'one\n' })),
    )
    const platform = createPlatform({ storage: new MemoryStorage() })
    const [opened] = await platform.files.openHandles([handle])
    expect(opened!.name).toBe('Report.gladdoc')
    expect(opened!.mimeType).toBe(DOC)
    expect([...unpackPackage(opened!.bytes).keys()]).toEqual([
      'mimetype',
      'body.gdt',
      'document.json',
    ])
    expect((await platform.files.recent()).map((file) => file.id)).toEqual([opened!.id])
    await platform.files.save({
      ...opened!,
      bytes: zip({ mimetype: DOC, ...MANIFEST, 'body.gdt': 'one\n', 'parts/x.json': '{}' }),
    })
    expect([...(await readPackageFolder(fsaDirectory(handle))).keys()]).toEqual([
      'mimetype',
      'body.gdt',
      'document.json',
      'parts/x.json',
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
    const files = { mimetype: GLAD, kind: 'deck', 'document.json': '{"schema": 6}\n' }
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

  it('a folder opened again is marked as a folder and a file save drops the mark', async () => {
    const report = fsaHandle('Report.gladdoc')
    await writePackageFolder(
      fsaDirectory(report),
      unpackPackage(zip({ mimetype: DOC, ...MANIFEST, 'body.gdt': 'one\n' })),
    )
    const storage = new MemoryStorage()
    const options = {
      storage,
      pickers: () => ({ showDirectoryPicker: async () => report }),
    }
    const [opened] = await createPlatform(options).files.openFolder!()
    expect(opened!.form).toBe('folder')
    // Recent files, in a later session, keep the mark with the stored copy
    const later = createPlatform(options)
    expect((await later.files.recent()).map((file) => file.form)).toEqual(['folder'])
    expect((await later.files.get(opened!.id))!.form).toBe('folder')
    // a plain Save writes the folder and keeps the mark
    const { form: _form, ...capture } = opened!
    const saved = await later.files.save(capture)
    expect(saved.form).toBe('folder')
    // a Save As to a file drops it
    const target = {
      kind: 'file' as const,
      name: 'Report.gladdoc',
      async getFile() {
        return new File([], 'Report.gladdoc')
      },
      async createWritable() {
        return { async write() {}, async close() {} }
      },
    }
    const asFile = await createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => target }),
    }).files.save(opened!, { saveAs: true })
    expect(asFile.form).toBeUndefined()
  })

  it("a folder save gives back the folder's entries as written, kept CRLF line ends included", async () => {
    // docs/spec/git-folder.md: what a git folder commits
    // a desktop handle carries its path
    const handle = Object.assign(fsaHandle('Report.gladdoc'), { path: '/w/Report.gladdoc' })
    await fsaDirectory(handle).write('mimetype', strToU8(DOC))
    await fsaDirectory(handle).write('document.json', strToU8(MANIFEST['document.json']))
    await fsaDirectory(handle).write('body.gdt', strToU8('one\r\n'))
    const storage = new MemoryStorage()
    const platform = createPlatform({ storage })
    const [opened] = await platform.files.openHandles([handle])
    let entries: ReadonlyMap<string, Uint8Array> | undefined
    const saved = await platform.files.save(
      { ...opened!, bytes: zip({ mimetype: DOC, ...MANIFEST, 'body.gdt': 'two\n' }) },
      { onEntries: (written) => (entries = written) },
    )
    // handed to the caller only: the save's result keeps none of them
    expect(platform.files.lastSaveResult(saved.id)).not.toHaveProperty('entries')
    expect(strFromU8(entries!.get('body.gdt')!)).toBe('two\r\n')
    expect(entries!.get('body.gdt')).toEqual(await fsaDirectory(handle).read('body.gdt'))
    // a later session (a restored tab) recalls the file's handle
    const later = createPlatform({ storage })
    expect(later.files.path?.(opened!.id)).toBeUndefined()
    await later.files.recall!(opened!.id)
    expect(later.files.path?.(opened!.id)).toBe('/w/Report.gladdoc')
  })
})

describe('the project folder kept across visits', () => {
  it('a project folder is remembered, recalled with its permission state, and forgotten', async () => {
    const storage = new MemoryStorage()
    const picked = fsaHandle('project')
    const platform = createPlatform({
      storage,
      pickers: () => ({ showDirectoryPicker: async () => picked }),
    })
    expect(await platform.files.recallProjectFolder?.()).toBeNull()
    const handle = await platform.files.pickProjectFolder?.()
    await platform.files.rememberProjectFolder?.(handle!)
    const later = createPlatform({ storage })
    expect(await later.files.recallProjectFolder?.()).toEqual({ handle: picked, granted: true })
    const asking = Object.assign(fsaHandle('asking'), {
      queryPermission: async () => 'prompt' as PermissionState,
    })
    await later.files.rememberProjectFolder?.(asking)
    expect((await later.files.recallProjectFolder?.())?.granted).toBe(false)
    await later.files.rememberProjectFolder?.(null)
    expect(await later.files.recallProjectFolder?.()).toBeNull()
  })

  it('a file that becomes its folder is saved into the folder from then on, after a restart too', async () => {
    const entries = { mimetype: DOC, ...MANIFEST, 'body.gdt': 'one\n' }
    const folder = fsaHandle('Report.gladdoc')
    const file: BrowserFileHandle & { path: string } = {
      name: 'Report.gladdoc',
      path: '/work/Report.gladdoc',
      getFile: async () => new File([zip(entries) as Uint8Array<ArrayBuffer>], 'Report.gladdoc'),
      createWritable: async () => {
        throw new Error('the file is gone')
      },
      async toFolder(files) {
        if (!files.has('')) return undefined
        const inside = new Map([...files].filter(([name]) => name))
        await writePackageFolder(fsaDirectory(folder), inside)
        return folder
      },
    }
    const storage = new MemoryStorage()
    const platform = createPlatform({ storage })
    const [opened] = await platform.files.openHandles([file])
    const files = unpackPackage(opened!.bytes)
    // where the system cannot, the document stays its file
    expect(await platform.files.toFolder!(opened!.id, file.path, files)).toBe(false)
    expect(await platform.files.toFolder!('unknown', file.path, files)).toBe(false)
    const whole = new Map([['', opened!.bytes], ...files])
    // the document was saved as another file meanwhile
    expect(await platform.files.toFolder!(opened!.id, '/work/Old.gladdoc', whole)).toBe(false)
    expect(await platform.files.toFolder!(opened!.id, file.path, whole)).toBe(true)
    expect((await platform.files.recent())[0]!.form).toBe('folder')
    for (const [text, later] of [
      ['two\n', platform],
      ['three\n', createPlatform({ storage })],
    ] as const) {
      const saved = await later.files.save({
        ...opened!,
        bytes: zip({ ...entries, 'body.gdt': text }),
      })
      expect(saved.form).toBe('folder')
      expect(strFromU8(await fsaDirectory(folder).read('body.gdt'))).toBe(text)
    }
  })

  it('a package folder opened as the project and as a document keeps an id of its own', async () => {
    const report = fsaHandle('Report.gladdoc')
    report.isSameEntry = async (other) => other === report
    const entries = { mimetype: DOC, ...MANIFEST, 'body.gdt': 'one\n' }
    await writePackageFolder(fsaDirectory(report), unpackPackage(zip(entries)))
    const storage = new MemoryStorage()
    const platform = createPlatform({ storage })
    await platform.files.rememberProjectFolder?.(report)
    const [opened] = await platform.files.openHandles([report])
    const other = fsaHandle('source')
    await platform.files.rememberProjectFolder?.(other)
    await createPlatform({ storage }).files.save({
      ...opened!,
      bytes: zip({ ...entries, 'body.gdt': 'two\n' }),
    })
    expect(await fsaDirectory(other).list()).toEqual([])
    expect(strFromU8(await fsaDirectory(report).read('body.gdt'))).toBe('two\n')
    expect((await platform.files.recallProjectFolder?.())?.handle).toBe(other)
  })
})
