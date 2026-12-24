// SPDX-License-Identifier: Apache-2.0
// The records that list the stored files without their bytes (docs/spec/shell.md, Recent files).
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPlatform } from '../src/platform'
import { IndexedDbStorage } from '../src/storage'
import type { BrowserFileHandle, OfficeFile, StorageMutation, StoreName } from '../src/types'
import { MemoryStorage } from './memory-storage'

const file = (id: string, content = id): OfficeFile => ({
  id,
  name: `${id}.txt`,
  bytes: new TextEncoder().encode(content),
  mimeType: 'text/plain',
  lastModified: 5,
})
/** a file as the first release stored it: no record */
const stored = (id: string, accessedAt: number, content?: string): StorageMutation => ({
  store: 'files',
  key: id,
  value: { id, file: file(id, content), accessedAt },
})
const text = (found: OfficeFile | undefined) => found && new TextDecoder().decode(found.bytes)

/** counts what reads files whole */
class CountingStorage extends IndexedDbStorage {
  /** the ids whose file was read, in order */
  whole: string[] = []
  /** the number of records it writes before the app is closed */
  closesAfter = Infinity
  override get<T>(store: StoreName, key: string) {
    if (store === 'files') this.whole.push(key)
    return super.get<T>(store, key)
  }
  override all<T>(store: StoreName, prefix?: string) {
    if (store === 'files') throw new Error('every file read at once')
    return super.all<T>(store, prefix)
  }
  override update<T>(
    read: { store: StoreName; key: string },
    keysOf: StoreName[],
    plan: (value: T | undefined, ...keys: string[][]) => StorageMutation[],
  ) {
    if (this.whole.length >= this.closesAfter) throw new Error('closed')
    this.whole.push(read.key)
    return super.update(read, keysOf, plan)
  }
}

let factory: IDBFactory
/** a tab of the app on this browser's storage */
function tab() {
  const storage = new CountingStorage('recent-test', () => factory)
  const platform = createPlatform({ storage, pickers: () => ({}), download: async () => {} })
  const names = async () => (await platform.files.recent()).map(({ name }) => name)
  return { storage, platform, names }
}
beforeEach(() => {
  factory = new IDBFactory()
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
})
afterEach(() => vi.unstubAllGlobals())

