// SPDX-License-Identifier: Apache-2.0
import { IDBFactory, IDBKeyRange, IDBObjectStore, IDBTransaction } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { equalFileContent, IndexedDbStorage, PART } from '../src/storage'
import { createPlatform } from '../src/platform'
import { sameBytes } from '../src/same-bytes'
import type { OfficeFile, StoredFile } from '../src/types'

vi.mock('../src/same-bytes', { spy: true })

const document = (): OfficeFile => ({
  id: 'opaque-id',
  name: 'binary.xlsx',
  bytes: new Uint8Array([0, 255, 128, 127, 80, 75]),
  mimeType: 'application/octet-stream',
  lastModified: 12,
})
let factory: IDBFactory
beforeEach(() => {
  factory = new IDBFactory()
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('IndexedDB durability', () => {
  it('a small write is committed at once, one in parts only after its last part', async () => {
    const commit = vi.spyOn(IDBTransaction.prototype, 'commit')
    const storage = new IndexedDbStorage('commit-test', () => factory)
    await storage.write([{ store: 'settings', key: 'draft', value: { title: 'T' } }])
    expect(commit).toHaveBeenCalledTimes(1)
    const bytes = new Uint8Array(PART + 1).fill(7)
    await storage.write([{ store: 'files', key: 'big', value: { ...document(), bytes } }])
    expect(commit).toHaveBeenCalledTimes(1)
    expect(await storage.get('settings', 'draft')).toEqual({ title: 'T' })
    expect((await storage.get<OfficeFile>('files', 'big'))!.bytes.length).toBe(PART + 1)
    await storage.close()
  })

  it('roundtrips binary bytes through a closed database and new platform instance', async () => {
    const firstStorage = new IndexedDbStorage('binary-test', () => factory)
    const first = createPlatform({
      storage: firstStorage,
      pickers: () => ({}),
      download: async () => {},
    })
    const saved = await first.files.save(document())
    await first.autosave.put({
      ...document(),
      bytes: new Uint8Array([42, 0, 255]),
      lastModified: 99,
    })
    await first.settings.set('appearance', { theme: 'dark', locale: 'en' })
    await firstStorage.close()
    const secondStorage = new IndexedDbStorage('binary-test', () => factory)
    const second = createPlatform({ storage: secondStorage })
    expect(await second.files.get(saved.id)).toEqual(saved)
    expect((await second.autosave.get(saved.id))?.bytes).toEqual(new Uint8Array([42, 0, 255]))
    expect(await second.settings.get('appearance', {})).toEqual({ theme: 'dark', locale: 'en' })
    await secondStorage.close()
  })

  it('rolls back every store if any mutation is not structured-cloneable', async () => {
    const storage = new IndexedDbStorage('rollback-test', () => factory)
    await storage.write([{ store: 'settings', key: 'existing', value: 'old' }])
    await expect(
      storage.write([
        { store: 'settings', key: 'existing', value: 'new' },
        { store: 'files', key: 'invalid', value: () => 'cannot-clone' },
      ]),
    ).rejects.toThrow()
    expect(await storage.get('settings', 'existing')).toBe('old')
    expect(await storage.get('files', 'invalid')).toBeUndefined()
    await storage.close()
  })

  it('uses structured-clone isolation for byte arrays and nested settings', async () => {
    const storage = new IndexedDbStorage('isolation-test', () => factory)
    const input = document()
    await storage.write([{ store: 'autosaves', key: input.id, value: input }])
    input.bytes.fill(9)
    const read = await storage.get<OfficeFile>('autosaves', input.id)
    expect(read?.bytes).toEqual(document().bytes)
    read!.bytes.fill(8)
    expect((await storage.get<OfficeFile>('autosaves', input.id))?.bytes).toEqual(document().bytes)
    await storage.close()
  })

  it('stores and reads a large file in parts, one short task each, as one value', async () => {
    const storage = new IndexedDbStorage('parts-test', () => factory)
    const bytes = new Uint8Array(PART * 2 + 5).map((_, at) => (at >> 10) & 0xff)
    const file = { ...document(), bytes }
    const put = vi.spyOn(IDBObjectStore.prototype, 'put')
    await storage.write([
      { store: 'autosaves', key: file.id, value: file },
      { store: 'files', key: file.id, value: { id: file.id, file, accessedAt: 3 } },
      { store: 'files', key: 'version', value: bytes },
    ])
    const cloned = put.mock.calls.map(([value]) => {
      const held = value instanceof Uint8Array ? value : (value.file ?? value).bytes
      return held instanceof Uint8Array ? held.buffer.byteLength : 0
    })
    expect(Math.max(...cloned)).toBe(PART)
    const same = async (read: Promise<OfficeFile | undefined>) =>
      expect(equalFileContent(await read, file)).toBe(true)
    await same(storage.get<OfficeFile>('autosaves', file.id))
    await same(storage.all<OfficeFile>('autosaves').then(([first]) => first))
    const stored = await storage.get<StoredFile>('files', file.id)
    expect(stored).toMatchObject({ id: file.id, accessedAt: 3 })
    await same(Promise.resolve(stored!.file))
    const version = await storage.get<Uint8Array>('files', 'version')
    await same(Promise.resolve({ ...file, bytes: version! }))
    // the parts are no files of their own, and a plan gets the whole value
    expect(await storage.keys('files')).toEqual([file.id, 'version'])
    await storage.update<StoredFile>({ store: 'files', key: file.id }, ['files'], (value, keys) => {
      expect(value!.file.bytes.length).toBe(bytes.length)
      expect(keys).toEqual([file.id, 'version'])
      return [{ store: 'files', key: 'version', delete: true }]
    })
    // a smaller file in its place and an equal recovery removed leave no part behind
    await storage.write([
      { store: 'files', key: file.id, value: { id: file.id, file: document(), accessedAt: 4 } },
      { store: 'autosaves', key: file.id, delete: true, ifFileEquals: file },
    ])
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = factory.open('parts-test')
      open.onsuccess = () => resolve(open.result)
    })
    const tx = db.transaction(['files', 'autosaves', 'settings'])
    const counts = ['files', 'autosaves', 'settings'].map((store) => tx.objectStore(store).count())
    await new Promise((resolve) => (tx.oncomplete = resolve))
    expect(counts.map((count) => count.result)).toEqual([1, 0, 0])
    db.close()
    await storage.close()
  })

  it('reads a file stored in parts of another size', async () => {
    const storage = new IndexedDbStorage('other-parts-test', () => factory)
    const file = document()
    await storage.keys('autosaves')
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = factory.open('other-parts-test')
      open.onsuccess = () => resolve(open.result)
    })
    const store = db.transaction('settings', 'readwrite').objectStore('settings')
    store.put({ ...file, bytes: { parts: 6 } }, [file.id])
    store.put(file.bytes.slice(0, 4), [0, 'autosaves', file.id, 0])
    store.put(file.bytes.slice(4), [0, 'autosaves', file.id, 4])
    expect(await storage.get('autosaves', file.id)).toEqual(file)
    db.close()
    await storage.close()
  })

  it('a tab from before parts lists what it can read, and the copy it stores is the newer one', async () => {
    const storage = new IndexedDbStorage('older-tab-test', () => factory)
    const file = { ...document(), bytes: new Uint8Array(PART + 1).fill(7) }
    const small = { ...document(), id: 'small' }
    await storage.write([
      { store: 'files', key: file.id, value: { id: file.id, file, accessedAt: 3 } },
      { store: 'autosaves', key: file.id, value: file },
      { store: 'autosaves', key: small.id, value: small },
    ])
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = factory.open('older-tab-test')
      open.onsuccess = () => resolve(open.result)
    })
    // as it asks: every key of `files`, every value of `autosaves`, `settings` by a prefix
    const tx = db.transaction(['files', 'autosaves', 'settings'], 'readwrite')
    const files = tx.objectStore('files').getAllKeys()
    const copies = tx.objectStore('autosaves').getAll()
    const records = tx.objectStore('settings').getAll(IDBKeyRange.bound('recent:', 'recent:\uffff'))
    await new Promise((resolve) => (records.onsuccess = resolve))
    expect([files.result, copies.result, records.result]).toEqual([[file.id], [small], []])
    const newer = { ...file, bytes: new Uint8Array([1]) }
    tx.objectStore('autosaves').put(newer, file.id)
    expect(await storage.get('autosaves', file.id)).toEqual(newer)
    expect(await storage.all('autosaves')).toEqual([newer, small])
    expect((await storage.keys('autosaves')).sort()).toEqual([file.id, small.id])
    await storage.write([{ store: 'autosaves', key: file.id, delete: true }])
    expect(await storage.all('autosaves')).toEqual([small])
    db.close()
    await storage.close()
  })

  it('the parts of a file an older tab removed or stored whole are swept, and no others', async () => {
    const storage = new IndexedDbStorage('sweep-test', () => factory)
    await storage.keys('files')
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = factory.open('sweep-test')
      open.onsuccess = () => resolve(open.result)
    })
    const file = (id: string) => ({ ...document(), id })
    const tx = db.transaction(['files', 'autosaves', 'settings'], 'readwrite')
    for (const store of ['files', 'autosaves'])
      for (const id of ['kept', 'removed', 'replaced']) {
        const settings = tx.objectStore('settings')
        const head = { ...file(id), bytes: { parts: 6 } }
        settings.put(file(id).bytes.slice(0, 4), [0, store, id, 0])
        settings.put(file(id).bytes.slice(4), [0, store, id, 4])
        // the older tab knows neither the parts nor the head of a recovery copy
        if (store === 'autosaves') settings.put(head, [id])
        else if (id === 'kept') tx.objectStore(store).put(head, id)
        if (id === 'replaced') tx.objectStore(store).put(file(id), id)
      }
    tx.objectStore('settings').put({ value: 1 }, 'a setting')
    await new Promise((resolve) => (tx.oncomplete = resolve))
    await storage.sweep()
    const keys = db.transaction('settings').objectStore('settings').getAllKeys()
    await new Promise((resolve) => (keys.onsuccess = resolve))
    // a recovery copy whose head is there may be work nobody has seen since
    expect(keys.result).toEqual([
      'a setting',
      [0, 'autosaves', 'kept', 0],
      [0, 'autosaves', 'kept', 4],
      [0, 'autosaves', 'removed', 0],
      [0, 'autosaves', 'removed', 4],
      [0, 'files', 'kept', 0],
      [0, 'files', 'kept', 4],
      ['kept'],
      ['removed'],
    ])
    for (const store of ['files', 'autosaves'] as const)
      for (const id of ['kept', 'replaced']) expect(await storage.get(store, id)).toEqual(file(id))
    db.close()
    await storage.close()
  })

  it('the list of recovery copies passes over the ones it cannot read only for who asks', async () => {
    const storage = new IndexedDbStorage('damaged-test', () => factory)
    const platform = createPlatform({ storage })
    await platform.autosave.put({ ...document(), id: 'older' })
    await platform.autosave.put({ ...document(), id: 'newer', lastModified: 20 })
    await platform.autosave.put({ ...document(), id: 'unread' })
    // a record that lost its bytes, and one the browser refuses to hand out
    await storage.write([{ store: 'autosaves', key: 'empty', value: { id: 'empty', name: 'a' } }])
    const get = IDBObjectStore.prototype.get
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (
      this: IDBObjectStore,
      key,
    ) {
      if (key === 'unread') throw new DOMException('Failed to read', 'UnknownError')
      return get.call(this, key)
    })
    await expect(platform.autosave.list()).rejects.toThrow()
    const unreadable: string[] = []
    const read = await platform.autosave.list((id) => unreadable.push(id))
    expect(read.map(({ id }) => id)).toEqual(['newer', 'older'])
    expect(unreadable.sort()).toEqual(['empty', 'unread'])
    expect((await storage.keys('autosaves')).sort()).toEqual(['empty', 'newer', 'older', 'unread'])
    await storage.close()
  })

  it('a removed file leaves the recovery copy in parts of the same document', async () => {
    const storage = new IndexedDbStorage('same-id-test', () => factory)
    const file = { ...document(), bytes: new Uint8Array(PART + 1).fill(7) }
    await storage.write([
      { store: 'files', key: file.id, value: { id: file.id, file, accessedAt: 3 } },
      { store: 'autosaves', key: file.id, value: file },
    ])
    await storage.write([{ store: 'files', key: file.id, delete: true }])
    await storage.update({ store: 'files', key: file.id }, ['autosaves'], (stored, copies) => {
      expect([stored, copies]).toEqual([undefined, [file.id]])
      return []
    })
    expect(equalFileContent(await storage.get('autosaves', file.id), file)).toBe(true)
    await storage.close()
  })

  it('a large file whose buffer is given away while it is stored is not stored', async () => {
    const storage = new IndexedDbStorage('detached-test', () => factory)
    const file = { ...document(), bytes: new Uint8Array(20 * 1024 * 1024) }
    await storage.write([{ store: 'autosaves', key: file.id, value: document() }])
    const put = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      value,
      key,
    ) {
      if (value instanceof Uint8Array && file.bytes.length)
        structuredClone(file.bytes, { transfer: [file.bytes.buffer] })
      return put.call(this, value, key)
    })
    const written = storage.write([{ store: 'autosaves', key: file.id, value: file }])
    await expect(written).rejects.toThrow()
    expect(await storage.get('autosaves', file.id)).toEqual(document())
    await storage.close()
  })

  it('a large recovery copy is compared part by part, and only an equal one is removed', async () => {
    const storage = new IndexedDbStorage('compare-test', () => factory)
    const file = { ...document(), bytes: new Uint8Array(PART * 2 + 5).fill(7) }
    const changed = { ...file, bytes: file.bytes.slice() }
    changed.bytes[PART * 2 + 4] = 8
    await storage.write([{ store: 'autosaves', key: file.id, value: file }])
    const removeEqual = (ifFileEquals: OfficeFile) =>
      storage.write([{ store: 'autosaves', key: file.id, delete: true, ifFileEquals }])
    for (const other of [changed, { ...file, name: 'b.xlsx' }, document()]) {
      await removeEqual(other)
      expect(await storage.keys('autosaves')).toEqual([file.id])
    }
    const compared = vi.mocked(sameBytes).mockClear()
    await removeEqual(file)
    expect(await storage.get('autosaves', file.id)).toBeUndefined()
    // the same array on both sides is answered at once
    const read = compared.mock.calls.filter(([left, right]) => left !== right)
    expect(read.map(([left]) => left.length)).toEqual([PART, PART, 5])
    await storage.close()
  })

  it('does not delete a newer recovery during an atomic save transaction', async () => {
    const storage = new IndexedDbStorage('recovery-test', () => factory)
    const original = document()
    const newer = { ...original, bytes: new Uint8Array([99]) }
    await storage.write([{ store: 'autosaves', key: original.id, value: newer }])
    await storage.write([
      { store: 'files', key: original.id, value: original },
      { store: 'autosaves', key: original.id, delete: true, ifFileEquals: original },
    ])
    expect(await storage.get('autosaves', original.id)).toEqual(newer)
    await storage.write([
      { store: 'autosaves', key: original.id, delete: true, ifFileEquals: newer },
    ])
    expect(await storage.get('autosaves', original.id)).toBeUndefined()
    await storage.close()
  })

  it('fails visibly when IndexedDB is unavailable, without ephemeral success', async () => {
    const storage = new IndexedDbStorage('unavailable', () => undefined)
    await expect(storage.write([{ store: 'settings', key: 'x', value: 1 }])).rejects.toMatchObject({
      code: 'storage-unavailable',
    })
    await expect(storage.get('settings', 'x')).rejects.toMatchObject({
      code: 'storage-unavailable',
    })
  })

  it('names a storage update blocked by another tab with its own code', async () => {
    const blocked = {
      open: () => {
        const request = {} as IDBOpenDBRequest
        queueMicrotask(() => request.onblocked?.(new Event('blocked') as IDBVersionChangeEvent))
        return request
      },
    } as unknown as IDBFactory
    const storage = new IndexedDbStorage('blocked', () => blocked)
    await expect(storage.get('settings', 'x')).rejects.toMatchObject({ code: 'storage-blocked' })
  })

  it('can reopen after close and safely handles empty writes', async () => {
    const storage = new IndexedDbStorage('reopen-test', () => factory)
    await storage.write([])
    await storage.write([{ store: 'settings', key: 'x', value: 1 }])
    await storage.close()
    expect(await storage.get('settings', 'x')).toBe(1)
    await storage.close()
  })

  it('update reads, plans and writes in one transaction that no other write interleaves with', async () => {
    const storage = new IndexedDbStorage('update-test', () => factory)
    await storage.write([{ store: 'files', key: 'stray', value: 1 }])
    // two overlapping read-modify-writes: each sees the other's result, none is lost
    const add = (name: string) =>
      storage.update<string[]>(
        { store: 'settings', key: 'names' },
        ['files', 'handles'],
        (names = [], files, handles) => [
          { store: 'settings', key: 'names', value: [...names, name] },
          { store: 'files', key: name, value: files!.length + handles!.length },
        ],
      )
    await Promise.all([add('a'), add('b')])
    expect(await storage.get('settings', 'names')).toEqual(['a', 'b'])
    expect(await storage.get('files', 'a')).toBe(1)
    expect(await storage.get('files', 'b')).toBe(2)
    // a plan that throws, or writes outside the read stores, writes nothing
    await expect(
      storage.update({ store: 'settings', key: 'names' }, ['files'], () => {
        throw new Error('no plan')
      }),
    ).rejects.toThrow()
    await expect(
      storage.update({ store: 'settings', key: 'names' }, ['files'], () => [
        { store: 'files', key: 'stray', delete: true },
        { store: 'handles', key: 'x', value: 1 },
      ]),
    ).rejects.toThrow()
    expect(await storage.get('files', 'stray')).toBe(1)
    await storage.close()
  })
})
