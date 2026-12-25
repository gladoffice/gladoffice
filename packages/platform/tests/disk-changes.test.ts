// SPDX-License-Identifier: Apache-2.0
// A Save never replaces a file another program changed (docs/spec/shell.md, Saving, A file
// changed on disk).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { strToU8 } from 'fflate'
import { createPlatform } from '../src/platform'
import type { BrowserFileHandle, OfficeFile, Platform } from '../src/types'
import {
  fsaDirectory,
  packPackage,
  unpackPackage,
  writeFolderHandle,
  writePackageFolder,
} from '../src/package-folder'
import { assertFolderUnchanged } from '../src/folder-changes'
import type { PackageFormat } from '../src/package-entries'
import { packageFormat, setFolderWork } from '../src/package-formats'
import { assertWritableTarget } from '../src/write-guard'
import { fsaHandle } from './fsa-memory'
import { MemoryStorage } from './memory-storage'
import './doc-format'

const edited = (file: OfficeFile, content: string): OfficeFile => ({
  ...file,
  bytes: strToU8(content),
})

let disk: string | undefined
let reads: number
let ranges: boolean
let storage: MemoryStorage
let platform: Platform
let handle: BrowserFileHandle
const start = () => (platform = createPlatform({ storage, now: () => 5 }))
const open = async () => (await platform.files.openHandles([handle]))[0]!

beforeEach(() => {
  disk = 'monday'
  reads = 0
  ranges = false
  handle = {
    name: 'report.txt',
    isSameEntry: async (other) => other === handle,
    queryPermission: async () => 'granted',
    async getFile() {
      if (disk === undefined) throw new DOMException('gone', 'NotFoundError')
      // every date is the same: only the content tells
      return new File([disk], 'report.txt', { lastModified: 1 })
    },
    createWritable: async () => {
      let pending = ''
      return {
        write: async (bytes) => void (pending = new TextDecoder().decode(bytes)),
        close: async () => void (disk = pending),
      }
    },
    get ranges() {
      if (!ranges) return undefined
      return async () => {
        const bytes = strToU8(disk!)
        return {
          size: bytes.length,
          read: async (from: number, to: number) => {
            reads += 1
            return bytes.slice(from, to)
          },
        }
      }
    },
  } as BrowserFileHandle
  storage = new MemoryStorage()
  start()
})