describe('recent files', () => {
  it('listing reads no file, after an open, a save and a rename too', async () => {
    const { storage, platform } = tab()
    const opened = await platform.files.fromFile(new File(['12345'], 'a.txt', { lastModified: 7 }))
    await platform.files.save({ ...file('b', '1234567'), name: 'b.txt' })
    await platform.files.rename!('b', 'c.txt')
    storage.whole = []
    const list = await platform.files.recent()
    expect(list.map(({ name, size }) => [name, size]).sort()).toEqual([
      ['a.txt', 5],
      ['c.txt', 7],
    ])
    expect(list.find(({ id }) => id === opened.id)).toMatchObject({
      mimeType: 'text/plain',
      lastModified: 7,
      head: new TextEncoder().encode('12345'),
    })
    expect(list.some((entry) => 'bytes' in entry)).toBe(false)
    expect(storage.whole).toEqual([])
  })

  it('a record keeps the first bytes, never half a character', async () => {
    const { platform } = tab()
    // 511 letters, then a character of three bytes across the cut
    const { id } = await platform.files.fromFile(new File(['x'.repeat(511) + '字y'], 'long.txt'))
    const [record] = await platform.files.recent()
    expect(record).toMatchObject({ id, size: 515 })
    expect(new TextDecoder('utf-8', { fatal: true }).decode(record!.head)).toBe('x'.repeat(511))
  })

  it('files stored before the records are listed, each read once, and stay as they were', async () => {
    const first = tab()
    const handle = { name: 'b.txt', kind: 'file' }
    const copy = file('b', 'unsaved')
    await first.storage.write([
      stored('a', 1),
      stored('b', 3),
      stored('c', 2),
      { store: 'handles', key: 'b', value: { id: 'b', handle } },
      { store: 'autosaves', key: 'b', value: copy },
      { store: 'settings', key: 'shell.starred', value: { value: ['c'] } },
    ])
    expect(await first.names()).toEqual(['b.txt', 'c.txt', 'a.txt'])
    expect(first.storage.whole.sort()).toEqual(['a', 'b', 'c'])
    const next = tab()
    expect(await next.names()).toEqual(['b.txt', 'c.txt', 'a.txt'])
    expect(next.storage.whole).toEqual([])
    for (const id of ['a', 'b', 'c']) expect(text(await next.platform.files.get(id))).toBe(id)
    expect(await next.storage.get('handles', 'b')).toEqual({ id: 'b', handle })
    expect(await next.platform.autosave.get('b')).toEqual(copy)
    expect(await next.platform.settings.get('shell.starred', [])).toEqual(['c'])
  })

  it('an interrupted first listing goes on where it stopped', async () => {
    const first = tab()
    await first.storage.write([stored('a', 1), stored('b', 2), stored('c', 3)])
    first.storage.closesAfter = 2
    await expect(first.platform.files.recent()).rejects.toThrow()
    const next = tab()
    expect(await next.names()).toEqual(['c.txt', 'b.txt', 'a.txt'])
    expect(next.storage.whole).toHaveLength(1)
  })

  it('the first listing tells the files known so far, one more at a time, and can be held up', async () => {
    const { storage, platform, names } = tab()
    await platform.files.save(file('known'))
    await storage.write([stored('a', 1), stored('b', 2)])
    storage.whole = []
    const steps: string[][] = []
    let goOn = () => {}
    const listing = platform.files.recent((files) => {
      steps.push(files.map(({ name }) => name))
      if (steps.length === 1) return new Promise((resolve) => (goOn = resolve))
    })
    await vi.waitFor(() => expect(steps).toEqual([['known.txt']]))
    // held up, nothing is read, and a file opened meanwhile is there at once
    await platform.files.fromFile(new File(['1'], 'opened.txt'))
    expect(storage.whole).toEqual([])
    goOn()
    const whole = (await listing).map(({ name }) => name)
    expect(steps).toHaveLength(2)
    expect(steps[1]).toHaveLength(3)
    expect(steps[1]).toContain('opened.txt')
    expect(whole).toHaveLength(4)
    expect(await names()).toEqual(whole)
  })

  it('a file the browser cannot read is passed over, and the list does not count as whole', async () => {
    const { storage, platform } = tab()
    await storage.write([stored('a', 1), stored('bad', 2), stored('c', 3)])
    const update = storage.update.bind(storage)
    storage.update = async (read, ...rest) => {
      if (read.key === 'bad') throw new DOMException('Failed to read', 'UnknownError')
      return update(read, ...rest)
    }
    let shown: string[] = []
    const listing = () =>
      platform.files.recent((files) => void (shown = files.map(({ name }) => name)))
    await expect(listing()).rejects.toThrow()
    expect(shown).toEqual(['c.txt', 'a.txt'])
    expect(await storage.keys('files')).toEqual(['a', 'bad', 'c'])
    // read again another time, it joins the list
    storage.update = update
    expect((await listing()).map(({ name }) => name)).toEqual(['c.txt', 'bad.txt', 'a.txt'])
  })

  it('listings asked for together read each file once', async () => {
    const { storage, names } = tab()
    await storage.write([stored('a', 1), stored('b', 2)])
    const lists = await Promise.all([names(), names(), names()])
    expect(lists).toEqual(Array(3).fill(['b.txt', 'a.txt']))
    expect(storage.whole).toHaveLength(2)
  })

  it('a file removed by another tab during the first listing is left out and leaves no record', async () => {
    const { storage, names } = tab()
    const other = tab()
    await storage.write([stored('a', 1), stored('b', 2)])
    const keys = storage.keys.bind(storage)
    storage.keys = async (store) => {
      const found = await keys(store)
      await other.platform.files.forget(['a'])
      return found
    }
    expect(await names()).toEqual(['b.txt'])
    expect(await storage.keys('settings')).toEqual(['recent:b'])
  })

  it("an older app's tab on the same storage adds, removes and saves files", async () => {
    const { storage, platform, names } = tab()
    await platform.files.save(file('a'))
    await platform.files.save(file('b'))
    // it knows the files store only
    const old = new IndexedDbStorage('recent-test', () => factory)
    await old.write([
      stored('new', 9e15),
      { store: 'files', key: 'b', delete: true },
      { store: 'files', key: 'a', value: { id: 'a', file: file('a', 'longer'), accessedAt: 1 } },
    ])
    expect(await names()).toEqual(['new.txt', 'a.txt'])
    expect((await storage.keys('settings')).sort()).toEqual(['recent:a', 'recent:new'])
    // opening always reads the file itself, which puts its record right
    expect(text(await platform.files.get('a'))).toBe('longer')
    expect((await platform.files.recent()).find(({ id }) => id === 'a')?.size).toBe(6)
  })

  it('forgetting a file drops its record', async () => {
    const { storage, platform } = tab()
    await platform.files.save(file('a'))
    await platform.files.forget(['a'])
    expect(await platform.files.recent()).toEqual([])
    expect(await storage.keys('settings')).toEqual([])
  })
})

