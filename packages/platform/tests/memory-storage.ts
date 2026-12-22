// SPDX-License-Identifier: Apache-2.0
// The platform's storage in memory, for the platform tests.
import { equalFileContent } from '../src/storage'
import type { OfficeFile, PlatformStorage, StorageMutation, StoreName } from '../src/types'

export class MemoryStorage implements PlatformStorage {
  stores = new Map<StoreName, Map<string, unknown>>()
  fail?: unknown
  private store(name: StoreName) {
    if (!this.stores.has(name)) this.stores.set(name, new Map())
    return this.stores.get(name)!
  }
  async get<T>(store: StoreName, key: string) {
    return this.store(store).get(key) as T | undefined
  }
  async all<T>(store: StoreName, prefix = '') {
    return [...this.store(store)].flatMap(([key, value]) =>
      key.startsWith(prefix) ? [value as T] : [],
    )
  }
  async keys(store: StoreName) {
    return [...this.store(store).keys()]
  }
  async write(mutations: StorageMutation[]) {
    if (this.fail) throw this.fail
    for (const mutation of mutations) {
      const store = this.store(mutation.store)
      if (mutation.delete) {
        if (
          !mutation.ifFileEquals ||
          equalFileContent(store.get(mutation.key) as OfficeFile | undefined, mutation.ifFileEquals)
        )
          store.delete(mutation.key)
      } else store.set(mutation.key, mutation.value)
    }
  }
  async update<T>(
    read: { store: StoreName; key: string },
    keysOf: StoreName[],
    plan: (value: T | undefined, ...keys: string[][]) => StorageMutation[],
  ) {
    const value = await this.get<T>(read.store, read.key)
    const keys = await Promise.all(keysOf.map((store) => this.keys(store)))
    await this.write(plan(value, ...keys))
  }
}

/** Every value as IndexedDB hands it back: a structured clone, which throws on functions. */
export class CloningStorage extends MemoryStorage {
  override async get<T>(store: StoreName, key: string) {
    return structuredClone(await super.get<T>(store, key))
  }
  override async all<T>(store: StoreName, prefix = '') {
    return structuredClone(await super.all<T>(store, prefix))
  }
  override async write(mutations: StorageMutation[]) {
    await super.write(structuredClone(mutations))
  }
}
