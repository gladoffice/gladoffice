// SPDX-License-Identifier: Apache-2.0
// The limit on the copies kept for Recent files (docs/spec/shell.md, Recent files).
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPlatform } from '../src/platform'
import { IndexedDbStorage } from '../src/storage'
import type { BrowserFileHandle, OfficeFile, StoreName } from '../src/types'

/** the files on this machine's disk, by name */
let disk: Map<string, string>
/** when each was changed there, if after the copies were stored */
let changed: Map<string, number>
let permission: PermissionState
const asked = vi.fn()
let factory: IDBFactory

function handleOf(name: string): BrowserFileHandle {
  return {
    name,
    getFile: async () => {
      if (permission !== 'granted') throw new DOMException('Not allowed', 'NotAllowedError')
      if (!disk.has(name)) throw new DOMException('Not found', 'NotFoundError')
      return new File([disk.get(name)!], name, { lastModified: changed.get(name) ?? 0 })
    },
    queryPermission: async () => permission,
    requestPermission: async () => {
      asked(name)
      return (permission = permission === 'prompt' ? 'granted' : permission)
    },
    createWritable: async () => ({
      write: async (bytes) => void disk.set(name, new TextDecoder().decode(bytes)),
      close: async () => {},
    }),
  }
}
/** a browser stores real handles; the fake one stores their names */
class DiskStorage extends IndexedDbStorage {
  override async get<T>(store: StoreName, key: string) {
    const value = await super.get<T>(store, key)
    if (store !== 'handles' || !value) return value
    return { id: key, handle: handleOf((value as unknown as { handle: string }).handle) } as T
  }
  override async write(mutations: Parameters<IndexedDbStorage['write']>[0]) {
    await super.write(
      mutations.map((entry) =>
        entry.store === 'handles' && entry.value
          ? { ...entry, value: { id: entry.key, handle: `${entry.key}.txt` } }
          : entry,
      ),
    )
  }
}
/** a tab of the app on this browser's storage */
function tab() {
  const storage = new DiskStorage('limit-test', () => factory)
  const platform = createPlatform({ storage, pickers: () => ({}), download: async () => {} })
  const copies = async () => (await storage.keys('files')).sort()
  const listed = async () => (await platform.files.recent()).map(({ id }) => id)
  const limit = (bytes: number, inUse: string[] = []) =>
    platform.files.limitCopies!(bytes, new Set(inUse))
  return { storage, platform, copies, listed, limit }
}
const file = (id: string): OfficeFile => ({
  id,
  name: `${id}.txt`,
  bytes: new TextEncoder().encode(disk.get(`${id}.txt`) ?? '0123456789'),
  mimeType: 'text/plain',
  lastModified: 5,
})
/** ten bytes each, opened in this order, as an older app stored them: no record */
async function store(ids: string[], options: { handle?: boolean } = {}) {
  const { storage } = tab()
  for (const [index, id] of ids.entries()) {
    if (options.handle !== false) disk.set(`${id}.txt`, '0123456789')
    await storage.write([
      { store: 'files', key: id, value: { id, file: file(id), accessedAt: index } },
      ...(options.handle === false
        ? []
        : [{ store: 'handles' as const, key: id, value: { id, handle: {} } }]),
    ])
  }
}

beforeEach(() => {
  factory = new IDBFactory()
  disk = new Map()
  changed = new Map()
  permission = 'granted'
  asked.mockClear()
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
})
afterEach(() => vi.unstubAllGlobals())

it('over the limit the oldest copies go, no more than needed, and their files stay listed', async () => {
  await store(['a', 'b', 'c', 'd'])
  const { copies, listed, limit, storage } = tab()
  await listed()
  await limit(40)
  expect(await copies()).toEqual(['a', 'b', 'c', 'd'])
  await limit(25)
  expect(await copies()).toEqual(['c', 'd'])
  expect(await listed()).toEqual(['d', 'c', 'b', 'a'])
  // a new start lists them too, and counts only what is kept
  const next = tab()
  expect(await next.listed()).toEqual(['d', 'c', 'b', 'a'])
  await next.limit(20)
  expect(await next.copies()).toEqual(['c', 'd'])
  expect(await storage.get('handles', 'a')).toBeDefined()
})

it('a copy in use, with unsaved work or with no file on disk never goes, whatever the total', async () => {
  await store(['only'], { handle: false })
  await store(['used', 'unsaved', 'gone', 'free'])
  disk.delete('gone.txt')
  const { storage, platform, copies, listed, limit } = tab()
  await platform.autosave.put(file('unsaved'))
  await listed()
  await limit(1, ['used'])
  expect(await copies()).toEqual(['gone', 'only', 'unsaved', 'used'])
  expect(await platform.autosave.get('unsaved')).toBeDefined()
  expect(await storage.keys('files')).toHaveLength(4)
})

