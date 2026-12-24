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
/** where `key`'s parts are; an array sorts after every string, so `names` leaves them out */
const partsOf = (key: string) => IDBKeyRange.bound([key], [key, []])
const names = () => IDBKeyRange.upperBound([], true)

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
  store.delete(partsOf(key))
  const bytes = bytesIn(value as Holder)
  if (!(bytes instanceof Uint8Array) || bytes.length <= PART) {
    store.put(value, key)
    return
  }
  const { length } = bytes
  store.put(withBytes(value as Holder, { parts: length }), key)
  const next = (at: number) => {
    if (at >= length) return
    // the caller gave its buffer away meanwhile: nothing is stored
    if (bytes.length !== length) return store.transaction.abort()
    // a copy of the part alone: a clone of a view takes the whole buffer with it
    store.put(bytes.slice(at, at + PART), [key, at]).onsuccess = () => next(at + PART)
  }
  next(0)
}

/** how many bytes `value` has in parts; undefined when it holds its bytes itself */
const inParts = (value: unknown): number | undefined =>
  (bytesIn(value as Holder) as { parts?: number } | undefined)?.parts

/** hands `take` each part of `key`, a task each, until it answers false; `done` follows the last */
function eachPart(
  store: IDBObjectStore,
  key: string,
  length: number,
  take: (part: Uint8Array, at: number) => boolean | void,
  done: () => void,
): void {
  const next = (at: number) => {
    if (at >= length) return done()
    const request = store.get([key, at])
    request.onsuccess = () => {
      const part = request.result as Uint8Array
      if (take(part, at) !== false) next(at + part.length)
    }
  }
  next(0)
}

/** hands `done` the stored `value` of `key` with its parts put together */
function whole(
  store: IDBObjectStore,
  key: string,
  value: unknown,
  done: (value: unknown) => void,
): void {
  const length = inParts(value)
  if (length === undefined) return done(value)
  const bytes = new Uint8Array(length)
  eachPart(
    store,
    key,
    length,
    (part, at) => bytes.set(part, at),
    () => done((value as { bare?: true }).bare ? bytes : withBytes(value as Holder, bytes)),
  )
}

/** remove the stored `file` of `key` if it equals `other`; parts are compared a task each */
function removeEqual(
  store: IDBObjectStore,
  key: string,
  file: OfficeFile | undefined,
  other: OfficeFile,
): void {
  const { bytes } = other
  const length = inParts(file)
  if (length === undefined) {
    if (equalFileContent(file, other)) remove(store, key)
  } else if (length === bytes.length && equalFileContent({ ...file!, bytes }, other))
    eachPart(
      store,
      key,
      length,
      (part, at) => sameBytes(part, bytes.subarray(at, at + part.length)),
      () => remove(store, key),
    )
}

const remove = (store: IDBObjectStore, key: string) => {
  store.delete(partsOf(key))
  store.delete(key)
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
    return this.read<T | undefined>(db, store, (objectStore, done) => {
      const request = objectStore.get(key)
      request.onsuccess = () => whole(objectStore, key, request.result, done)
    })
  }

  async all<T>(store: StoreName, prefix?: string): Promise<T[]> {
    const db = await this.open()
    const range = prefix === undefined ? names() : IDBKeyRange.bound(prefix, `${prefix}\uffff`)
    return this.read<T[]>(db, store, (objectStore, done) => {
      const values = objectStore.getAll(range)
      const keys = objectStore.getAllKeys(range)
      keys.onsuccess = () => {
        const all = values.result
        all.forEach((value, index) =>
          whole(objectStore, String(keys.result[index]), value, (file) => (all[index] = file)),
        )
        done(all)
      }
    })
  }

  async keys(store: StoreName): Promise<string[]> {
    const db = await this.open()
    return this.read<string[]>(db, store, (objectStore, done) => {
      const request = objectStore.getAllKeys(names())
      request.onsuccess = () => done(request.result)
    })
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
        tx = db.transaction(store, 'readonly')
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
    return this.transact([...new Set(mutations.map((entry) => entry.store))], (tx) =>
      apply(tx, mutations),
    )
  }

  async update<T>(
    read: { store: StoreName; key: string },
    keysOf: StoreName[],
    plan: (value: T | undefined, ...keys: string[][]) => StorageMutation[],
  ): Promise<void> {
    return this.transact([...new Set([read.store, ...keysOf])], (tx, fail) => {
      const from = tx.objectStore(read.store)
      const stored = from.get(read.key)
      const keys = keysOf.map((store) => tx.objectStore(store).getAllKeys(names()))
      // requests in one transaction succeed in order: all results are in by the last one's
      keys.at(-1)!.onsuccess = () =>
        whole(from, read.key, stored.result, (value) => {
          try {
            const found = keys.map(({ result }) => result.map(String))
            apply(tx, plan(value as T | undefined, ...found))
          } catch (error) {
            fail(error)
          }
        })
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
        tx = db.transaction(stores, 'readwrite')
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

/** queue `mutations` in `tx`; a store outside its scope throws, which aborts it */
function apply(tx: IDBTransaction, mutations: StorageMutation[]): void {
  for (const entry of mutations) {
    const store = tx.objectStore(entry.store)
    if (entry.delete && entry.ifFileEquals) {
      const request = store.get(entry.key)
      request.onsuccess = () => removeEqual(store, entry.key, request.result, entry.ifFileEquals!)
    } else if (entry.delete) remove(store, entry.key)
    else put(store, entry.value, entry.key)
  }
}
