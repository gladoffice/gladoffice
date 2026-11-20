// SPDX-License-Identifier: Apache-2.0
/**
 * The heavy files the service worker keeps once used, the converter's, the OCR
 * language data, Remove Background's model, the onnxruntime-web runtime and speech's model,
 * voices and data (docs/spec/architecture.md, Heavy files on use; docs/spec/shell.md,
 * Offline files): how much they hold, and removing them. The page reads the same caches
 * as its worker. Removing them costs a download on the next use, nothing else.
 * The Install dialog's Storage (docs/spec/shell.md, Install › Storage) clears every
 * offline download, or all of the origin's data.
 */
const OFFLINE_FILE_CACHES = [
  'gladoffice-convert',
  'gladoffice-ocr',
  'gladoffice-cutout',
  'gladoffice-ort',
  'gladoffice-tts',
]
/** every cache of ours but the shell's, without which the app would not open offline */
const isOfflineDownload = (name: string) =>
  name.startsWith('gladoffice-') && !name.startsWith('gladoffice-shell-')

/** Bytes the caches hold (what the stored responses carry); 0 where caches are unavailable. */
export function offlineFilesSize(store: CacheStorage | undefined = globalThis.caches) {
  return cachedBytes(store, (name) => OFFLINE_FILE_CACHES.includes(name))
}

/** Bytes every offline download holds: the editors' files, heavy files, templates, fonts. */
export function offlineDownloadsSize(store: CacheStorage | undefined = globalThis.caches) {
  return cachedBytes(store, isOfflineDownload)
}

async function cachedBytes(store: CacheStorage | undefined, include: (name: string) => boolean) {
  if (!store) return 0
  let total = 0
  try {
    for (const name of await store.keys()) {
      if (!include(name)) continue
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

/** Deletes the caches; the next conversion, recognition, cut-out or speech downloads its files again. */
export async function removeOfflineFiles(store: CacheStorage | undefined = globalThis.caches) {
  if (!store) return
  await Promise.all(OFFLINE_FILE_CACHES.map((name) => store.delete(name)))
}

/** Deletes every offline download (never IndexedDB or storage); returns the bytes freed. */
export async function clearOfflineDownloads(
  store: CacheStorage | undefined = globalThis.caches,
): Promise<number> {
  if (!store) return 0
  const freed = await offlineDownloadsSize(store)
  const names = await store.keys().catch(() => [])
  await Promise.all(names.filter(isOfflineDownload).map((name) => store.delete(name)))
  return freed
}

interface OriginData {
  caches?: CacheStorage
  indexedDB?: IDBFactory
  localStorage?: Storage
  sessionStorage?: Storage
  serviceWorker?: ServiceWorkerContainer
}

/** the browser's own, each read where it may throw (blocked storage) */
function originData(): OriginData {
  const read = <T>(get: () => T): T | undefined => {
    try {
      return get()
    } catch {
      return undefined
    }
  }
  return {
    caches: read(() => globalThis.caches),
    indexedDB: read(() => globalThis.indexedDB),
    localStorage: read(() => globalThis.localStorage),
    sessionStorage: read(() => globalThis.sessionStorage),
    serviceWorker: read(() => globalThis.navigator?.serviceWorker),
  }
}

/**
 * Deletes all of the origin's data: the service worker, every cache, every IndexedDB
 * database (recent files, recovery copies, settings, keys) and both storages. The caller
 * reloads afterwards.
 */
export async function clearAllData(data: OriginData = originData()): Promise<void> {
  const quietly = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch {
      // what cannot be reached holds nothing to clear
    }
  }
  await quietly(async () => {
    const registrations = (await data.serviceWorker?.getRegistrations()) ?? []
    await Promise.all(registrations.map((registration) => registration.unregister()))
  })
  await quietly(async () => {
    const store = data.caches
    if (store) await Promise.all((await store.keys()).map((name) => store.delete(name)))
  })
  await quietly(async () => {
    const factory = data.indexedDB
    if (!factory) return
    const names = factory.databases
      ? (await factory.databases()).flatMap((database) => (database.name ? [database.name] : []))
      : ['gladoffice-browser-v1']
    // an open connection closes on versionchange, so a delete waits for it, then succeeds
    await Promise.all(
      names.map(
        (name) =>
          new Promise<void>((resolve) => {
            const request = factory.deleteDatabase(name)
            request.onsuccess = () => resolve()
            request.onerror = () => resolve()
          }),
      ),
    )
  })
  await quietly(async () => data.localStorage?.clear())
  await quietly(async () => data.sessionStorage?.clear())
}
