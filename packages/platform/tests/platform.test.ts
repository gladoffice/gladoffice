// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import {
  copyOfficeFile,
  createPlatform,
  SavePersistenceError,
  setDialogHost,
} from '../src/platform'
import {
  isPlatformCancellation,
  PlatformCancelledError,
  UnsupportedCapabilityError,
} from '../src/errors'
import { equalFileContent, PART } from '../src/storage'
import { CloningStorage, MemoryStorage } from './memory-storage'
import { mimeTypeForName, pickerTypes, safeDownloadName } from '../src/browser'
import type { BrowserFileHandle, OfficeFile, StoredFile } from '../src/types'

const bytes = [0, 255, 128, 80, 75, 3, 4]
function file(overrides: Partial<OfficeFile> = {}): OfficeFile {
  return {
    id: 'document-1',
    name: 'original.docx',
    bytes: new Uint8Array(bytes),
    mimeType: mimeTypeForName('original.docx'),
    lastModified: 10,
    ...overrides,
  }
}
function browserFile(name = 'original.docx', data = bytes) {
  return new File([new Uint8Array(data)], name, { lastModified: 10 })
}
function fixture() {
  const storage = new MemoryStorage()
  const download = vi.fn<(file: OfficeFile) => Promise<void>>().mockResolvedValue(undefined)
  let count = 0
  const platform = createPlatform({
    storage,
    download,
    pickers: () => ({}),
    createId: () => `id-${++count}`,
    now: () => 100,
  })
  return { storage, download, platform }
}
function mockHandle(name = 'original.docx') {
  const writer = {
    write: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    abort: vi.fn().mockResolvedValue(undefined),
  }
  const handle: BrowserFileHandle = {
    name,
    getFile: vi.fn().mockResolvedValue(browserFile(name)),
    createWritable: vi.fn().mockResolvedValue(writer),
    queryPermission: vi.fn().mockResolvedValue('granted'),
    requestPermission: vi.fn().mockResolvedValue('granted'),
  }
  handle.isSameEntry = vi.fn(async (other) => other === handle)
  return { handle, writer }
}