describe('a file changed on disk', () => {
  it.each([
    ['a browser file', false],
    ['a desktop file, read by ranges', true],
  ])('a Save refuses to replace %s, also at the same size', async (_, byRanges) => {
    ranges = byRanges
    const opened = await open()
    disk = 'friday'
    await expect(
      platform.files.save(edited(opened, 'mine'), { base: opened.bytes }),
    ).rejects.toMatchObject({ code: 'changed-on-disk', params: { name: 'report.txt' } })
    expect(disk).toBe('friday')
    expect(reads > 0).toBe(byRanges)
  })

  it('a Save to a drive or folder that is gone says so', async () => {
    const opened = await open()
    disk = undefined
    handle.createWritable = async () => {
      throw new DOMException('gone', 'NotFoundError')
    }
    await expect(
      platform.files.save(edited(opened, 'mine'), { base: opened.bytes }),
    ).rejects.toMatchObject({ code: 'folder-missing' })
    const folder = fsaHandle('Report.gladdoc')
    folder.values = () => {
      throw new DOMException('gone', 'NotFoundError')
    }
    await expect(
      assertWritableTarget({ kind: 'folder', name: folder.name, dir: fsaDirectory(folder) }),
    ).rejects.toMatchObject({ code: 'folder-missing' })
  })

  it('a Save to a full disk says so, never that browser storage is full', async () => {
    const opened = await open()
    const full = async () => {
      throw new DOMException('No space', 'QuotaExceededError')
    }
    handle.createWritable = async () => ({ write: async () => {}, close: full })
    const save = () => platform.files.save(edited(opened, 'mine'), { base: opened.bytes })
    await expect(save()).rejects.toMatchObject({ code: 'disk-full' })
    handle.createWritable = full
    await expect(save()).rejects.toMatchObject({ code: 'disk-full' })
  })

  it('a large file is read no further than its first difference', async () => {
    ranges = true
    const piece = 'x'.repeat(4 << 20)
    disk = piece + piece + piece
    const opened = await open()
    disk = piece + `y${piece.slice(1)}` + piece
    reads = 0
    await expect(
      platform.files.save(edited(opened, 'mine'), { base: opened.bytes }),
    ).rejects.toMatchObject({ code: 'changed-on-disk' })
    // its first bytes, for the version check, then two pieces of three
    expect(reads).toBe(3)
  })

  it('asks for the write permission before it compares', async () => {
    const opened = await open()
    const order: string[] = []
    const getFile = handle.getFile.bind(handle)
    handle.getFile = () => (order.push('read'), getFile())
    handle.queryPermission = async () => 'prompt'
    handle.requestPermission = async () => (order.push('permission'), 'granted')
    await platform.files.save(edited(opened, 'mine'), { base: opened.bytes })
    expect(order).toEqual(['permission', 'read'])
  })

  it('replaces it when the person says so', async () => {
    const opened = await open()
    disk = 'friday'
    await platform.files.save(edited(opened, 'mine'), { base: opened.bytes, replace: true })
    expect(disk).toBe('mine')
  })

  it('a caller that names no base is held to the stored copy, after a restart too', async () => {
    const opened = await open()
    disk = 'friday'
    start()
    await expect(platform.files.save(edited(opened, 'mine'))).rejects.toMatchObject({
      code: 'changed-on-disk',
    })
  })

  it('a base that is not known refuses any other content', async () => {
    const opened = await open()
    await expect(platform.files.save(edited(opened, 'mine'), { base: null })).rejects.toMatchObject(
      { code: 'changed-on-disk' },
    )
  })

  it('its own writes never raise the question: saves in a row, the same bytes there already', async () => {
    const opened = await open()
    const one = await platform.files.save(edited(opened, 'one'), { base: opened.bytes })
    await Promise.all([
      platform.files.save(edited(one, 'two')),
      platform.files.save(edited(one, 'three')),
    ])
    expect(disk).toBe('three')
    // a save that was written though it was reported as failed
    disk = 'four'
    await platform.files.save(edited(one, 'four'), { base: one.bytes })
    expect(disk).toBe('four')
  })

  it('is what Recent files opens, unless reading it would ask', async () => {
    const { id } = await open()
    disk = 'friday'
    const read = async (options?: { ask?: boolean; disk?: boolean }) =>
      new TextDecoder().decode((await start().files.get(id, options))!.bytes)
    expect(await read()).toBe('monday')
    handle.queryPermission = async () => 'prompt'
    expect(await read({ ask: true })).toBe('monday')
    handle.queryPermission = async () => 'granted'
    expect(await read({ ask: true })).toBe('friday')
    // its copy follows it
    expect(await read()).toBe('friday')
    // emptied (a save picker does so), moved or deleted: the copy is what there is
    for (const gone of ['', undefined]) {
      disk = gone
      expect(await read({ disk: true })).toBe('friday')
      expect(await read()).toBe('friday')
    }
  })

  it('tells a copy opened for a file that could not be read from any other', async () => {
    const { id } = await open()
    const read = async (options: { ask?: boolean; disk?: boolean; quick?: boolean }) => {
      const file = (await start().files.get(id, options))!
      expect(new TextDecoder().decode(file.bytes)).toBe('monday')
      return platform.files.isUnreadCopy!(file)
    }
    const both = async () => [await read({ ask: true }), await read({ disk: true, quick: true })]
    expect(await both()).toEqual([false, false])
    // emptied: it was read
    disk = ''
    expect(await both()).toEqual([false, false])
    disk = undefined
    expect(await both()).toEqual([true, true])
    // nobody asked for the file itself
    expect(await read({})).toBe(false)
    disk = 'tuesday'
    const { getFile } = handle
    handle.getFile = async () => {
      throw new DOMException('changed', 'NotReadableError')
    }
    expect(await both()).toEqual([true, true])
    handle.queryPermission = async () => 'prompt'
    expect(await both()).toEqual([false, false])
    handle.queryPermission = async () => 'granted'
    handle.getFile = getFile
    const file = (await start().files.get(id, { ask: true }))!
    expect(new TextDecoder().decode(file.bytes)).toBe('tuesday')
    expect(platform.files.isUnreadCopy!(file)).toBe(false)
  })

  it('on a drive that does not answer opens from its stored copy after a few seconds', async () => {
    const { id } = await open()
    start()
    disk = 'tuesday'
    let answer = () => {}
    const { getFile } = handle
    handle.getFile = () => new Promise((resolve) => (answer = () => resolve(getFile.call(handle))))
    const text = async (file: Promise<OfficeFile | undefined>) =>
      new TextDecoder().decode((await file)?.bytes)
    vi.useFakeTimers()
    try {
      for (const options of [{ ask: true }, { disk: true, quick: true }]) {
        const file = platform.files.get(id, options)
        await vi.advanceTimersByTimeAsync(3000)
        expect(await text(file)).toBe('monday')
        expect(platform.files.isUnreadCopy!((await file)!)).toBe(true)
        // what comes too late changes nothing
        answer()
        await vi.advanceTimersByTimeAsync(0)
        expect(await text(platform.files.get(id))).toBe('monday')
      }
      // what Replace keeps as a version is the file itself, however long it takes
      const read = text(platform.files.get(id, { disk: true }))
      await vi.advanceTimersByTimeAsync(60_000)
      answer()
      expect(await read).toBe('tuesday')
    } finally {
      vi.useRealTimers()
    }
  })

  describe('on a slow drive, opened from Recent files', () => {
    /** ten parts of `disk`, one every `every` ms; from the `silent`th on none comes */
    const slowly = (every: number, silent = Infinity) => {
      const { getFile } = handle
      const parts = { given: 0, cancelled: false }
      handle.getFile = async () => {
        const file = await getFile.call(handle)
        const bytes = strToU8(disk!)
        const size = Math.ceil(bytes.length / 10)
        parts.given = 0
        let next = 0
        file.stream = () =>
          new ReadableStream({
            async pull(controller) {
              await new Promise((resolve) =>
                setTimeout(resolve, parts.given >= silent ? 1e9 : every),
              )
              parts.given++
              const at = next++ * size
              if (at >= bytes.length) controller.close()
              else controller.enqueue(bytes.slice(at, at + size))
            },
            cancel: () => void (parts.cancelled = true),
          })
        return file
      }
      return parts
    }
    const recent = async (id: string, signal?: AbortSignal) => {
      const file = platform.files.get(id, { ask: true, ...(signal ? { signal } : {}) })
      await vi.advanceTimersByTimeAsync(60_000)
      const read = await file
      unread = !!read && platform.files.isUnreadCopy!(read)
      return new TextDecoder().decode(read?.bytes)
    }
    let unread: boolean
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    it('a file that keeps coming opens as it is on disk, however long it takes', async () => {
      const { id } = await open()
      start()
      disk = 'tuesday and what follows'
      slowly(2900)
      expect(await recent(id)).toBe(disk)
    })

    it('a file that stops coming opens from its copy, and its drive is let go', async () => {
      const { id } = await open()
      start()
      disk = 'tuesday and what follows'
      const parts = slowly(100, 4)
      expect(await recent(id)).toBe('monday')
      expect(unread).toBe(true)
      expect(parts.cancelled).toBe(true)
    })

    it('a reading given up ends', async () => {
      const { id } = await open()
      start()
      disk = 'tuesday and what follows'
      const parts = slowly(1000)
      const [listed] = await platform.files.recent()
      platform = createPlatform({ storage, now: () => 9 })
      const giveUp = new AbortController()
      setTimeout(() => giveUp.abort(), 2500)
      await recent(id, giveUp.signal)
      // nor does it move up in the list
      expect(await platform.files.recent()).toEqual([listed])
      expect(parts.given).toBeLessThan(5)
      expect(new TextDecoder().decode((await platform.files.get(id))!.bytes)).toBe('monday')
    })

    it('a file opened again while a reading given up still ends opens as it is on disk', async () => {
      const { id } = await open()
      start()
      disk = 'tuesday'
      slowly(1000)
      const giveUp = new AbortController()
      const first = platform.files.get(id, { ask: true, signal: giveUp.signal })
      await vi.advanceTimersByTimeAsync(500)
      giveUp.abort()
      expect(await recent(id)).toBe('tuesday')
      expect(await first).toBeUndefined()
    })

    it('a file picked while it is read from Recent files opens there as it is on disk', async () => {
      const { id } = await open()
      start()
      disk = 'tuesday'
      slowly(1000)
      const file = platform.files.get(id, { ask: true })
      await vi.advanceTimersByTimeAsync(500)
      await open()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(new TextDecoder().decode((await file)!.bytes)).toBe('tuesday')
    })

    it('the desktop app reads it in parts, never whole', async () => {
      const { id } = await open()
      start()
      disk = 'tuesday'
      ranges = true
      handle.getFile = () => new Promise(() => {})
      expect(await recent(id)).toBe('tuesday')
      // cut short by another program meanwhile
      const whole = handle.ranges!
      disk = 'wednesday'
      let asked = 0
      Object.defineProperty(handle, 'ranges', {
        value: async () => {
          const reader = (await whole())!
          return asked++ ? { ...reader, size: 3 } : reader
        },
      })
      expect(await recent(id)).toBe('tuesday')
      expect(unread).toBe(true)
    })
  })

  it('a file deleted meanwhile is written again', async () => {
    const opened = await open()
    disk = undefined
    await platform.files.save(edited(opened, 'mine'), { base: opened.bytes })
    expect(disk).toBe('mine')
  })
})

