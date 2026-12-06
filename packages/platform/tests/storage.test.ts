// SPDX-License-Identifier: Apache-2.0
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { IndexedDbStorage } from '../src/storage'
import { createPlatform } from '../src/platform'
import type { OfficeFile } from '../src/types'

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
})

describe('IndexedDB durability', () => {
  it('two windows swapping the same expected setting at once: exactly one writes', async () => {
    // two connections to one database, as two tabs have
    const a = createPlatform({ storage: new IndexedDbStorage('swap-test', () => factory) })
    const b = createPlatform({ storage: new IndexedDbStorage('swap-test', () => factory) })
    const results = await Promise.all([
      a.settings.swap!('rev', undefined, { rev: 1, key: 'from-a' }),
      b.settings.swap!('rev', undefined, { rev: 1, key: 'from-b' }),
    ])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await a.settings.get('key', '')).toBe(results[0] ? 'from-a' : 'from-b')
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
      storage.update<string[]>({ store: 'settings', key: 'names' }, 'files', (names = [], keys) => [
        { store: 'settings', key: 'names', value: [...names, name] },
        { store: 'files', key: name, value: keys.length },
      ])
    await Promise.all([add('a'), add('b')])
    expect(await storage.get('settings', 'names')).toEqual(['a', 'b'])
    expect(await storage.get('files', 'a')).toBe(1)
    expect(await storage.get('files', 'b')).toBe(2)
    // a plan that throws, or writes outside the read stores, writes nothing
    await expect(
      storage.update({ store: 'settings', key: 'names' }, 'files', () => {
        throw new Error('no plan')
      }),
    ).rejects.toThrow()
    await expect(
      storage.update({ store: 'settings', key: 'names' }, 'files', () => [
        { store: 'files', key: 'stray', delete: true },
        { store: 'handles', key: 'x', value: 1 },
      ]),
    ).rejects.toThrow()
    expect(await storage.get('files', 'stray')).toBe(1)
    await storage.close()
  })
})
