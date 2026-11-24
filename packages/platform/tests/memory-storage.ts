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
  async all<T>(store: StoreName) {
    return [...this.store(store).values()] as T[]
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
}
