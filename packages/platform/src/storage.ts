// SPDX-License-Identifier: Apache-2.0
import { PlatformError, platformError } from './errors'
import { sameBytes } from './same-bytes'
import type { OfficeFile, PlatformStorage, StorageMutation, StoreName } from './types'

/** Compare recovery content, not timestamps: a later identical recovery is still redundant. */
export function equalFileContent(left: OfficeFile | undefined, right: OfficeFile): boolean {
  if (!left || left.id !== right.id || left.name !== right.name || left.mimeType !== right.mimeType)
    return false
  // `every` with a callback per byte took 0.5 s on a 24 MB workbook's save (spreadsheet.md,
  // Large CSVs); `sameBytes` refuses another length at once and compares four bytes a step
  return sameBytes(left.bytes, right.bytes)
}

/**
 * More bytes are stored and read in parts of this size, a task each: IndexedDB clones a value on
 * the page, which half an hour of sound held for 1 to 2.6 s (docs/spec/quality.md, A stored copy).
 * Reading goes by each part's own length, so this may change.
 */
export const PART = 4 * 1024 * 1024
/**
 * A tab of a version before parts may be open beside this one: it takes every key of `files` for a
 * file and every value of `autosaves` for a whole one, but reads `settings` by names alone. So the
 * parts lie there, under `[0, store, key, offset]`, and the head of a recovery copy in parts under
 * `[key]`. An array sorts after every string, so `names` leaves both out.
 */
const side = (store: IDBObjectStore) => store.transaction.objectStore('settings')
const partsOf = ({ name }: IDBObjectStore, key: string) =>
  IDBKeyRange.bound([0, name, key], [0, name, key, []])
const names = () => IDBKeyRange.upperBound([], true)
/** `stores` for a transaction, with the one that holds their parts (a handle has none) */
const scope = (stores: StoreName[]) => [
  ...new Set(stores.some((name) => name !== 'handles') ? [...stores, 'settings'] : stores),
]

type Bytes = Uint8Array | { parts: number } | undefined
type Holder = { bytes?: Bytes; file?: { bytes?: Bytes } } | Uint8Array | undefined
const bytesIn = (value: Holder): Bytes =>
  value instanceof Uint8Array ? value : (value?.file ?? value)?.bytes
/** `value` (a file, a stored file or the bytes themselves) with `bytes` for its own */
const withBytes = (value: Holder, bytes: Bytes): unknown =>
  value instanceof Uint8Array || !value
    ? { bytes, bare: true }
    : value.file
      ? { ...value, file: { ...value.file, bytes } }
      : { ...value, bytes }

/** store `value`, all its parts in the one transaction */
function put(store: IDBObjectStore, value: unknown, key: string): void {
  remove(store, key)
  const bytes = bytesIn(value as Holder)
  if (!(bytes instanceof Uint8Array) || bytes.length <= PART) {
    store.put(value, key)
    return
  }
  const { length } = bytes
  const head = withBytes(value as Holder, { parts: length })
  if (store.name === 'autosaves') side(store).put(head, [key])
  else store.put(head, key)
  const next = (at: number) => {
    if (at >= length) return
    // the caller gave its buffer away meanwhile: nothing is stored
    if (bytes.length !== length) return store.transaction.abort()
    // a copy of the part alone: a clone of a view takes the whole buffer with it
    const request = side(store).put(bytes.slice(at, at + PART), [0, store.name, key, at])
    request.onsuccess = () => next(at + PART)
  }
  next(0)
}

/** hands `done` the value of `key` without its parts; a whole copy an older tab stored is newer */
function find(store: IDBObjectStore, key: string, done: (value: unknown) => void): void {
  const own = store.get(key)
  const last = store.name === 'autosaves' ? side(store).get([key]) : own
  last.onsuccess = () => done(own.result ?? last.result)
}

function ids(store: IDBObjectStore, done: (ids: string[]) => void): void {
  const own = store.getAllKeys(names())
  const heads = IDBKeyRange.bound([''], [[]])
  const last = store.name === 'autosaves' ? side(store).getAllKeys(heads) : own
  last.onsuccess = () => done([...new Set([...own.result, ...last.result].map(String))])
}

/** how many bytes `value` has in parts; undefined when it holds its bytes itself */
const inParts = (value: unknown): number | undefined =>
  (bytesIn(value as Holder) as { parts?: number } | undefined)?.parts

