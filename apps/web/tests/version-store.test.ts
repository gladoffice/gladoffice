// SPDX-License-Identifier: Apache-2.0
// The version store (docs/spec/version-history.md, What is kept; Storage and retention).
import { beforeEach, expect, it } from 'vitest'
import type { OfficeFile, PlatformStorage, StorageMutation, StoreName } from '@gladoffice/platform'
import { MAX_TOTAL_BYTES, MAX_VERSIONS_PER_FILE, createVersionStore } from '../src/versions/store'

/** an in-memory storage: one Map per store, a write applied whole, an update read and applied at once */
function memoryStorage() {
  const stores = new Map<StoreName, Map<string, unknown>>()
  const store = (name: StoreName) => {
    if (!stores.has(name)) stores.set(name, new Map())
    return stores.get(name)!
  }
  const apply = (mutations: StorageMutation[]) => {
    for (const entry of mutations)
      if (entry.delete) store(entry.store).delete(entry.key)
      else store(entry.store).set(entry.key, structuredClone(entry.value))
  }
  const storage: PlatformStorage = {
    async get<T>(name: StoreName, key: string) {
      return structuredClone(store(name).get(key)) as T | undefined
    },
    async all<T>(name: StoreName) {
      return [...store(name).values()].map((value) => structuredClone(value)) as T[]
    },
    async keys(name: StoreName) {
      return [...store(name).keys()]
    },
    async write(mutations: StorageMutation[]) {
      apply(mutations)
    },
    async update<T>(
      read: { store: StoreName; key: string },
      keysOf: StoreName[],
      plan: (value: T | undefined, ...keys: string[][]) => StorageMutation[],
    ) {
      const value = structuredClone(store(read.store).get(read.key)) as T | undefined
      apply(plan(value, ...keysOf.map((name) => [...store(name).keys()])))
    },
  }
  return { storage, store }
}

let clock = 1000
let ids = 0
let memory: ReturnType<typeof memoryStorage>
let versions: ReturnType<typeof createVersionStore>
beforeEach(() => {
  clock = 1000
  ids = 0
  memory = memoryStorage()
  versions = createVersionStore({
    storage: memory.storage,
    now: () => clock,
    createId: () => `v${++ids}`,
  })
})

const file = (text: string, id = 'report', size?: number): OfficeFile => ({
  id,
  name: `${id}.docx`,
  bytes: size === undefined ? new TextEncoder().encode(text) : new Uint8Array(size).fill(1),
  mimeType: 'application/docx',
  lastModified: 1,
})

async function save(saved: OfficeFile, replaced?: OfficeFile) {
  clock += 1000
  await versions.record(saved, replaced && Promise.resolve(replaced))
}

it('each save keeps a version, newest first, with its time, name and size', async () => {
  await save(file('one'))
  await save(file('two!'))
  const list = await versions.list('report')
  expect(list.map((entry) => [entry.savedAt, entry.name, entry.size])).toEqual([
    [3000, 'report.docx', 4],
    [2000, 'report.docx', 3],
  ])
  const newest = await versions.read(list[0]!)
  expect(new TextDecoder().decode(newest!.bytes)).toBe('two!')
  expect(newest).toMatchObject({ id: 'report', name: 'report.docx', lastModified: 3000 })
  // another file's versions are its own
  await save(file('other', 'plan'))
  expect(await versions.list('report')).toHaveLength(2)
  expect(await versions.list('plan')).toHaveLength(1)
})

it('a file the tab reopens on under a new id takes over its source’s versions', async () => {
  // a package saved as its other form: the history follows the document (shell.md, Save as type)
  await save(file('one'))
  await save(file('two'))
  clock += 1000
  await versions.record(file('folder', 'folder'), undefined, 'report')
  expect(await versions.list('report')).toEqual([])
  expect((await versions.list('folder')).map((entry) => entry.size)).toEqual([6, 3, 3])
})

it('a save identical to the newest version keeps no second copy', async () => {
  await save(file('same'))
  await save(file('same'))
  expect(await versions.list('report')).toHaveLength(1)
  // an older identical one is still a new version: the file went back to it
  await save(file('changed'))
  await save(file('same'))
  expect(await versions.list('report')).toHaveLength(3)
})