describe('a package folder on a slow drive, opened from Recent files', () => {
  const DOC = 'application/vnd.gladoffice.document+zip'
  const packed = (body: string) =>
    packPackage(
      new Map([
        ['mimetype', strToU8(DOC)],
        ['document.json', strToU8('{"parts":[{"file":"body.gdt"}]}')],
        ['body.gdt', strToU8(body)],
      ]),
    )
  /** the folder changed after it was opened, each answer of its drive `every` ms late */
  const changed = async (every: number, silent = Infinity) => {
    const folder = fsaHandle('Report.gladdoc')
    const dir = fsaDirectory(folder)
    await writePackageFolder(dir, unpackPackage(packed('monday')))
    const [opened] = await platform.files.openHandles([folder])
    start()
    await dir.write('body.gdt', strToU8('tuesday'))
    let asked = 0
    const { getFileHandle } = folder
    folder.getFileHandle = async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, asked++ < silent ? every : 1e9))
      return getFileHandle(...args)
    }
    return { id: opened!.id, asked: () => asked }
  }
  const body = (file?: OfficeFile) =>
    file && new TextDecoder().decode(unpackPackage(file.bytes).get('body.gdt'))
  const recent = async (id: string, signal?: AbortSignal) => {
    let open = true
    const file = platform.files
      .get(id, { ask: true, ...(signal ? { signal } : {}) })
      .finally(() => (open = false))
    // the folder code loads in real time, so the clock runs until the file is there
    while (open) await vi.advanceTimersByTimeAsync(100)
    return body(await file)
  }
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('a folder that keeps answering opens as it is on disk, however long it takes', async () => {
    expect(await recent((await changed(2900)).id)).toBe('tuesday')
  })

  it('a folder that stops answering opens from its copy', async () => {
    expect(await recent((await changed(100, 3)).id)).toBe('monday')
  })

  it('a folder whose listing is asked for again opens from its copy without a second wait', async () => {
    const format = (await packageFormat(DOC))!
    // as the app's worker: a listing that failed there is made again on the page
    const twice: PackageFormat = {
      ...format,
      listedEntries: (listing) =>
        format.listedEntries(listing).catch(() => format.listedEntries(listing)),
    }
    setFolderWork(async () => ({
      format: () => twice,
      unpack: async (bytes) => unpackPackage(bytes),
      pack: async (files) => packPackage(files),
      same: async () => false,
    }))
    try {
      const { id, asked } = await changed(0, 2)
      const from = Date.now()
      expect(await recent(id)).toBe('monday')
      expect(Date.now() - from).toBeLessThan(4000)
      expect(asked()).toBe(3)
    } finally {
      setFolderWork(undefined)
    }
  })

  it('a folder given up is read no further', async () => {
    const { id, asked } = await changed(1000)
    const giveUp = new AbortController()
    setTimeout(() => giveUp.abort(), 1500)
    expect(await recent(id, giveUp.signal)).toBeUndefined()
    expect(asked()).toBeLessThan(4)
  })
})