/**
 * A browser with room for so many bytes of files, and for `small` more writes without one. As
 * in a real one, a file written over another needs room beside it.
 */
class SmallStorage extends MemoryStorage {
  room: number
  small: number
  constructor(room: number, small = Infinity) {
    super()
    this.room = room
    this.small = small
  }
  override async write(mutations: StorageMutation[]) {
    const size = (value: unknown) =>
      (value as { file?: OfficeFile } | undefined)?.file?.bytes.byteLength ?? 0
    const total = (values: unknown[]) => values.reduce<number>((sum, value) => sum + size(value), 0)
    const added = total(mutations.map(({ value }) => value))
    const used = total([...(this.stores.get('files')?.values() ?? [])])
    const adds = mutations.some((mutation) => !mutation.delete)
    if ((added && used + added > this.room) || (adds && !added && this.small-- <= 0))
      throw new DOMException('Full', 'QuotaExceededError')
    await super.write(mutations)
  }
}

describe('browser storage is full', () => {
  /** a file on disk the picker answers */
  function disk(content: string) {
    const state = { content, written: [] as string[] }
    const handle = {
      kind: 'file',
      name: 'report.txt',
      getFile: async () => new File([state.content], 'report.txt', { lastModified: 3 }),
      isSameEntry: async (other: unknown) => other === handle,
      createWritable: async () => ({
        write: async (bytes: Uint8Array) =>
          void state.written.push(new TextDecoder().decode(bytes)),
        close: async () => {},
      }),
    } as unknown as BrowserFileHandle
    return { state, handle }
  }
  function app(storage: MemoryStorage, handle?: BrowserFileHandle) {
    const showSaveFilePicker = vi.fn()
    const platform = createPlatform({
      storage,
      inputFiles: async () => [new File(['12345'], 'big.txt'), new File(['1'], 'small.txt')],
      pickers: () =>
        handle ? { showOpenFilePicker: async () => [handle], showSaveFilePicker } : {},
    })
    return { platform, showSaveFilePicker }
  }

  it('a file opens without its copy, and those that fit are kept', async () => {
    const { platform } = app(new SmallStorage(3))
    const [big, small] = await platform.files.open({ multiple: true })
    expect(text(big)).toBe('12345')
    expect(text(small)).toBe('1')
    expect(platform.files.notKept!(big!.id)).toMatchObject({ code: 'quota-exceeded' })
    expect(platform.files.notKept!(small!.id)).toBeUndefined()
    expect((await platform.files.recent()).map(({ name }) => name)).toEqual(['small.txt'])
  })

  it.each([
    ['its handle fits', Infinity],
    ['nothing fits', 0],
  ])('a file on disk still saves in place and keeps one id (%s)', async (_, small) => {
    const { state, handle } = disk('12345')
    const { platform, showSaveFilePicker } = app(new SmallStorage(3, small), handle)
    const [first] = await platform.files.open()
    const [again] = await platform.files.open()
    expect(again!.id).toBe(first!.id)
    const edited = { ...first!, bytes: new TextEncoder().encode('edited') }
    await platform.files.save(edited, { base: first!.bytes }).catch(
      // written to disk; only the browser copy could not be
      (error: { result: { method: string } }) => expect(error.result.method).toBe('file-system'),
    )
    expect(state.written).toEqual(['edited'])
    expect(showSaveFilePicker).not.toHaveBeenCalled()
  })

  it.each([
    ['no indexedDB', () => undefined, 'storage-unavailable'],
    [
      'site data blocked',
      () => {
        throw new DOMException('denied', 'SecurityError')
      },
      'permission-denied',
    ],
    [
      'a disk too full to open the database',
      () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
      'quota-exceeded',
    ],
  ])('a browser that refuses its storage still opens files (%s)', async (_, refuse, code) => {
    const { state, handle } = disk('12345')
    const platform = createPlatform({
      storage: new IndexedDbStorage('refused', refuse),
      pickers: () => ({ showOpenFilePicker: async () => [handle], showSaveFilePicker: vi.fn() }),
    })
    const dropped = new File(['hello'], 'letter.txt')
    const letter = await platform.files.fromFile(dropped)
    expect(text(letter)).toBe('hello')
    expect(platform.files.notKept!(letter.id)).toMatchObject({ code })
    // dropped once more in the same visit
    expect(text(await platform.files.fromFile(dropped))).toBe('hello')
    const [first] = await platform.files.open()
    expect(text(first)).toBe('12345')
    expect(platform.files.notKept!(first!.id)).toMatchObject({ code })
    expect((await platform.files.open())[0]!.id).toBe(first!.id)
    // Save still writes the file in place
    await platform.files
      .save({ ...first!, bytes: new TextEncoder().encode('edited') }, { base: first!.bytes })
      .catch((error: { result: { method: string } }) =>
        expect(error.result.method).toBe('file-system'),
      )
    expect(state.written).toEqual(['edited'])
  })

  it('an older copy of the file never stays to come back as the file', async () => {
    const storage = new SmallStorage(5)
    const { state, handle } = disk('12345')
    const { platform } = app(storage, handle)
    const [first] = await platform.files.open()
    // the same content again needs no new copy
    expect(platform.files.notKept!((await platform.files.open())[0]!.id)).toBeUndefined()
    expect(text(await platform.files.get(first!.id))).toBe('12345')
    await storage.write([{ store: 'autosaves', key: first!.id, value: file(first!.id, 'edit') }])
    // a changed file takes its older copy's place
    state.content = 'abcde'
    expect(platform.files.notKept!((await platform.files.open())[0]!.id)).toBeUndefined()
    expect(text(await platform.files.get(first!.id))).toBe('abcde')
    state.content = 'changed on disk'
    const [changed] = await platform.files.open()
    expect(changed!.id).toBe(first!.id)
    expect(text(changed)).toBe('changed on disk')
    expect(platform.files.notKept!(changed!.id)).toBeDefined()
    expect(await platform.files.recent()).toMatchObject([{ id: first!.id, away: true }])
    // read from disk now, as after a restart
    expect(text(await platform.files.get(first!.id))).toBe('changed on disk')
    // its unsaved work and its handle stay
    expect(text(await platform.autosave.get(first!.id))).toBe('edit')
    expect(await storage.get('handles', first!.id)).toBeDefined()
    // room again: the copy is kept
    storage.room = 100
    await platform.files.open()
    expect(platform.files.notKept!(first!.id)).toBeUndefined()
    expect(text(await platform.files.get(first!.id))).toBe('changed on disk')
  })

  it('files stored before the records are still listed when no record fits', async () => {
    const storage = new SmallStorage(100, 0)
    await storage.write([stored('a', 1), stored('b', 2)])
    const update = vi.spyOn(storage, 'update')
    const { platform } = app(storage)
    for (let i = 0; i < 2; i++)
      expect((await platform.files.recent()).map(({ name }) => name)).toEqual(['b.txt', 'a.txt'])
    // read once a session, not at every listing
    expect(update).toHaveBeenCalledTimes(2)
    expect(text(await platform.files.get('a'))).toBe('a')
  })

  it('another storage failure still refuses the file', async () => {
    const storage = new MemoryStorage()
    storage.fail = new DOMException('Broken', 'UnknownError')
    await expect(app(storage).platform.files.open({ multiple: true })).rejects.toThrow()
  })
})