/** hands `take` the parts of `key` in order, a task each, while it answers true */
function eachPart(
  store: IDBObjectStore,
  key: string,
  take: (part: Uint8Array, at: number, end: number) => boolean,
  at = 0,
): void {
  const request = side(store).get([0, store.name, key, at])
  request.onsuccess = () => {
    const part = request.result as Uint8Array
    const end = at + part.length
    if (take(part, at, end)) eachPart(store, key, take, end)
  }
}

/** hands `done` the stored value of `key`, its parts put together */
function whole(store: IDBObjectStore, key: string, done: (value: unknown) => void): void {
  find(store, key, (value) => {
    const length = inParts(value)
    if (length === undefined) return done(value)
    const bytes = new Uint8Array(length)
    eachPart(store, key, (part, at, end) => {
      bytes.set(part, at)
      if (end < length) return true
      done((value as { bare?: true }).bare ? bytes : withBytes(value as Holder, bytes))
      return false
    })
  })
}

/** remove the stored file of `key` if it equals `other`; parts are compared a task each */
function removeEqual(store: IDBObjectStore, key: string, other: OfficeFile): void {
  find(store, key, (value) => {
    const file = value as OfficeFile | undefined
    const { bytes } = other
    const length = inParts(file)
    if (length === undefined) {
      if (equalFileContent(file, other)) remove(store, key)
    } else if (length === bytes.length && equalFileContent({ ...file!, bytes }, other))
      eachPart(store, key, (part, at, end) => {
        const same = sameBytes(part, bytes.subarray(at, end))
        if (same && end === length) remove(store, key)
        return same && end < length
      })
  })
}

const removeParts = (store: IDBObjectStore, key: string) => {
  if (store.name !== 'handles') side(store).delete(partsOf(store, key))
  if (store.name === 'autosaves') side(store).delete([key])
}
const remove = (store: IDBObjectStore, key: string) => {
  store.delete(key)
  removeParts(store, key)
}

/** Every write resolves after transaction completion, never just after a request succeeds. */
export class IndexedDbStorage implements PlatformStorage {
  private database: Promise<IDBDatabase> | undefined
  private readonly name: string
  private readonly factory: () => IDBFactory | undefined
  constructor(
    name = 'gladoffice-browser-v1',
    factory: () => IDBFactory | undefined = () => globalThis.indexedDB,
  ) {
    this.name = name
    this.factory = factory
  }