describe('a package folder changed on disk', () => {
  const DOC = 'application/vnd.gladoffice.document+zip'
  const zip = (body: string) =>
    packPackage(
      new Map(
        Object.entries({
          mimetype: DOC,
          'body.gdt': body,
          'document.json': '{"parts":[{"file":"body.gdt"}]}',
        }).map(([name, content]) => [name, strToU8(content)]),
      ),
    )
  it('a Save refuses to replace a changed entry, and not one with other line ends', async () => {
    const folder = fsaHandle('Report.gladdoc')
    const dir = fsaDirectory(folder)
    const body = async () => new TextDecoder().decode(await dir.read('body.gdt'))
    await writePackageFolder(dir, unpackPackage(zip('one\n')))
    const [opened] = await platform.files.openHandles([folder])
    const saved = await platform.files.save(
      { ...opened!, bytes: zip('two\n') },
      { base: opened!.bytes },
    )
    // a checkout that gives the text CRLF line ends changed nothing
    await dir.write('body.gdt', strToU8('two\r\n'))
    const again = await platform.files.save(
      { ...saved, bytes: zip('three\n') },
      { base: saved.bytes },
    )
    await dir.write('body.gdt', strToU8('theirs\n'))
    const mine = { ...again, bytes: zip('mine\n') }
    await expect(platform.files.save(mine, { base: again.bytes })).rejects.toMatchObject({
      code: 'changed-on-disk',
    })
    expect(await body()).toBe('theirs\n')
    await platform.files.save(mine, { base: again.bytes, replace: true })
    expect(await body()).toBe('mine\n')
  })

  it('a Save looks once more right before its first write', async () => {
    const folder = fsaHandle('Report.gladdoc')
    const dir = fsaDirectory(folder)
    await writePackageFolder(dir, unpackPackage(zip('one\n')))
    const save = (theirs: string) =>
      writeFolderHandle(folder, zip('mine\n'), async () => {
        const look = await assertFolderUnchanged(folder, [zip('one\n')])
        // another program saves while the save is planned
        await dir.write('body.gdt', strToU8(theirs))
        return look
      })
    await expect(save('theirs\n')).rejects.toMatchObject({ code: 'changed-on-disk' })
    expect(new TextDecoder().decode(await dir.read('body.gdt'))).toBe('theirs\n')
    await dir.write('body.gdt', strToU8('one\n'))
    await save('one\r\n')
    expect(new TextDecoder().decode(await dir.read('body.gdt'))).toBe('mine\n')
  })
})
