// SPDX-License-Identifier: Apache-2.0
/**
 * The Install dialog's Storage (docs/spec/shell.md, Install › Storage): what the offline
 * caches hold, by part, and clearing every offline download or all of the origin's data.
 * The page reads the same caches as its worker.
 */
/** every cache of ours but the shell's, without which the app would not open offline */
const isOfflineDownload = (name: string) =>
  name.startsWith('gladoffice-') && !name.startsWith('gladoffice-shell-')

/** The Storage breakdown's parts, each a test on a cache's name. */
const GROUPS = {
  /** the shell's and the editors' files of a release */
  app: (name: string) => /^gladoffice-(?:shell|assets)-/.test(name),
  /** templates (with their pictures) and fonts, kept across releases */
  content: (name: string) => name === 'gladoffice-templates' || name === 'gladoffice-fonts',
  /**
   * the converter, OCR, Remove Background (with the AI fill model), the shared onnxruntime-web
   * runtime, speech's model, voices and data, and the models downloaded on their own (Smart
   * Denoise, Colorize, speech to text), stored on first use
   */
  tools: (name: string) =>
    [
      'gladoffice-convert',
      'gladoffice-ocr',
      'gladoffice-cutout',
      'gladoffice-ort',
      'gladoffice-tts',
      'gladoffice-models',
    ].includes(name),
}
type StorageGroup = keyof typeof GROUPS

/** Bytes every offline download holds: the editors' files, heavy files, templates, fonts. */
export async function offlineDownloadsSize(store: CacheStorage | undefined = globalThis.caches) {
  return (await cachedBytes(store, isOfflineDownload)) ?? 0
}

/**
 * Bytes each part of the breakdown holds, or undefined where the Cache API is not there
 * (or cannot be read).
 */
export async function offlineDownloadGroups(
  store: CacheStorage | undefined = globalThis.caches,
): Promise<Record<StorageGroup, number> | undefined> {
  const sizes = { app: 0, content: 0, tools: 0 }
  for (const group of Object.keys(GROUPS) as StorageGroup[]) {
    const bytes = await cachedBytes(store, GROUPS[group])
    if (bytes === undefined) return undefined
    sizes[group] = bytes
  }
  return sizes
}

/** what the stored responses carry; undefined where caches are unavailable */
async function cachedBytes(store: CacheStorage | undefined, include: (name: string) => boolean) {
  if (!store) return undefined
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
    // storage that cannot be read holds nothing we can measure
    return undefined
  }
  return total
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
 * reloads afterwards. A database that cannot be listed or deleted may still hold documents and
 * keys: that is thrown once the rest is cleared, so the dialog says so instead of reloading.
 */
export async function clearAllData(data: OriginData = originData()): Promise<void> {
  const quietly = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch {
      // what cannot be reached holds nothing to clear
    }
  }
  let failed: unknown
  await quietly(async () => {
    const registrations = (await data.serviceWorker?.getRegistrations()) ?? []
    await Promise.all(registrations.map((registration) => registration.unregister()))
  })
  await quietly(async () => {
    const store = data.caches
    if (store) await Promise.all((await store.keys()).map((name) => store.delete(name)))
  })
  const factory = data.indexedDB
  if (factory) {
    let names = ['gladoffice-browser-v1', 'gladoffice-versions-v1', 'gladoffice-content-v1']
    if (factory.databases)
      try {
        const listed = await factory.databases()
        names = listed.flatMap((database) => (database.name ? [database.name] : []))
      } catch (error) {
        // the shell's own are still deleted
        failed = error
      }
    // an open connection closes on versionchange, so a delete waits for it, then succeeds
    const results = await Promise.allSettled(
      names.map(
        (name) =>
          new Promise<void>((resolve, reject) => {
            const request = factory.deleteDatabase(name)
            request.onsuccess = () => resolve()
            request.onerror = () =>
              reject(new Error(`${name}: ${request.error?.message ?? 'not deleted'}`))
          }),
      ),
    )
    failed ??= results.find((result) => result.status === 'rejected')?.reason
  }
  await quietly(async () => data.localStorage?.clear())
  await quietly(async () => data.sessionStorage?.clear())
  if (failed) throw failed
}