it('a file changed on disk since keeps its copy, also after it was opened again from the list', async () => {
  await store(['emptied', 'edited', 'same'])
  const { platform, copies, listed, limit } = tab()
  await listed()
  disk.set('emptied.txt', '')
  // of the same length, but later than the copy
  disk.set('edited.txt', 'abcdefghij')
  changed.set('edited.txt', 1000)
  // the file may not be read without asking: the copy opens, no newer than it was
  permission = 'prompt'
  await platform.files.get('edited', { ask: true })
  permission = 'granted'
  await platform.files.get('emptied', { ask: true })
  await limit(1)
  expect(await copies()).toEqual(['edited', 'emptied'])
  // read, its copy is what the disk holds
  await platform.files.get('edited', { ask: true })
  await limit(1)
  expect(await copies()).toEqual(['emptied'])
})

it('the desktop app compares sizes only, as its files tell no date', async () => {
  await store(['a', 'b'])
  const { storage, copies, listed, limit } = tab()
  await listed()
  const get = storage.get.bind(storage)
  const ranges = async (size: number) => ({ size, read: async () => new Uint8Array() })
  storage.get = async <T>(name: StoreName, key: string) =>
    name === 'handles'
      ? ({ id: key, handle: { name: key, ranges: () => ranges(key === 'a' ? 10 : 11) } } as T)
      : get<T>(name, key)
  await limit(1)
  expect(await copies()).toEqual(['b'])
})

it('a folder without its mimetype file is no document, so the copy stays', async () => {
  await store(['a'])
  const { storage, copies, listed, limit } = tab()
  await listed()
  const entries = new Set(['.git'])
  const folder = {
    kind: 'directory',
    name: 'a.gladdoc',
    values: async function* () {
      for (const name of entries) yield { kind: 'file', name }
    },
    getFileHandle: async (name: string) => {
      if (!entries.has(name)) throw new DOMException('Not found', 'NotFoundError')
      return {}
    },
  }
  const get = storage.get.bind(storage)
  storage.get = async <T>(name: StoreName, key: string) =>
    name === 'handles' ? ({ id: key, handle: folder } as T) : get<T>(name, key)
  await limit(1)
  expect(await copies()).toEqual(['a'])
  entries.add('mimetype')
  await limit(1)
  expect(await copies()).toEqual([])
})

it('a file opened from the list counts as opened last; a tab coming back does not', async () => {
  await store(['daily', 'x', 'y'])
  const { platform, copies, listed, limit } = tab()
  await listed()
  await platform.files.get('x')
  expect(await listed()).toEqual(['y', 'x', 'daily'])
  await platform.files.get('daily', { ask: true })
  expect(await listed()).toEqual(['daily', 'y', 'x'])
  await limit(10)
  expect(await copies()).toEqual(['daily'])
})

it('opened with storage full, a file whose copy went stays listed', async () => {
  await store(['a', 'b'])
  const { storage, platform, copies, listed, limit } = tab()
  await listed()
  await limit(10)
  const write = storage.write.bind(storage)
  storage.write = async (mutations) => {
    if (mutations.some(({ store, ...entry }) => store === 'files' && 'value' in entry))
      throw new DOMException('Full', 'QuotaExceededError')
    return write(mutations)
  }
  expect(await platform.files.get('a', { ask: true })).toMatchObject({ name: 'a.txt' })
  expect(await copies()).toEqual(['b'])
  expect(await listed()).toEqual(['a', 'b'])
})

it('a downloaded file keeps its copy: a browser never says that the download arrived', async () => {
  const { platform, copies, limit } = tab()
  await platform.files.save(file('sent'))
  await limit(1)
  expect(await copies()).toEqual(['sent'])
})

it('a handle that is refused or would have to ask keeps its copy, and nothing asks', async () => {
  await store(['a'])
  const { copies, listed, limit } = tab()
  await listed()
  for (permission of ['denied', 'prompt'] as const) {
    await limit(1)
    expect(await copies()).toEqual(['a'])
  }
  expect(asked).not.toHaveBeenCalled()
  permission = 'granted'
  await limit(1)
  expect(await copies()).toEqual([])
})

it('a file whose copy went opens from disk, asking first, and its copy is kept again', async () => {
  await store(['a', 'b'])
  const { platform, copies, listed, limit } = tab()
  await listed()
  await limit(10)
  disk.set('a.txt', 'changed on disk')
  permission = 'prompt'
  // nothing asks unless the user opens it
  expect(await platform.files.get('a')).toBeUndefined()
  expect(asked).not.toHaveBeenCalled()
  const opened = await platform.files.get('a', { ask: true })
  expect(asked).toHaveBeenCalledTimes(1)
  expect(opened).toMatchObject({ id: 'a', name: 'a.txt' })
  expect(new TextDecoder().decode(opened!.bytes)).toBe('changed on disk')
  expect(await copies()).toEqual(['a', 'b'])
  expect(await listed()).toEqual(['a', 'b'])
})