  private open(): Promise<IDBDatabase> {
    if (this.database) return this.database
    const factory = this.factory()
    if (!factory)
      return Promise.reject(
        new PlatformError(
          'This browser cannot open local storage. Documents cannot be recovered after closing the tab.',
          'storage-unavailable',
          'Open local storage',
        ),
      )
    this.database = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest
      try {
        request = factory.open(this.name, 1)
      } catch (error) {
        reject(platformError(error, 'Open local storage'))
        return
      }
      let settled = false
      request.onupgradeneeded = () => {
        const db = request.result
        for (const store of ['files', 'handles', 'autosaves', 'settings']) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store)
        }
      }
      request.onerror = () => {
        settled = true
        reject(platformError(request.error, 'Open local storage'))
      }
      request.onblocked = () => {
        settled = true
        reject(
          new PlatformError(
            'Another GladOffice tab is blocking a storage update. Close that tab and retry.',
            'storage-blocked',
            'Open local storage',
          ),
        )
      }
      request.onsuccess = () => {
        const db = request.result
        if (settled) {
          db.close()
          return
        }
        db.onversionchange = () => {
          db.close()
          this.database = undefined
        }
        db.onclose = () => {
          this.database = undefined
        }
        resolve(db)
      }
    }).catch((error: unknown) => {
      this.database = undefined
      throw error
    })
    return this.database
  }

  async get<T>(store: StoreName, key: string): Promise<T | undefined> {
    const db = await this.open()
    return this.read<T | undefined>(db, store, (from, done) => whole(from, key, done))
  }

  async all<T>(store: StoreName, prefix?: string): Promise<T[]> {
    const db = await this.open()
    return this.read<T[]>(db, store, (from, done) => {
      // records and handles hold no bytes: in one read, four times as fast as a read each
      if (prefix !== undefined || store === 'handles') {
        const range = prefix === undefined ? names() : IDBKeyRange.bound(prefix, `${prefix}\uffff`)
        const values = from.getAll(range)
        values.onsuccess = () => done(values.result)
        return
      }
      const all: unknown[] = []
      done(all)
      ids(from, (keys) =>
        keys.forEach((key, index) => whole(from, key, (value) => (all[index] = value))),
      )
    })
  }

  async keys(store: StoreName): Promise<string[]> {
    return this.read<string[]>(await this.open(), store, ids)
  }

  /** what `query` has handed to its `done` when the transaction ends */
  private read<T>(
    db: IDBDatabase,
    store: StoreName,
    query: (store: IDBObjectStore, done: (value: unknown) => void) => void,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      let tx: IDBTransaction
      try {
        tx = db.transaction(scope([store]), 'readonly')
      } catch (error) {
        reject(platformError(error, 'Read local storage'))
        return
      }
      let value: T
      try {
        query(tx.objectStore(store), (result) => (value = result as T))
      } catch (error) {
        tx.abort()
        reject(platformError(error, 'Read local storage'))
        return
      }
      tx.oncomplete = () => resolve(value)
      tx.onabort = () =>
        reject(platformError(tx.error ?? new Error('Transaction aborted'), 'Read local storage'))
      tx.onerror = () => {
        /* The abort event carries the final transaction error. */
      }
    })
  }

  async write(mutations: StorageMutation[]): Promise<void> {
    if (!mutations.length) return
    const stores = mutations.map((entry) => entry.store)
    const whole = mutations.every(asksOnce)
    return this.transact(stores, (tx) => {
      apply(tx, mutations)
      // a page that goes before it hears of its requests loses a write that was not committed
      if (whole) tx.commit?.()
    })
  }

  async update<T>(
    read: { store: StoreName; key: string },
    keysOf: StoreName[],
    plan: (value: T | undefined, ...keys: string[][]) => StorageMutation[],
  ): Promise<void> {
    return this.transact([read.store, ...keysOf], (tx, fail) => {
      const from = tx.objectStore(read.store)
      const keys: string[][] = []
      keysOf.forEach((store, index) => ids(tx.objectStore(store), (found) => (keys[index] = found)))
      // requests in one transaction succeed in order: all keys are in by the value's
      whole(from, read.key, (value) => {
        try {
          apply(tx, plan(value as T | undefined, ...keys))
        } catch (error) {
          fail(error)
        }
      })
    })
  }

  async sweep(): Promise<void> {
    return this.transact(['files', 'autosaves'], (tx) => {
      const parts = tx.objectStore('settings').getAllKeys(IDBKeyRange.bound([0], [1]))
      parts.onsuccess = () => {
        for (const [, name, key, at] of parts.result as [number, StoreName, string, number][]) {
          if (at) continue
          const store = tx.objectStore(name)
          // without a value, or with a whole one, which is newer
          find(store, key, (value) => inParts(value) ?? removeParts(store, key))
        }
      }
    })
  }

  /** one read-write transaction over `stores`; `run` (or its `fail`) aborts it on an error */
  private async transact(
    stores: StoreName[],
    run: (tx: IDBTransaction, fail: (error: unknown) => void) => void,
  ): Promise<void> {
    const db = await this.open()
    return new Promise((resolve, reject) => {
      let tx: IDBTransaction
      try {
        tx = db.transaction(scope(stores), 'readwrite')
      } catch (error) {
        reject(platformError(error, 'Write local storage'))
        return
      }
      let failed = false
      const fail = (error: unknown) => {
        failed = true
        try {
          tx.abort()
        } catch {
          /* already finished */
        }
        reject(platformError(error, 'Write local storage'))
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => {
        if (!failed)
          reject(platformError(tx.error ?? new Error('Transaction aborted'), 'Write local storage'))
      }
      tx.onerror = () => {
        /* Do not preventDefault: failing requests must abort the entire write. */
      }
      try {
        run(tx, fail)
      } catch (error) {
        fail(error)
      }
    })
  }

  async close(): Promise<void> {
    const database = this.database
    this.database = undefined
    if (database) (await database).close()
  }
}

/** whether all its requests are made at once: none waits for the answer of another */
function asksOnce({ value, delete: gone, ifFileEquals }: StorageMutation): boolean {
  if (gone) return !ifFileEquals
  const bytes = bytesIn(value as Holder)
  return !(bytes instanceof Uint8Array) || bytes.length <= PART
}

/** queue `mutations` in `tx`; a store outside its scope throws, which aborts it */
function apply(tx: IDBTransaction, mutations: StorageMutation[]): void {
  for (const entry of mutations) {
    const store = tx.objectStore(entry.store)
    if (entry.delete && entry.ifFileEquals) removeEqual(store, entry.key, entry.ifFileEquals)
    else if (entry.delete) remove(store, entry.key)
    else put(store, entry.value, entry.key)
  }
}
