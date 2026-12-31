// SPDX-License-Identifier: Apache-2.0
import type { PlatformStorage, StorageMutation, StoredHandle, StoreName } from './storage-types'

/**
 * Storage for file handles that IndexedDB cannot clone (they hold functions): `record` gives
 * what is stored of one, `revive` makes the handle of it again.
 */
export function handleRecords(
  inner: PlatformStorage,
  record: (handle: StoredHandle) => unknown,
  revive: (value: unknown) => StoredHandle | Promise<StoredHandle>,
): PlatformStorage {
  const restore = async <T>(store: StoreName, value: T): Promise<T> =>
    store === 'handles' && value ? ((await revive(value)) as T) : value
  return {
    async get<T>(store: StoreName, key: string) {
      return restore(store, await inner.get<T>(store, key))
    },
    async all<T>(store: StoreName, prefix?: string) {
      const values = await inner.all<T>(store, prefix)
      return Promise.all(values.map((value) => restore(store, value)))
    },
    keys: (store) => inner.keys(store),
    // never reads or writes a value of `handles`, the one store whose values are restored
    update: (read, keysOf, plan) => inner.update(read, keysOf, plan),
    write: (mutations: StorageMutation[]) =>
      inner.write(
        mutations.map((mutation) =>
          mutation.store === 'handles' && mutation.value
            ? { ...mutation, value: record(mutation.value as StoredHandle) }
            : mutation,
        ),
      ),
    sweep: async () => inner.sweep?.(),
  }
}