it('the first save also keeps the copy it replaced, dated by that file', async () => {
  const opened = { ...file('as opened'), lastModified: 1500 }
  await save(file('edited'), opened)
  const list = await versions.list('report')
  expect(list.map((entry) => entry.savedAt)).toEqual([2000, 1500])
  expect(new TextDecoder().decode((await versions.read(list[1]!))!.bytes)).toBe('as opened')
  // a later save keeps no second copy of what it replaced while that is the newest version
  await save(file('again'), file('edited'))
  expect(await versions.list('report')).toHaveLength(3)
  // a replaced copy equal to the saved bytes, or another file's, is not kept
  await save(file('x', 'plan'), file('x', 'plan'))
  await save(file('y', 'notes'), file('z', 'other'))
  expect(await versions.list('plan')).toHaveLength(1)
  expect(await versions.list('notes')).toHaveLength(1)
  // a replaced copy dated in the future (a wrong file clock) is still the older one
  await save(file('new', 'clock'), { ...file('old', 'clock'), lastModified: 9e12 })
  const clocked = await versions.list('clock')
  expect(clocked[0]!.size).toBe(3)
  expect(clocked[1]!.savedAt).toBeLessThan(clocked[0]!.savedAt)
})

it('a save keeps the copy it replaced when the file changed since its newest version', async () => {
  // saved here, then edited in another program, reopened, restored to the first version and saved
  await save(file('one'))
  await save(file('two'))
  const outside = { ...file('edited in Word'), lastModified: 3500 }
  await save(file('one'), outside)
  const list = await versions.list('report')
  const text = async (i: number) => new TextDecoder().decode((await versions.read(list[i]!))!.bytes)
  expect(list).toHaveLength(4)
  expect([await text(0), await text(1), await text(2)]).toEqual(['one', 'edited in Word', 'two'])
  // dated between the newest version and this save even when its clock is off
  await save(file('three'), { ...file('changed again'), lastModified: 1 })
  const later = await versions.list('report')
  expect(later[1]!.savedAt).toBeGreaterThan(later[2]!.savedAt)
  expect(later[1]!.savedAt).toBeLessThan(later[0]!.savedAt)
  // a replaced copy equal to the newest version is not kept again
  await save(file('four'), file('three'))
  expect(await versions.list('report')).toHaveLength(7)
})

it('a file keeps its last 20 versions, the oldest pruned first', async () => {
  expect(MAX_VERSIONS_PER_FILE).toBe(20)
  for (let i = 0; i < 25; i++) await save(file(`version ${i}`))
  const list = await versions.list('report')
  expect(list).toHaveLength(20)
  expect(new TextDecoder().decode((await versions.read(list.at(-1)!))!.bytes)).toBe('version 5')
  // the pruned versions' bytes are gone too
  expect(memory.store('files').size).toBe(20)
})

it('all versions stay under 200 MiB, the oldest of any file pruned first', async () => {
  expect(MAX_TOTAL_BYTES).toBe(200 * 1024 * 1024)
  // the same rule at a 200-byte cap
  versions = createVersionStore({
    storage: memory.storage,
    now: () => clock,
    createId: () => `v${++ids}`,
    maxTotalBytes: 200,
  })
  await save(file('', 'a', 90))
  await save(file('', 'b', 90))
  await save({ ...file('', 'a', 30), bytes: new Uint8Array(30).fill(2) })
  // 210 bytes: the oldest, a's first version, goes
  expect((await versions.list('a')).map((entry) => entry.size)).toEqual([30])
  expect(await versions.list('b')).toHaveLength(1)
  expect(memory.store('files').size).toBe(2)
  // a version larger than the cap is not kept, and nothing is pruned for it
  await save(file('', 'huge', 201))
  expect(await versions.list('huge')).toEqual([])
  expect(memory.store('files').size).toBe(2)
})

it('forgetting files removes their versions and bytes', async () => {
  await save(file('one'))
  await save(file('two'))
  await save(file('kept', 'plan'))
  await versions.forget(['report', 'unknown'])
  expect(await versions.list('report')).toEqual([])
  expect(await versions.list('plan')).toHaveLength(1)
  expect(memory.store('files').size).toBe(1)
})