it('a file that may be read but not written is read without asking', async () => {
  await store(['a', 'b'])
  const { storage, platform, listed, limit } = tab()
  await listed()
  await limit(10)
  const get = storage.get.bind(storage)
  storage.get = async <T>(name: StoreName, key: string) => {
    if (name !== 'handles') return get<T>(name, key)
    const queryPermission = async ({ mode }: { mode: string }) =>
      mode === 'read' ? 'granted' : 'prompt'
    return { id: key, handle: { ...handleOf('a.txt'), queryPermission } } as T
  }
  expect(await platform.files.get('a')).toMatchObject({ name: 'a.txt' })
  expect(asked).not.toHaveBeenCalled()
})

it('a renamed file whose copy went stays listed, and this session asks where to save it', async () => {
  await store(['a', 'b'])
  const { storage, platform, listed, limit } = tab()
  await listed()
  await limit(10)
  expect(await platform.files.rename!('a', 'renamed.txt')).toBe('save-as')
  expect(await listed()).toEqual(['b', 'a'])
  expect(await storage.get('handles', 'a')).toBeDefined()
  await platform.files.save({ ...file('a'), name: 'renamed.txt', bytes: new Uint8Array(3) })
  expect(disk.get('a.txt')).toBe('0123456789')
})

it('a refusal or a file that cannot be reached says so and keeps the entry', async () => {
  await store(['a', 'b'])
  const { platform, listed, limit } = tab()
  await listed()
  await limit(10)
  permission = 'denied'
  await expect(platform.files.get('a', { ask: true })).rejects.toMatchObject({
    code: 'read-denied',
  })
  expect(await listed()).toEqual(['b', 'a'])
  permission = 'granted'
  disk.delete('a.txt')
  await expect(platform.files.get('a', { ask: true })).rejects.toThrow()
  expect(await listed()).toEqual(['b', 'a'])
  // its drive is back
  disk.set('a.txt', 'back')
  expect(await platform.files.get('a', { ask: true })).toMatchObject({ name: 'a.txt' })
})

it('an entry without its copy goes when its handle does, and Clear history forgets it', async () => {
  await store(['a', 'b', 'c'])
  const { storage, platform, listed, limit } = tab()
  await listed()
  await limit(10)
  await storage.write([{ store: 'handles', key: 'a', delete: true }])
  expect(await listed()).toEqual(['c', 'b'])
  await platform.files.forget(['b'])
  expect(await listed()).toEqual(['c'])
  expect(await storage.keys('settings')).toEqual(['recent:c'])
})

it('two tabs at the limit at once drop no more than one would', async () => {
  await store(['a', 'b', 'c', 'd'])
  const [one, two] = [tab(), tab()]
  await one.listed()
  await Promise.all([one.limit(25), two.limit(25)])
  expect(await one.copies()).toEqual(['c', 'd'])
  expect(await two.listed()).toEqual(['d', 'c', 'b', 'a'])
})

it.each([
  [
    'saves it',
    async (other: ReturnType<typeof tab>) =>
      void (await other.platform.files.save(file('a')).catch(() => {})),
  ],
  [
    'has unsaved work in it',
    (other: ReturnType<typeof tab>) => other.platform.autosave.put(file('a')),
  ],
])('a copy stays when another tab %s just before it goes', async (_, act) => {
  await store(['a'])
  const { storage, copies, listed, limit } = tab()
  const other = tab()
  await listed()
  const update = storage.update.bind(storage)
  storage.update = async (...given) => {
    await act(other)
    return update(...given)
  }
  await limit(1)
  expect(await copies()).toEqual(['a'])
})

it('an older tab that opens such a file again has it listed as it now is', async () => {
  await store(['a', 'b'])
  const { copies, listed, limit, platform } = tab()
  await listed()
  await limit(10)
  // it knows no records
  const old = new IndexedDbStorage('limit-test', () => factory)
  const again = { ...file('a'), name: 'renamed.txt' }
  await old.write([{ store: 'files', key: 'a', value: { id: 'a', file: again, accessedAt: 99 } }])
  expect((await platform.files.recent())[0]).toMatchObject({ id: 'a', name: 'renamed.txt' })
  await limit(10)
  expect(await copies()).toEqual(['a'])
})

it("the browser's storage estimate has no say", async () => {
  await store(['a', 'b'])
  const { copies, listed, limit } = tab()
  await listed()
  for (const estimate of [
    async () => ({ usage: 1e15, quota: 1 }),
    async () => ({ usage: 0, quota: 0 }),
    async () => Promise.reject(new Error('no estimate')),
  ]) {
    vi.stubGlobal('navigator', { storage: { estimate } })
    await limit(20)
    expect(await copies()).toEqual(['a', 'b'])
  }
  vi.stubGlobal('navigator', { storage: { estimate: async () => ({ usage: 0, quota: 1e15 }) } })
  await limit(10)
  expect(await copies()).toEqual(['b'])
})