describe('browser platform', () => {
  it.each(['docx', 'docm', 'dotx', 'dotm'])(
    'rejects a renamed %s output family before opening a writer',
    async (extension) => {
      const { storage } = fixture()
      const { handle, writer } = mockHandle('wrong.pdf')
      const platform = createPlatform({
        storage,
        pickers: () => ({ showSaveFilePicker: async () => handle }),
      })
      const input = {
        ...file(),
        name: `source.${extension}`,
        mimeType: mimeTypeForName(`source.${extension}`),
      }
      await expect(platform.files.save(input, { saveAs: true })).rejects.toMatchObject({
        code: 'wrong-extension',
      })
      expect(handle.createWritable).not.toHaveBeenCalled()
      expect(writer.write).not.toHaveBeenCalled()
      expect(await platform.files.get(input.id)).toBeUndefined()
    },
  )

  it('a wrong extension rejects with a stable code and the extension to use', async () => {
    const { storage } = fixture()
    const { handle } = mockHandle('report.txt')
    const platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    const input = { ...file(), name: 'report.docx' }
    await expect(
      platform.files.save(input, { saveAs: true, extensions: ['docx', 'docm'] }),
    ).rejects.toMatchObject({ code: 'wrong-extension', params: { extension: 'docx' } })
    // without a chosen format, the source's own extension is the one to keep
    await expect(platform.files.save(input, { saveAs: true })).rejects.toMatchObject({
      code: 'wrong-extension',
      params: { extension: 'docx' },
    })
  })

  it.each(['doc', 'odt', 'rtf'])(
    'rejects a renamed %s output before opening a writer',
    async (extension) => {
      const { storage } = fixture()
      const { handle, writer } = mockHandle('wrong.docx')
      const platform = createPlatform({
        storage,
        pickers: () => ({ showSaveFilePicker: async () => handle }),
      })
      const input = { ...file(), name: `source.${extension}` }
      await expect(platform.files.save(input, { saveAs: true })).rejects.toMatchObject({
        code: 'wrong-extension',
      })
      expect(handle.createWritable).not.toHaveBeenCalled()
      expect(writer.write).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['a macro workbook', 'book.xlsm', 'book.xlsx'],
    ['a deck', 'deck.pptx', 'deck.pdf'],
    ['a PDF', 'paper.pdf', 'paper.docx'],
  ])('rejects %s saved under another extension before opening a writer', async (_, from, to) => {
    const { storage } = fixture()
    const { handle, writer } = mockHandle(to)
    const platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    const input = { ...file(), name: from, mimeType: mimeTypeForName(from) }
    await expect(platform.files.save(input, { saveAs: true })).rejects.toMatchObject({
      code: 'wrong-extension',
    })
    expect(handle.createWritable).not.toHaveBeenCalled()
    expect(writer.write).not.toHaveBeenCalled()
  })

  it('rejects a workbook saved under a .csv name before opening a writer', async () => {
    const { storage } = fixture()
    const { handle } = mockHandle('People.CSV')
    const platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    // xlsx bytes start with a zip header, never plain text
    const input = { ...file(), name: 'People.xlsx', bytes: new Uint8Array([80, 75, 3, 4, 0, 0]) }
    await expect(platform.files.save(input, { saveAs: true })).rejects.toMatchObject({
      code: 'wrong-extension',
      message: expect.stringContaining('does not convert'),
    })
    expect(handle.createWritable).not.toHaveBeenCalled()
  })

  it('rejects a .glad design saved under a .pdf name before opening a writer', async () => {
    const { storage } = fixture()
    const wrong = mockHandle('poster.pdf')
    const right = mockHandle('Poster.GLAD')
    const picker = vi.fn().mockResolvedValueOnce(wrong.handle).mockResolvedValueOnce(right.handle)
    const platform = createPlatform({ storage, pickers: () => ({ showSaveFilePicker: picker }) })
    // a design is a package of its own: the PDF editor cannot read it
    const input = {
      ...file(),
      name: 'poster.glad',
      bytes: new Uint8Array([80, 75, 3, 4, 0]),
      mimeType: mimeTypeForName('poster.glad'),
    }
    await expect(platform.files.save(input, { saveAs: true })).rejects.toMatchObject({
      code: 'wrong-extension',
      params: { extension: 'glad' },
    })
    expect(wrong.handle.createWritable).not.toHaveBeenCalled()
    expect(await platform.files.get(input.id)).toBeUndefined()
    // its own extension, in any case, is written
    const saved = await platform.files.save(input, { saveAs: true })
    expect(saved.name).toBe('Poster.GLAD')
    expect(right.writer.write).toHaveBeenCalledWith(input.bytes)
  })

  it('Save As onto a file known under another id leaves that id no handle', async () => {
    // A.docx saved as B.docx, which another tab shows: B's tab must not keep writing the same
    // file under its own id and history (docs/spec/shell.md, Saving)
    const { storage } = fixture()
    const b = mockHandle('b.docx')
    const save = vi.fn(async () => b.handle)
    let ids = 0
    const platform = createPlatform({
      storage,
      createId: () => `id-${++ids}`,
      pickers: () => ({ showOpenFilePicker: async () => [b.handle], showSaveFilePicker: save }),
    })
    const [opened] = await platform.files.open()
    expect(opened!.id).toBe('id-1')
    await platform.files.save({ ...file(), name: 'a.docx' }, { saveAs: true })
    expect(save).toHaveBeenCalledTimes(1)
    // opening B again finds the one id that writes it now
    const fresh = () =>
      createPlatform({
        storage,
        createId: () => 'id-new',
        pickers: () => ({ showOpenFilePicker: async () => [b.handle] }),
      }).files.open()
    expect((await fresh())[0]!.id).toBe('document-1')
    // B's tab saving as before is asked where, never written over unasked; picking the file
    // again takes it back
    await platform.files.save({ ...opened!, bytes: new Uint8Array([1]) }, {})
    expect(save).toHaveBeenCalledTimes(2)
    expect((await fresh())[0]!.id).toBe('id-1')
  })

  it('a Save in another window whose file a Save As took asks where', async () => {
    // window A opened B.docx; window B saved another document as B.docx (same storage)
    const { storage } = fixture()
    const b = mockHandle('b.docx')
    const save = vi.fn(async () => b.handle)
    const windowA = createPlatform({
      storage,
      createId: () => 'id-a',
      pickers: () => ({ showOpenFilePicker: async () => [b.handle], showSaveFilePicker: save }),
    })
    const [opened] = await windowA.files.open()
    const windowB = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => b.handle }),
    })
    await windowB.files.save({ ...file(), name: 'a.docx' }, { saveAs: true })
    await windowA.files.save({ ...opened!, bytes: new Uint8Array([1]) }, {})
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('a plain Save that picks its destination takes it over too, and says it picked', async () => {
    // a dropped file has no handle: Save opens the picker, and the user picks B.docx
    const { storage } = fixture()
    const b = mockHandle('b.docx')
    let ids = 0
    const platform = createPlatform({
      storage,
      createId: () => `id-${++ids}`,
      pickers: () => ({
        showOpenFilePicker: async () => [b.handle],
        showSaveFilePicker: async () => b.handle,
      }),
    })
    const [opened] = await platform.files.open()
    await platform.files.save({ ...file(), name: 'a.docx' }, {})
    expect(platform.files.lastSaveResult('document-1')).toMatchObject({ picked: true })
    expect(await storage.get('handles', opened!.id)).toBeUndefined()
    // a Save to the file it already writes picked nothing
    await platform.files.save({ ...file(), name: 'b.docx' }, {})
    expect(platform.files.lastSaveResult('document-1')?.picked).toBeUndefined()
  })

  it('lets plain text take another extension', async () => {
    const { storage } = fixture()
    const { handle, writer } = mockHandle('script.py')
    const platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    const input = {
      ...file(),
      name: 'Untitled.txt',
      bytes: new TextEncoder().encode('print(1)\n'),
      mimeType: 'text/plain',
    }
    const saved = await platform.files.save(input, { saveAs: true })
    expect(saved.name).toBe('script.py')
    expect(writer.write).toHaveBeenCalledWith(input.bytes)
  })

  it('Save As with a chosen format restricts the picker and rejects another extension before writing', async () => {
    const { storage } = fixture()
    const wrong = mockHandle('notes.docx')
    const right = mockHandle('Notes.MARKDOWN')
    const picker = vi.fn().mockResolvedValueOnce(wrong.handle).mockResolvedValueOnce(right.handle)
    const platform = createPlatform({ storage, pickers: () => ({ showSaveFilePicker: picker }) })
    const input = {
      ...file(),
      name: 'notes.md',
      bytes: new TextEncoder().encode('# Notes'),
      mimeType: 'text/markdown',
    }
    await expect(
      platform.files.save(input, { saveAs: true, extensions: ['md', 'markdown'] }),
    ).rejects.toMatchObject({ code: 'wrong-extension', message: expect.stringContaining('.md') })
    expect(picker).toHaveBeenLastCalledWith({
      suggestedName: 'notes.md',
      types: [{ description: 'Files', accept: { 'text/markdown': ['.md', '.markdown'] } }],
    })
    expect(wrong.handle.createWritable).not.toHaveBeenCalled()
    expect(await platform.files.get(input.id)).toBeUndefined()
    // a matching extension, in any case, is written
    const saved = await platform.files.save(input, { saveAs: true, extensions: ['md', 'markdown'] })
    expect(saved.name).toBe('Notes.MARKDOWN')
    expect(right.writer.write).toHaveBeenCalledWith(input.bytes)
  })

  it('save says when its picker opens and when it writes, in that order', async () => {
    const { storage } = fixture()
    const events: string[] = []
    const { handle, writer } = mockHandle('report.docx')
    writer.write.mockImplementation(async () => void events.push('write'))
    const platform = createPlatform({
      storage,
      pickers: () => ({
        showSaveFilePicker: async () => {
          events.push('picker')
          return handle
        },
      }),
    })
    const options = {
      saveAs: true,
      onPick: () => events.push('onPick'),
      onWrite: () => events.push('onWrite'),
    }
    await platform.files.save({ ...file(), name: 'report.docx' }, options)
    expect(events).toEqual(['onPick', 'picker', 'onWrite', 'write'])
    // a save to its known file opens no picker
    events.length = 0
    await platform.files.save({ ...file(), name: 'report.docx' }, { ...options, saveAs: false })
    expect(events).toEqual(['onWrite', 'write'])
  })

  it('Save As opens the picker before any await', () => {
    const { storage } = fixture()
    const picker = vi.fn(() => new Promise<BrowserFileHandle>(() => {}))
    const platform = createPlatform({ storage, pickers: () => ({ showSaveFilePicker: picker }) })
    // the browser's user activation lasts only for the click's own task: the picker must be
    // asked synchronously, inside the call
    void platform.files.save(file(), { saveAs: true })
    expect(picker).toHaveBeenCalledOnce()
    void platform.files.export({ ...file(), id: 'e', name: 'a.pdf', mimeType: 'application/pdf' })
    expect(picker).toHaveBeenCalledTimes(2)
  })

  it('a save picker that aborts at once falls back to a download and says so', async () => {
    // Chrome on Linux with a broken file-chooser portal: AbortError within milliseconds
    const { storage, download } = fixture()
    const failing = vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError'))
    const platform = createPlatform({
      storage,
      download,
      pickers: () => ({ showSaveFilePicker: failing }),
      now: () => 100,
    })
    const saved = await platform.files.save(file(), { saveAs: true })
    expect(failing).toHaveBeenCalledOnce()
    expect(download).toHaveBeenCalledWith(expect.objectContaining({ name: 'original.docx' }))
    expect(platform.files.lastSaveResult(saved.id)).toMatchObject({
      method: 'download',
      pickerFailed: true,
    })
  })

  it('an export whose picker aborts at once is downloaded and says so', async () => {
    const { storage, download } = fixture()
    const failing = vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError'))
    const platform = createPlatform({
      storage,
      download,
      pickers: () => ({ showSaveFilePicker: failing }),
      now: () => 100,
    })
    const pdf = { ...file(), id: 'e', name: 'a.pdf', mimeType: 'application/pdf' }
    expect(await platform.files.export(pdf)).toBe('picker-failed')
    expect(download).toHaveBeenCalledWith(expect.objectContaining({ name: 'a.pdf' }))
  })

  it('a picker closed after the dialog showed stays a cancel', async () => {
    const { storage, download } = fixture()
    let clock = 0
    const closed = vi.fn(async () => {
      clock += 2000
      throw new DOMException('User cancelled', 'AbortError')
    })
    const platform = createPlatform({
      storage,
      download,
      pickers: () => ({ showSaveFilePicker: closed }),
      now: () => clock,
    })
    await expect(platform.files.save(file(), { saveAs: true })).rejects.toBeInstanceOf(
      PlatformCancelledError,
    )
    await expect(
      platform.files.export({ ...file(), id: 'e', name: 'a.pdf', mimeType: 'application/pdf' }),
    ).rejects.toSatisfy(isPlatformCancellation)
    expect(download).not.toHaveBeenCalled()
  })

  it('a chosen format applies to plain text outputs too, and the download keeps the given name', async () => {
    const { storage, download, platform } = fixture()
    const input = { ...file(), name: 'notes.txt', mimeType: 'text/plain' }
    const saved = await platform.files.save(input, { saveAs: true, extensions: ['txt'] })
    expect(saved.name).toBe('notes.txt')
    expect(download).toHaveBeenCalledOnce()
    const { handle } = mockHandle('notes.html')
    const picking = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    await expect(
      picking.files.save(input, { saveAs: true, extensions: ['txt'] }),
    ).rejects.toMatchObject({ code: 'wrong-extension' })
    expect(handle.createWritable).not.toHaveBeenCalled()
  })

  it('exports a file to a chosen place without adding it to recents or recovery', async () => {
    const { storage } = fixture()
    const { handle, writer } = mockHandle('poster.png')
    const picker = vi.fn(async () => handle)
    const platform = createPlatform({ storage, pickers: () => ({ showSaveFilePicker: picker }) })
    const png = {
      id: 'x',
      name: 'poster.png',
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]),
      mimeType: 'image/png',
      lastModified: 1,
    }
    expect(await platform.files.export(png)).toBe('file-system')
    expect(picker).toHaveBeenCalledWith({
      suggestedName: 'poster.png',
      types: [{ description: 'Files', accept: { 'image/png': ['.png'] } }],
    })
    expect(writer.write).toHaveBeenCalledWith(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]))
    expect(await platform.files.recent()).toEqual([])
  })

  it('exports by download where there is no save picker, and reports a closed picker', async () => {
    const { platform, download } = fixture()
    const svg = {
      id: 'y',
      name: 'logo.svg',
      bytes: new Uint8Array([3]),
      mimeType: 'image/svg+xml',
      lastModified: 1,
    }
    expect(await platform.files.export(svg)).toBe('download')
    expect(download).toHaveBeenCalledWith(expect.objectContaining({ name: 'logo.svg' }))
    expect(await platform.files.recent()).toEqual([])
    const cancel = vi.fn().mockRejectedValue(new DOMException('User cancelled', 'AbortError'))
    let clock = 0
    const picky = createPlatform({
      storage: new MemoryStorage(),
      pickers: () => ({ showSaveFilePicker: cancel }),
      now: () => (clock += 1000),
    })
    await expect(picky.files.export(svg)).rejects.toSatisfy(isPlatformCancellation)
  })

  it.each([
    ['a PDF', 'report.pdf', 'application/pdf', [37, 80, 68, 70, 0], 'report.docx', 'pdf'],
    ['a picture', 'poster.png', 'image/png', [137, 80, 78, 71, 0], 'poster.pdf', 'png'],
    // a design is a ZIP package of its own: no other editor reads it
    [
      'a design',
      'poster.glad',
      mimeTypeForName('poster.glad'),
      [80, 75, 3, 4, 0],
      'poster.pdf',
      'glad',
    ],
  ])(
    'rejects %s exported under another extension before opening a writer',
    async (_, from, mimeType, data, to, extension) => {
      const { storage } = fixture()
      const { handle, writer } = mockHandle(to)
      const picker = vi.fn(async () => handle)
      const platform = createPlatform({ storage, pickers: () => ({ showSaveFilePicker: picker }) })
      const exported = {
        id: 'x',
        name: from,
        bytes: new Uint8Array(data),
        mimeType,
        lastModified: 1,
      }
      await expect(platform.files.export(exported)).rejects.toMatchObject({
        code: 'wrong-extension',
        params: { extension },
        message: `Choose a filename ending in .${extension}. Changing the extension does not convert this file.`,
      })
      // the picker offers only the exported format
      expect(picker).toHaveBeenCalledWith({
        suggestedName: from,
        types: [{ description: 'Files', accept: { [mimeType]: [`.${extension}`] } }],
      })
      expect(handle.createWritable).not.toHaveBeenCalled()
      expect(writer.write).not.toHaveBeenCalled()
    },
  )

  it('a name refused for its extension leaves no empty file behind', async () => {
    const { storage } = fixture()
    /** what the picker gave: `data` is what the file holds, none in what Chromium made */
    const picked = (data: number[]) => {
      const { handle } = mockHandle('report.txt')
      const remove = vi.fn(async () => {})
      handle.getFile = async () => browserFile('report.txt', data)
      return { handle: Object.assign(handle, { remove }), remove }
    }
    const refused = { code: 'wrong-extension' }
    const made = picked([])
    const platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => made.handle }),
    })
    await expect(platform.files.export(file())).rejects.toMatchObject(refused)
    expect(made.remove).toHaveBeenCalledTimes(1)
    await expect(platform.files.save(file(), { saveAs: true })).rejects.toMatchObject(refused)
    expect(made.remove).toHaveBeenCalledTimes(2)
    // the reason still shows when the file cannot be removed
    made.remove.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
    await expect(platform.files.export(file())).rejects.toMatchObject(refused)

    // a file with content stays, and so does an empty one the tab itself was opened from
    const full = picked([1])
    const own = picked([])
    const other = createPlatform({
      storage,
      pickers: () => ({
        showSaveFilePicker: async () => full.handle,
        showOpenFilePicker: async () => [own.handle],
      }),
    })
    await expect(other.files.export(file())).rejects.toMatchObject(refused)
    expect(full.remove).not.toHaveBeenCalled()
    const [opened] = await other.files.open()
    await expect(other.files.save({ ...file(), id: opened!.id })).rejects.toMatchObject(refused)
    expect(own.remove).not.toHaveBeenCalled()
  })

  it('exports under the format’s own extension in any case, and either spelling of JPEG', async () => {
    const { storage } = fixture()
    for (const [from, to] of [
      ['report.pdf', 'Report.PDF'],
      ['photo.jpg', 'photo.jpeg'],
      ['photo.jpg', 'Photo.JPG'],
    ] as const) {
      const { handle, writer } = mockHandle(to)
      const platform = createPlatform({
        storage,
        pickers: () => ({ showSaveFilePicker: async () => handle }),
      })
      const exported = {
        id: 'x',
        name: from,
        bytes: new Uint8Array([0, 1, 2]),
        mimeType: mimeTypeForName(from),
        lastModified: 1,
      }
      expect(await platform.files.export(exported)).toBe('file-system')
      expect(writer.write).toHaveBeenCalledWith(exported.bytes)
    }
  })

  it.each([
    ['a CSV', 'data.csv', 'text/csv', 'data.xlsx', 'csv', ['.csv']],
    ['an HTML page', 'page.html', 'text/html', 'page.docx', 'html', ['.html', '.htm']],
    ['a Markdown file', 'notes.md', 'text/markdown', 'notes.txt', 'md', ['.md', '.markdown']],
    ['an SVG', 'logo.svg', 'image/svg+xml', 'logo.png', 'svg', ['.svg']],
  ])(
    'rejects %s exported under another extension, though it is plain text',
    async (_, from, mimeType, to, extension, accepted) => {
      const { storage } = fixture()
      const { handle, writer } = mockHandle(to)
      const picker = vi.fn(async () => handle)
      const platform = createPlatform({ storage, pickers: () => ({ showSaveFilePicker: picker }) })
      // an export is a format the user chose: only Save lets plain text take any name
      const exported = {
        id: 'x',
        name: from,
        bytes: new TextEncoder().encode('a,b\n'),
        mimeType,
        lastModified: 1,
      }
      await expect(platform.files.export(exported)).rejects.toMatchObject({
        code: 'wrong-extension',
        params: { extension },
      })
      expect(picker).toHaveBeenCalledWith({
        suggestedName: from,
        types: [{ description: 'Files', accept: { [mimeType]: accepted } }],
      })
      expect(handle.createWritable).not.toHaveBeenCalled()
      expect(writer.write).not.toHaveBeenCalled()
    },
  )

  it('exports plain text under either spelling of its extension', async () => {
    const { storage } = fixture()
    for (const [from, to] of [
      ['page.html', 'Page.HTM'],
      ['notes.md', 'notes.markdown'],
    ] as const) {
      const { handle, writer } = mockHandle(to)
      const platform = createPlatform({
        storage,
        pickers: () => ({ showSaveFilePicker: async () => handle }),
      })
      const exported = {
        id: 'x',
        name: from,
        bytes: new TextEncoder().encode('text'),
        mimeType: mimeTypeForName(from),
        lastModified: 1,
      }
      expect(await platform.files.export(exported)).toBe('file-system')
      expect(writer.write).toHaveBeenCalledWith(exported.bytes)
    }
  })

  it('a file whose last part is no extension exports with no type filter, under any name', async () => {
    const { storage } = fixture()
    for (const name of [
      'Contract v2.1 signed',
      'x.code-workspace',
      '.clang-format',
      'main.c++',
      'a.muchlongerthansixteen',
    ]) {
      const { handle, writer } = mockHandle('renamed')
      const picker = vi.fn(async () => handle)
      const platform = createPlatform({ storage, pickers: () => ({ showSaveFilePicker: picker }) })
      const exported = { ...file(), id: 'x', name }
      expect(await platform.files.export(exported)).toBe('file-system')
      expect(picker).toHaveBeenCalledWith({ suggestedName: name })
      expect(writer.write).toHaveBeenCalledWith(exported.bytes)
    }
  })

  it('does not open storage or invoke permissions during construction', () => {
    const storage = { get: vi.fn(), all: vi.fn(), keys: vi.fn(), write: vi.fn(), update: vi.fn() }
    const pickers = vi.fn(() => ({}))
    createPlatform({ storage, pickers })
    expect(storage.get).not.toHaveBeenCalled()
    expect(storage.write).not.toHaveBeenCalled()
    expect(pickers).not.toHaveBeenCalled()
  })

  it('forgetting files removes them from recents and their handles', async () => {
    const { platform, storage } = fixture()
    const kept = await platform.files.fromFile(browserFile())
    const gone = await platform.files.fromFile(browserFile())
    await storage.write([{ store: 'handles', key: gone.id, value: { id: gone.id } }])
    await platform.files.forget([gone.id])
    expect((await platform.files.recent()).map((file) => file.id)).toEqual([kept.id])
    expect(await platform.files.get(gone.id)).toBeUndefined()
    expect(await storage.get('handles', gone.id)).toBeUndefined()
  })

  it('opens and reads a file without one more copy of its bytes', async () => {
    const { platform, storage } = fixture()
    const { handle } = mockHandle()
    const stored = async (id: string) => (await storage.get<StoredFile>('files', id))!.file.bytes
    const dropped = await platform.files.fromFile(browserFile())
    const [picked] = await platform.files.openHandles([handle])
    for (const opened of [dropped, picked!]) {
      // this storage hands out what it holds, where IndexedDB hands out a clone
      expect(opened.bytes).toBe(await stored(opened.id))
      expect((await platform.files.get(opened.id))!.bytes).toBe(await stored(opened.id))
    }
    await platform.autosave.put(dropped)
    const kept = (await storage.get<OfficeFile>('autosaves', dropped.id))!.bytes
    // a recovery copy is a snapshot of bytes the editor goes on changing
    expect(kept).not.toBe(dropped.bytes)
    expect((await platform.autosave.get(dropped.id))!.bytes).toBe(kept)
    expect((await platform.autosave.list())[0]!.bytes).toBe(kept)
  })

  it('a save makes one snapshot of the bytes', async () => {
    const { platform, storage, download } = fixture()
    const { handle, writer } = mockHandle()
    const [opened] = await platform.files.openHandles([handle])
    const saved = await platform.files.save({ ...opened!, bytes: new Uint8Array([1, 2]) })
    expect(writer.write.mock.calls[0]![0]).toBe(saved.bytes)
    expect(platform.files.lastSaveResult(saved.id)!.file.bytes).toBe(saved.bytes)
    expect((await storage.get<StoredFile>('files', saved.id))!.file.bytes).toBe(saved.bytes)
    const input = file()
    const downloaded = await platform.files.save(input)
    expect(downloaded.bytes).not.toBe(input.bytes)
    expect(download.mock.calls[0]![0].bytes).toBe(downloaded.bytes)
  })

  it('a file over 4 MiB is saved and kept for recovery without a copy of its bytes', async () => {
    const { platform, storage } = fixture()
    const large = file({ bytes: new Uint8Array(PART + 1) })
    // compared here: `toBe` would print both arrays when it fails, for two minutes
    const own = (held: OfficeFile) => held.bytes === large.bytes
    await platform.autosave.put(large)
    expect(own((await storage.get<OfficeFile>('autosaves', large.id))!)).toBe(true)
    expect(own(await platform.files.save(large))).toBe(true)
    expect(own((await storage.get<StoredFile>('files', large.id))!.file)).toBe(true)
  })

  it('preserves original binary bytes and isolates caller mutations', async () => {
    const platform = createPlatform({ storage: new CloningStorage(), pickers: () => ({}) })
    const imported = await platform.files.fromFile(browserFile())
    expect(imported.bytes).toEqual(new Uint8Array(bytes))
    expect(imported.mimeType).toContain('wordprocessingml')
    imported.bytes[0] = 99
    const read = await platform.files.get(imported.id)
    expect(read?.bytes).toEqual(new Uint8Array(bytes))
    read!.bytes[1] = 22
    expect((await platform.files.get(imported.id))?.bytes).toEqual(new Uint8Array(bytes))
  })

  it('reuses an imported File object without merging unrelated same-name files', async () => {
    const { platform } = fixture()
    const original = browserFile()
    const first = await platform.files.fromFile(original)
    const second = await platform.files.fromFile(original)
    const distinct = await platform.files.fromFile(browserFile())
    expect(first.id).toBe(second.id)
    expect(distinct.id).not.toBe(first.id)
  })

  it('input fallback returns cancellation with no phantom recent file', async () => {
    const { storage } = fixture()
    const inputFiles = vi.fn().mockResolvedValue([])
    const platform = createPlatform({ storage, pickers: () => ({}), inputFiles })
    expect(await platform.files.open({ multiple: true, accept: ['.pdf'] })).toEqual([])
    expect(inputFiles).toHaveBeenCalledWith({ multiple: true, accept: ['.pdf'] })
    expect(await platform.files.recent()).toEqual([])
  })

  it('reports picker cancellation without an error or modifying state', async () => {
    const { storage } = fixture()
    const cancel = vi.fn().mockRejectedValue(new DOMException('User cancelled', 'AbortError'))
    // the user closes the dialog a while after it showed
    let clock = 0
    const platform = createPlatform({
      storage,
      pickers: () => ({ showOpenFilePicker: cancel, showSaveFilePicker: cancel }),
      now: () => (clock += 1000),
    })
    expect(await platform.files.open()).toEqual([])
    expect(cancel).toHaveBeenCalledWith({ multiple: false })
    await expect(platform.files.save(file(), { saveAs: true })).rejects.toBeInstanceOf(
      PlatformCancelledError,
    )
    expect(await platform.files.recent()).toEqual([])
  })

  it.each([
    ['file input', false],
    ['native picker', true],
  ])('a file picked with record false never becomes a recent file (%s)', async (_, native) => {
    const { storage } = fixture()
    const { handle } = mockHandle('photo.png')
    const platform = createPlatform({
      storage,
      pickers: () => (native ? { showOpenFilePicker: async () => [handle] } : {}),
      inputFiles: async () => [browserFile('photo.png')],
    })
    const [picked] = await platform.files.open({ accept: ['.png'], record: false })
    expect(picked).toMatchObject({ name: 'photo.png' })
    expect(await platform.files.recent()).toEqual([])
    expect(await platform.files.get(picked!.id)).toBeUndefined()
    expect(storage.stores.get('handles')?.size ?? 0).toBe(0)
  })

  it('deduplicates repeated native opens by handle identity', async () => {
    const { storage } = fixture()
    const { handle } = mockHandle()
    let nextId = 0
    const platform = createPlatform({
      storage,
      createId: () => String(++nextId),
      pickers: () => ({ showOpenFilePicker: async () => [handle] }),
    })
    const [first] = await platform.files.open()
    const [again] = await platform.files.open()
    expect(again!.id).toBe(first!.id)
    expect(await platform.files.recent()).toHaveLength(1)
  })

  it('writes native bytes unchanged and commits only after close', async () => {
    const { storage } = fixture()
    const { handle, writer } = mockHandle()
    let finish!: () => void
    writer.close.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const platform = createPlatform({
      storage,
      now: () => 123,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    const source = file()
    const promise = platform.files.save(source, { saveAs: true })
    source.bytes.fill(22)
    await vi.waitFor(() => expect(writer.close).toHaveBeenCalled())
    expect(await platform.files.get(source.id)).toBeUndefined()
    finish()
    const saved = await promise
    expect(writer.write).toHaveBeenCalledWith(new Uint8Array(bytes))
    expect(saved.bytes).toEqual(new Uint8Array(bytes))
    expect(saved.lastModified).toBe(123)
    expect(platform.files.lastSaveResult(saved.id)?.method).toBe('file-system')
    // read once: every copy a Save As writes has its own id, so a kept result would pile up
    expect(platform.files.lastSaveResult(saved.id)).toBeUndefined()
  })

  it('Save As retargets the handle and then ordinary Save reuses it', async () => {
    const { storage } = fixture()
    const { handle, writer } = mockHandle('renamed.docx')
    const picker = vi.fn().mockResolvedValue(handle)
    const platform = createPlatform({ storage, pickers: () => ({ showSaveFilePicker: picker }) })
    const saved = await platform.files.save(file(), { saveAs: true })
    expect(saved.name).toBe('renamed.docx')
    await platform.files.save({ ...saved, bytes: new Uint8Array([1, 2, 3]) })
    expect(picker).toHaveBeenCalledTimes(1)
    expect(writer.write).toHaveBeenCalledTimes(2)
  })

  it('does not overwrite an old native target after Save As falls back to download', async () => {
    const { storage, download } = fixture()
    const { handle, writer } = mockHandle()
    let native = true
    const platform = createPlatform({
      storage,
      download,
      pickers: () => (native ? { showSaveFilePicker: async () => handle } : {}),
    })
    const saved = await platform.files.save(file(), { saveAs: true })
    native = false
    await platform.files.save(saved, { saveAs: true })
    await platform.files.save(saved)
    expect(writer.write).toHaveBeenCalledTimes(1)
    expect(download).toHaveBeenCalledTimes(2)
    expect(await storage.get('handles', saved.id)).toBeUndefined()
  })

  it('reads the stored native handle after a platform restart', async () => {
    const { storage } = fixture()
    const { handle, writer } = mockHandle()
    const first = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    await first.files.save(file(), { saveAs: true })
    const second = createPlatform({ storage, pickers: () => ({}) })
    await second.files.save(file())
    expect(writer.write).toHaveBeenCalledTimes(2)
  })

  it('does not download or overwrite recovery after denied native permission', async () => {
    const { storage, download } = fixture()
    const { handle, writer } = mockHandle()
    vi.mocked(handle.queryPermission!).mockResolvedValue('prompt')
    vi.mocked(handle.requestPermission!).mockResolvedValue('denied')
    const platform = createPlatform({
      storage,
      download,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    await platform.autosave.put(file())
    await expect(platform.files.save(file(), { saveAs: true })).rejects.toMatchObject({
      code: 'permission-denied',
    })
    expect(writer.write).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(await platform.autosave.get(file().id)).toEqual(file())
  })

  it('aborts an incomplete native write and retains old recents/recovery', async () => {
    const { storage } = fixture()
    const { handle, writer } = mockHandle()
    writer.write.mockRejectedValue(new Error('Device disconnected'))
    const platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    await platform.autosave.put(file())
    await expect(platform.files.save(file(), { saveAs: true })).rejects.toThrow(
      'Device disconnected',
    )
    expect(writer.abort).toHaveBeenCalledOnce()
    expect(writer.close).not.toHaveBeenCalled()
    expect(await platform.files.get(file().id)).toBeUndefined()
    expect(await platform.autosave.get(file().id)).toEqual(file())
  })

  it('says that a file the browser cannot lock is in use', async () => {
    const { handle } = mockHandle()
    const locked = new DOMException('Failed to create swap file', 'NoModificationAllowedError')
    handle.createWritable = vi.fn().mockRejectedValue(locked)
    const platform = createPlatform({
      storage: fixture().storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    await expect(platform.files.save(file(), { saveAs: true })).rejects.toMatchObject({
      code: 'file-in-use',
    })
  })

  it('does not misreport interrupted writes or storage aborts as user cancellation', async () => {
    const { storage } = fixture()
    const { handle, writer } = mockHandle()
    writer.write.mockRejectedValue(new DOMException('Device interrupted', 'AbortError'))
    const platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => handle }),
    })
    await expect(platform.files.save(file(), { saveAs: true })).rejects.toMatchObject({
      code: 'io-error',
    })
    storage.fail = new DOMException('Transaction aborted', 'AbortError')
    await expect(platform.autosave.put(file())).rejects.toMatchObject({ code: 'io-error' })
  })

  it('explicitly distinguishes download initiation from an in-place save', async () => {
    const { platform, download } = fixture()
    const saved = await platform.files.save(file())
    expect(download).toHaveBeenCalledExactlyOnceWith(saved)
    expect(platform.files.lastSaveResult(saved.id)).toEqual({
      file: saved,
      method: 'download',
      persistedLocally: true,
    })
  })

  it('preserves a typed-array slice rather than its entire backing buffer', async () => {
    const { platform, download } = fixture()
    const backing = new Uint8Array([9, 8, 1, 2, 3, 7])
    await platform.files.save(file({ bytes: backing.subarray(2, 5) }))
    expect(download.mock.calls[0]![0].bytes).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('a failed read or write carries the browser detail apart from the operation', async () => {
    const { platform, storage } = fixture()
    storage.fail = new Error('Disk unplugged')
    await expect(platform.autosave.put(file())).rejects.toMatchObject({
      code: 'io-error',
      params: { detail: 'Disk unplugged' },
    })
  })

  it('surfaces local quota errors even after external download starts', async () => {
    const { platform, storage, download } = fixture()
    await platform.autosave.put(file())
    storage.fail = new DOMException('Full', 'QuotaExceededError')
    await expect(platform.files.save(file())).rejects.toMatchObject({
      name: 'SavePersistenceError',
      code: 'quota-exceeded',
      result: { method: 'download', persistedLocally: false },
    })
    expect(download).toHaveBeenCalledOnce()
    expect(platform.files.lastSaveResult(file().id)?.persistedLocally).toBe(false)
    storage.fail = undefined
    expect(await platform.autosave.get(file().id)).toEqual(file())
  })

  describe('a save with browser storage full', () => {
    const text = (value?: OfficeFile) => value && new TextDecoder().decode(value.bytes)
    /** a file on disk, opened while there was room; `room` is what storage then takes in all */
    async function opened(room: number) {
      let disk = new TextEncoder().encode('opened')
      const handle: BrowserFileHandle = {
        name: 'notes.txt',
        getFile: async () => new File([disk], 'notes.txt', { lastModified: 10 }),
        createWritable: async () => {
          let pending = disk
          return {
            write: async (data: Uint8Array<ArrayBuffer>) => void (pending = data),
            close: async () => void (disk = pending),
          }
        },
        queryPermission: vi.fn().mockResolvedValue('granted'),
      }
      const storage = new MemoryStorage()
      const start = () => createPlatform({ storage, pickers: () => ({}) })
      const [first] = await start().files.openHandles([handle])
      const write = storage.write.bind(storage)
      storage.write = async (mutations) => {
        const files = new Map((await storage.all<StoredFile>('files')).map((f) => [f.id, f.file]))
        for (const { store, key, ...entry } of mutations)
          if (store === 'files')
            if ('value' in entry) files.set(key, (entry.value as StoredFile).file)
            else files.delete(key)
        const used = [...files.values()].reduce((sum, { bytes }) => sum + bytes.length, 0)
        if (used > room) throw new DOMException('Full', 'QuotaExceededError')
        return write(mutations)
      }
      const edit = (value: string) => ({ ...first!, bytes: new TextEncoder().encode(value) })
      return { start, handle, storage, edit, disk: () => new TextDecoder().decode(disk) }
    }

    it('never brings the older copy back after a restart', async () => {
      const { start, storage, edit, disk } = await opened(8)
      const day = edit('opened + a day of work')
      await expect(start().files.save(day)).rejects.toMatchObject({
        name: 'SavePersistenceError',
        code: 'quota-exceeded',
        result: { method: 'file-system', persistedLocally: false },
      })
      expect(disk()).toBe('opened + a day of work')
      expect(await storage.get('files', day.id)).toBeUndefined()
      // the restarted app opens the disk's version, and its Save still writes that file
      const restarted = start()
      const file = await restarted.files.get(day.id)
      expect(text(file)).toBe('opened + a day of work')
      expect(file).toMatchObject({ id: day.id, name: 'notes.txt' })
      await restarted.files.save(edit('short'), { base: file!.bytes }).catch(() => {})
      expect(disk()).toBe('short')
    })

    it('without leave to read the file, a restart has no copy rather than the older one', async () => {
      const { start, handle, edit } = await opened(8)
      const day = edit('opened + a day of work')
      await start()
        .files.save(day)
        .catch(() => {})
      vi.mocked(handle.queryPermission!).mockResolvedValue('prompt')
      expect(await start().files.get(day.id)).toBeUndefined()
    })

    it('keeps the new copy when it fits once the older one is gone', async () => {
      const { start, storage, edit } = await opened(12)
      const write = storage.write
      let calls = 0
      // a browser counts the bytes a transaction adds before those it frees
      storage.write = async (mutations) => {
        if (!calls++) throw new DOMException('Full', 'QuotaExceededError')
        return write(mutations)
      }
      const platform = start()
      const saved = await platform.files.save(edit('opened twice'))
      expect(platform.files.lastSaveResult(saved.id)?.persistedLocally).toBe(true)
      expect(text((await storage.get<StoredFile>('files', saved.id))?.file)).toBe('opened twice')
    })
  })

  it('keeps newer recovery content when an older save completes', async () => {
    const { storage } = fixture()
    let release!: () => void
    const download = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const platform = createPlatform({ storage, download, pickers: () => ({}) })
    await platform.autosave.put(file())
    const saving = platform.files.save(file())
    await vi.waitFor(() => expect(download).toHaveBeenCalled())
    const newer = file({ bytes: new Uint8Array([42]), lastModified: 200 })
    await platform.autosave.put(newer)
    release()
    await saving
    expect(await platform.autosave.get(file().id)).toEqual(newer)
  })

  it('removes recovery atomically when it matches the successfully saved content', async () => {
    const { platform } = fixture()
    await platform.autosave.put(file())
    await platform.files.save(file())
    expect(await platform.autosave.get(file().id)).toBeUndefined()
  })

  it('a save removes the recovery copy it makes obsolete only as its own record is stored', async () => {
    const { platform, storage } = fixture()
    const older = file({ id: 'import', bytes: new Uint8Array([7]) })
    await platform.autosave.put(older)
    storage.fail = new DOMException('Full', 'QuotaExceededError')
    await expect(platform.files.save(file(), { obsolete: [older] })).rejects.toThrow()
    storage.fail = undefined
    expect(await platform.autosave.get('import')).toEqual(older)
    await platform.files.save(file(), { obsolete: [older] })
    expect(await platform.autosave.get('import')).toBeUndefined()
  })

  it('serializes concurrent saves in request order and recovers after failure', async () => {
    const { platform, download } = fixture()
    const order: number[] = []
    download.mockImplementation(async (current) => {
      order.push(current.bytes[0]!)
      if (current.bytes[0] === 2) throw new Error('Once')
    })
    const first = platform.files.save(file({ bytes: new Uint8Array([1]) }))
    const second = platform.files.save(file({ bytes: new Uint8Array([2]) }))
    const third = platform.files.save(file({ bytes: new Uint8Array([3]) }))
    const results = await Promise.allSettled([first, second, third])
    expect(order).toEqual([1, 2, 3])
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled'])
    expect((await platform.files.get(file().id))?.bytes).toEqual(new Uint8Array([3]))
  })

  it('supports settings with falsy values and exact fallback semantics', async () => {
    const { platform } = fixture()
    expect(await platform.settings.get('missing', 42)).toBe(42)
    for (const value of [false, 0, '', null, undefined]) {
      await platform.settings.set('preference', value)
      expect(await platform.settings.get('preference', 42)).toBe(value)
    }
  })

  it('keeps permission failure and unsupported dialogs explicit', async () => {
    const { platform, storage } = fixture()
    storage.fail = new DOMException('Denied', 'NotAllowedError')
    await expect(platform.autosave.put(file())).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(createPlatform({ storage }).dialogs.confirm('Discard?')).rejects.toBeInstanceOf(
      UnsupportedCapabilityError,
    )
  })

  it('returns dialog decisions rather than assuming approval', async () => {
    const platform = createPlatform({ confirm: () => false, alert: vi.fn() })
    expect(await platform.dialogs.confirm('Discard?')).toBe(false)
    await platform.dialogs.alert('Information')
  })

  it('asks the registered dialog host, never the browser', async () => {
    const confirm = vi.fn(async () => true)
    const alert = vi.fn()
    vi.stubGlobal('window', { confirm: vi.fn(), alert: vi.fn() })
    setDialogHost({ confirm, alert })
    try {
      const platform = createPlatform({ storage: new MemoryStorage() })
      expect(await platform.dialogs.confirm('Discard?')).toBe(true)
      await platform.dialogs.alert('Information', 'Report')
      expect(confirm).toHaveBeenCalledWith('Discard?')
      expect(alert).toHaveBeenCalledWith('Information', 'Report')
    } finally {
      setDialogHost({})
      vi.unstubAllGlobals()
    }
  })
})

describe('boundary helpers', () => {
  it('maps known extensions without case sensitivity', () => {
    expect(mimeTypeForName('DECK.PPTX')).toContain('presentationml')
    expect(mimeTypeForName('Poster.GLAD')).toBe('application/vnd.gladoffice.design+zip')
    expect(mimeTypeForName('Macro.DOCM')).toBe('application/vnd.ms-word.document.macroEnabled.12')
    expect(mimeTypeForName('Template.DOTX')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
    )
    expect(mimeTypeForName('MacroTemplate.DOTM')).toBe(
      'application/vnd.ms-word.template.macroEnabled.12',
    )
    expect(mimeTypeForName('Old.DOC')).toBe('application/msword')
    expect(mimeTypeForName('open.odt')).toBe('application/vnd.oasis.opendocument.text')
    expect(mimeTypeForName('rich.rtf')).toBe('application/rtf')
    expect(mimeTypeForName('unknown')).toBe('application/octet-stream')
  })
  it('sanitizes download names without accepting paths', () =>
    expect(safeDownloadName('../../a\u0000.docx')).toBe('.._.._a_.docx'))
  it('validates extension and MIME accept filters', () => {
    expect(pickerTypes(['.docx', '.xlsx'])?.[0]?.accept).toHaveProperty(mimeTypeForName('a.docx'))
    expect(pickerTypes(['image/*'])?.[0]?.accept).toEqual({ 'image/*': [] })
    expect(() => pickerTypes(['../secret'])).toThrow()
  })
  it('recognizes cancellation and preserves actionable saved outcome', () => {
    expect(isPlatformCancellation(new DOMException('', 'AbortError'))).toBe(true)
    expect(isPlatformCancellation(new Error('No'))).toBe(false)
    const error = new SavePersistenceError(
      { file: file(), method: 'download', persistedLocally: false },
      new Error('disk'),
    )
    expect(error.message).toContain('download was started')
  })
})

describe('copyOfficeFile', () => {
  it('turns a reactive proxy of a file into a plain one that crosses postMessage', () => {
    // Svelte $state lists hand out proxies; an editor frame only accepts clonable data.
    const file = {
      id: 'f',
      name: 'a.pdf',
      bytes: new Uint8Array([1, 2]),
      mimeType: 'application/pdf',
      lastModified: 1,
    }
    const proxy = new Proxy(file, {})
    expect(() => structuredClone(proxy)).toThrow()
    const copy = copyOfficeFile(proxy)
    expect(structuredClone(copy)).toEqual(file)
  })
})

it('music MIME types are available to file dialogs and MusicXML cannot be renamed as text', async () => {
  expect(pickerTypes(['.musicxml', '.mxl', '.mid', '.midi', '.mp3', '.ogg'])).toEqual([
    {
      description: 'Files',
      accept: {
        'application/vnd.recordare.musicxml+xml': ['.musicxml'],
        'application/vnd.recordare.musicxml': ['.mxl'],
        'audio/midi': ['.mid', '.midi'],
        'audio/mpeg': ['.mp3'],
        'audio/ogg': ['.ogg'],
      },
    },
  ])
  const { handle, writer } = mockHandle('renamed.txt')
  const platform = createPlatform({
    storage: new MemoryStorage(),
    pickers: () => ({ showSaveFilePicker: async () => handle }),
  })
  await expect(
    platform.files.save(
      file({ name: 'score.musicxml', bytes: new TextEncoder().encode('<score-partwise/>') }),
      { saveAs: true },
    ),
  ).rejects.toThrow(/\.musicxml/)
  expect(writer.write).not.toHaveBeenCalled()
})

it('ABC is a music text format that cannot be renamed as text', async () => {
  expect(pickerTypes(['.abc'])).toEqual([
    { description: 'Files', accept: { 'text/vnd.abc': ['.abc'] } },
  ])
  const { handle, writer } = mockHandle('renamed.txt')
  const platform = createPlatform({
    storage: new MemoryStorage(),
    pickers: () => ({ showSaveFilePicker: async () => handle }),
  })
  await expect(
    platform.files.save(
      file({ name: 'tune.abc', bytes: new TextEncoder().encode('X:1\nK:C\nC\n') }),
      { saveAs: true },
    ),
  ).rejects.toThrow(/\.abc/)
  expect(writer.write).not.toHaveBeenCalled()
})

// docs/spec/shell.md, Header › Tabs › Names
describe('renaming a file', () => {
  it('a file with a handle is saved anew, never moved over a file that has the name', async () => {
    const { storage } = fixture()
    const { handle } = mockHandle('original.docx')
    const move = vi.fn(async () => {})
    Object.assign(handle, { move })
    const platform = createPlatform({
      storage,
      pickers: () => ({ showOpenFilePicker: async () => [handle] }),
      createId: () => 'disk-1',
    })
    const [opened] = await platform.files.open()
    expect(await platform.files.rename!(opened!.id, 'renamed.docx')).toBe('save-as')
    expect(move).not.toHaveBeenCalled()
    expect((await platform.files.recent()).map((entry) => entry.name)).toEqual(['renamed.docx'])
    expect(await platform.files.rename!(opened!.id, 'third.docx')).toBe('none')
  })

  it('a file renamed without a move is never saved over its old name, also after a reload', async () => {
    const { storage } = fixture()
    const original = mockHandle('original.docx')
    const chosen = mockHandle('renamed.docx')
    const showSaveFilePicker = vi.fn(async () => chosen.handle)
    const options = {
      storage,
      pickers: () => ({ showOpenFilePicker: async () => [original.handle], showSaveFilePicker }),
      createId: () => 'disk-1',
    }
    const [opened] = await createPlatform(options).files.open()
    expect(await createPlatform(options).files.rename!(opened!.id, 'renamed.docx')).toBe('save-as')
    // reopened from Recent in a new session: the tab has no Save As promise of its own
    const reloaded = createPlatform(options)
    const reopened = (await reloaded.files.get(opened!.id))!
    await reloaded.files.save(reopened)
    expect(showSaveFilePicker).toHaveBeenCalled()
    expect(original.writer.write).not.toHaveBeenCalled()
  })

  it('a file without a handle only changes its recent name', async () => {
    const { platform } = fixture()
    const saved = await platform.files.save(file())
    expect(await platform.files.rename!(saved.id, 'renamed.docx')).toBe('none')
    expect((await platform.files.get(saved.id))?.name).toBe('renamed.docx')
    // a document never stored anywhere has nothing to rename
    expect(await platform.files.rename!('unknown', 'x.docx')).toBe('none')
  })
})

describe('equalFileContent', () => {
  const file = (bytes: number[]) => ({
    id: 'a',
    name: 'a.xlsx',
    bytes: new Uint8Array(bytes),
    mimeType: 'application/octet-stream',
    lastModified: 1,
  })
  it('a recovery copy equals a file of the same bytes, whatever its time', () => {
    expect(equalFileContent(file([1, 2, 3]), { ...file([1, 2, 3]), lastModified: 2 })).toBe(true)
    expect(equalFileContent(file([1, 2, 3]), file([1, 2, 4]))).toBe(false)
    expect(equalFileContent(file([1, 2, 3]), file([1, 2]))).toBe(false)
    expect(equalFileContent(undefined, file([1]))).toBe(false)
    expect(equalFileContent(file([1]), { ...file([1]), name: 'b.xlsx' })).toBe(false)
  })
})
