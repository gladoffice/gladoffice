// SPDX-License-Identifier: Apache-2.0
/**
 * The heavy files the service worker keeps once used, the converter's and the OCR
 * language data (docs/spec/architecture.md, Heavy files on use; docs/spec/shell.md,
 * Offline files): how much they hold, and removing them. The page reads the same caches
 * as its worker. Removing them costs a download on the next use, nothing else.
 */
export const OFFLINE_FILE_CACHES = ['gladoffice-convert', 'gladoffice-ocr']

/** Bytes the caches hold (what the stored responses carry); 0 where caches are unavailable. */
export async function offlineFilesSize(store: CacheStorage | undefined = globalThis.caches) {
  if (!store) return 0
  let total = 0
  try {
    const names = await store.keys()
    for (const name of OFFLINE_FILE_CACHES) {
      if (!names.includes(name)) continue
      const cache = await store.open(name)
      for (const request of await cache.keys()) {
        const response = await cache.match(request)
        const length = Number(response?.headers.get('content-length'))
        total += length > 0 ? length : ((await response?.blob())?.size ?? 0)
      }
    }
  } catch {
    // storage that cannot be read holds nothing we can free
  }
  return total
}

/** Deletes both caches; the next conversion or recognition downloads its files again. */
export async function removeOfflineFiles(store: CacheStorage | undefined = globalThis.caches) {
  if (!store) return
  await Promise.all(OFFLINE_FILE_CACHES.map((name) => store.delete(name)))
}
