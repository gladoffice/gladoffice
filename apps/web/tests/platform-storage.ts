// SPDX-License-Identifier: Apache-2.0
// The shell tests' storage in memory
import type { OfficeFile, PlatformStorage, StorageMutation, StoreName } from '@gladoffice/platform'
import { equalFileContent } from '@gladoffice/platform/storage'

export class MemoryStorage implements PlatformStorage {
  stores = new Map<StoreName, Map<string, unknown>>()
  store(name: StoreName) {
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
  async update<T>(
    read: { store: StoreName; key: string },
    keysOf: StoreName[],
    plan: (value: T | undefined, ...keys: string[][]) => StorageMutation[],
  ) {
    const value = await this.get<T>(read.store, read.key)
    await this.write(plan(value, ...(await Promise.all(keysOf.map((store) => this.keys(store))))))
  }
  async write(mutations: StorageMutation[]) {
    for (const mutation of mutations) {
      const store = this.store(mutation.store)
      if (!mutation.delete) store.set(mutation.key, mutation.value)
      else if (
        !mutation.ifFileEquals ||
        equalFileContent(store.get(mutation.key) as OfficeFile | undefined, mutation.ifFileEquals)
      )
        store.delete(mutation.key)
    }
  }
}
