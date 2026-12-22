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
    return this.read<T | undefined>(db, store, (objectStore) => objectStore.get(key))
  }

  async all<T>(store: StoreName, prefix?: string): Promise<T[]> {
    const db = await this.open()
    return this.read<T[]>(db, store, (objectStore) =>
      objectStore.getAll(
        prefix === undefined ? null : IDBKeyRange.bound(prefix, `${prefix}\uffff`),
      ),
    )
  }

  async keys(store: StoreName): Promise<string[]> {
    const db = await this.open()
    return this.read<string[]>(db, store, (objectStore) => objectStore.getAllKeys())
  }

  private read<T>(
    db: IDBDatabase,
    store: StoreName,
    query: (store: IDBObjectStore) => IDBRequest,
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
      let request: IDBRequest
      try {
        request = query(tx.objectStore(store))
      } catch (error) {
        tx.abort()
        reject(platformError(error, 'Read local storage'))
        return
      }
      request.onsuccess = () => {
        value = request.result as T
      }
      tx.oncomplete = () => resolve(value)
      tx.onabort = () =>
        reject(
          platformError(
            tx.error ?? request.error ?? new Error('Transaction aborted'),
            'Read local storage',
          ),
        )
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
      const value = tx.objectStore(read.store).get(read.key)
      const keys = keysOf.map((store) => tx.objectStore(store).getAllKeys())
      // requests in one transaction succeed in order: all results are in by the last one's
      keys.at(-1)!.onsuccess = () => {
        try {
          const found = keys.map(({ result }) => result.map(String))
          apply(tx, plan(value.result as T | undefined, ...found))
        } catch (error) {
          fail(error)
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
      request.onsuccess = () => {
        if (equalFileContent(request.result as OfficeFile | undefined, entry.ifFileEquals!))
          store.delete(entry.key)
      }
    } else if (entry.delete) store.delete(entry.key)
    else store.put(entry.value, entry.key)
  }
}