it('overlapping records and forgets work from the current index and leave no stray bytes', async () => {
  versions = createVersionStore({
    storage: memory.storage,
    now: () => clock,
    createId: () => `v${++ids}`,
    maxTotalBytes: 6,
  })
  // two saves of one window at once, at a six-byte cap: the later prunes the earlier
  await Promise.all([
    versions.record(file('', 'a', 6)),
    versions.record({ ...file('', 'b', 6), bytes: new Uint8Array(6).fill(2) }),
  ])
  const entries = [...(await versions.list('a')), ...(await versions.list('b'))]
  expect(entries).toHaveLength(1)
  expect([...memory.store('files').keys()]).toEqual([entries[0]!.id])
  // a forget overlapping a record of another file keeps that record and removes all of its own
  versions = createVersionStore({
    storage: memory.storage,
    now: () => clock,
    createId: () => `v${++ids}`,
  })
  await Promise.all([versions.forget(['a', 'b']), versions.record(file('kept', 'c'))])
  expect(await versions.list('a')).toEqual([])
  expect(await versions.list('b')).toEqual([])
  expect(await versions.list('c')).toHaveLength(1)
  expect(memory.store('files').size).toBe(1)
})

it('a forget waits for a record of the same file still under way', async () => {
  // a large save still hashing (or reading the copy it replaced) when the file leaves Recent
  let read!: (file: OfficeFile) => void
  const replaced = new Promise<OfficeFile>((resolve) => (read = resolve))
  const recording = versions.record(file('private'), replaced)
  const forgetting = versions.forget(['report'])
  read(file('as opened'))
  await Promise.all([recording, forgetting])
  expect(await versions.list('report')).toEqual([])
  expect(memory.store('files').size).toBe(0)
})

it('bytes no entry names are deleted by the next record or forget', async () => {
  memory.store('files').set('stray', new Uint8Array(3))
  await save(file('one'))
  expect([...memory.store('files').keys()]).toEqual(['v1'])
  memory.store('files').set('stray', new Uint8Array(3))
  await versions.forget(['unknown'])
  expect([...memory.store('files').keys()]).toEqual(['v1'])
})

it('the index is stored as { v: 1, entries }; a bare list from before reads and is written back wrapped', async () => {
  await save(file('one'))
  const stored = memory.store('settings').get('index') as { v: number; entries: unknown[] }
  expect(stored.v).toBe(1)
  expect(stored.entries).toHaveLength(1)
  // an index written before the freeze: a bare list
  memory.store('settings').set('index', stored.entries)
  expect(await versions.list('report')).toHaveLength(1)
  await save(file('two'))
  expect(memory.store('settings').get('index')).toMatchObject({ v: 1, entries: [{}, {}] })
})

it('an index of a newer version lists nothing and is never written over', async () => {
  const newer = { v: 2, entries: [{ id: 'x' }], more: true }
  memory.store('settings').set('index', newer)
  memory.store('files').set('x', new Uint8Array(2))
  expect(await versions.list('report')).toEqual([])
  await save(file('one'))
  await versions.forget(['report'])
  expect(memory.store('settings').get('index')).toEqual(newer)
  expect([...memory.store('files').keys()]).toEqual(['x'])
})

it('equal or earlier clock times preserve save order and the latest bytes at the limit', async () => {
  versions = createVersionStore({ storage: memory.storage, now: () => clock, maxPerFile: 2 })
  await versions.record(file('a'))
  await versions.record(file('bb'))
  expect((await versions.list('report')).map((entry) => entry.size)).toEqual([2, 1])
  clock = 900
  await versions.record(file('new'))
  await versions.record(file('new'))
  const list = await versions.list('report')
  expect(list.map((entry) => entry.savedAt)).toEqual([900, 1000])
  expect((await versions.read(list[0]!))!.bytes).toEqual(file('new').bytes)
})

it('a new file id takes along a save still reading its replaced copy', async () => {
  let release!: (value: OfficeFile) => void
  const replaced = new Promise<OfficeFile>((resolve) => (release = resolve))
  const first = versions.record(file('edit'), replaced)
  const next = versions.record(file('folder', 'folder'), undefined, 'report')
  release(file('old'))
  await Promise.all([first, next])
  expect(await versions.list('report')).toEqual([])
  expect((await versions.list('folder')).map((entry) => entry.size)).toEqual([6, 4, 3])
})
