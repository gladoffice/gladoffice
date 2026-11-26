// SPDX-License-Identifier: Apache-2.0
/**
 * The phone shells' part of the platform (docs/spec/mobile.md, Mobile platform layer):
 * sharing, persistent storage and background work, with their web implementations.
 * Opening and saving stay `Platform.files`. Nothing here runs or asks anything on import.
 */
import { isPlatformCancellation } from './errors'
import type {
  ExportMethod,
  OfficeFile,
  Platform,
  PlatformStorage,
  StorageMutation,
  TransactionalStorage,
} from './types'

/** `'shared'`; `'cancelled'`; or how the fallback export went. */
export type ShareOutcome = 'shared' | 'cancelled' | ExportMethod
export interface ShareOptions {
  title?: string
  text?: string
}
export interface PlatformShare {
  /** The system share sheet, else `Platform.files.export`. Rejects only when the export fails. */
  share(file: OfficeFile, options?: ShareOptions): Promise<ShareOutcome>
}

/** `'persisted'`: it already was; `'granted'`/`'denied'`: the answer to this request. */
export type PersistOutcome = 'persisted' | 'granted' | 'denied' | 'unsupported'
export interface StorageUse {
  usage: number
  quota: number
}
export interface PlatformPersistence {
  /** Asks to keep local copies when space runs low; may show a prompt (Firefox). */
  persist(): Promise<PersistOutcome>
  /** Undefined where the browser does not tell. */
  estimate(): Promise<StorageUse | undefined>
}

export interface PlatformBackground {
  /** Runs `flush` once each time the page or app goes to the background; returns unsubscribe. */
  onHidden(flush: () => unknown): () => void
  /** Asks the shell to let `task` finish though the app goes to the background. */
  keepAlive<T>(task: () => Promise<T>): Promise<T>
}

export interface MobileServices {
  share: PlatformShare
  persistence: PlatformPersistence
  background: PlatformBackground
}

export type ShareNavigator = Partial<Pick<Navigator, 'canShare' | 'share'>>

/** Web Share level 2 when the browser shares this file, else the platform's export. */
export function webShare(
  files: Pick<Platform['files'], 'export'>,
  navigator: ShareNavigator | undefined = globalThis.navigator,
): PlatformShare {
  return {
    async share(file, options = {}) {
      if (navigator?.canShare && navigator.share) {
        const data: ShareData = {
          files: [
            new File([new Uint8Array(file.bytes)], file.name, {
              type: file.mimeType,
              lastModified: file.lastModified,
            }),
          ],
        }
        if (options.title !== undefined) data.title = options.title
        if (options.text !== undefined) data.text = options.text
        try {
          if (navigator.canShare(data)) {
            await navigator.share(data)
            return 'shared'
          }
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
          // No user activation left, a type it will not share, invalid data: export instead.
        }
      }
      try {
        return await files.export(file)
      } catch (error) {
        if (isPlatformCancellation(error)) return 'cancelled'
        throw error
      }
    },
  }
}

type PersistStorage = Partial<Pick<StorageManager, 'persisted' | 'persist'>>

export async function requestPersistentStorage(
  storage: PersistStorage | undefined = globalThis.navigator?.storage,
): Promise<PersistOutcome> {
  if (!storage?.persist || !storage.persisted) return 'unsupported'
  try {
    if (await storage.persisted()) return 'persisted'
    return (await storage.persist()) ? 'granted' : 'denied'
  } catch {
    return 'denied'
  }
}

/** the mark one ask leaves in the tab's sessionStorage, which its editor frames share */
const ASKED_KEY = 'gladoffice-persist-asked'
type SessionMarks = Pick<Storage, 'getItem' | 'setItem'>

/**
 * Ask the browser, once per tab, to keep the app's data when space runs low (docs/spec/
 * mobile.md, Keep local copies). Not while something is full screen: Firefox leaves full
 * screen for any permission request, which would end a slide show; a later call asks.
 */
export function persistentStorageRequest(
  storage: PersistStorage | undefined = globalThis.navigator?.storage,
  {
    fullScreen = () => !!globalThis.document?.fullscreenElement,
    session = (): SessionMarks | undefined => globalThis.sessionStorage,
  }: { fullScreen?: () => boolean; session?: SessionMarks | (() => SessionMarks | undefined) } = {},
) {
  let asked = false
  const marks = () => {
    try {
      return typeof session === 'function' ? session() : session
    } catch {
      return undefined
    }
  }
  return async (): Promise<void> => {
    if (asked || !storage?.persist || fullScreen()) return
    asked = true
    try {
      if (marks()?.getItem(ASKED_KEY)) return
      marks()?.setItem(ASKED_KEY, '1')
    } catch {
      /* no sessionStorage: this page asks once */
    }
    // best effort: a refusal leaves storage "best effort" as before
    await requestPersistentStorage(storage)
  }
}

const stores = (mutations: readonly StorageMutation[]) => mutations.some((m) => !m.delete)

/** `storage` that calls `ask` after each write that stored the user's data (not a deletion). */
export function keepWhenStored<S extends PlatformStorage & Partial<TransactionalStorage>>(
  storage: S,
  ask: () => Promise<void>,
): S {
  const after = (mutations: readonly StorageMutation[]) => {
    if (stores(mutations)) void ask().catch(() => {})
  }
  const write = storage.write.bind(storage)
  storage.write = async (mutations) => {
    await write(mutations)
    after(mutations)
  }
  const update = storage.update?.bind(storage)
  if (update)
    storage.update = async (read, keysOf, plan) => {
      let planned: StorageMutation[] = []
      await update(read, keysOf, (value, keys) => (planned = plan(value as never, keys)))
      after(planned)
    }
  return storage
}

export async function storageEstimate(
  storage: Partial<Pick<StorageManager, 'estimate'>> | undefined = globalThis.navigator?.storage,
): Promise<StorageUse | undefined> {
  try {
    const estimate = await storage?.estimate?.()
    if (typeof estimate?.usage !== 'number' || typeof estimate.quota !== 'number') return undefined
    return { usage: estimate.usage, quota: estimate.quota }
  } catch {
    return undefined
  }
}

export interface BackgroundEnvironment {
  window: EventTarget
  document: EventTarget & { readonly visibilityState: string }
  locks?: { request<T>(name: string, callback: () => Promise<T>): Promise<T> }
}

/** `visibilitychange` and `pagehide` for hiding; a Web Lock per task for keeping alive. */
export function webBackground(
  env: BackgroundEnvironment = {
    window: globalThis.window,
    document: globalThis.document,
    locks: globalThis.navigator?.locks,
  },
): PlatformBackground {
  return {
    onHidden(flush) {
      let hidden = false
      const run = () => {
        if (hidden) return
        hidden = true
        try {
          void Promise.resolve(flush()).catch(() => {})
        } catch {
          /* best effort: the page is going away */
        }
      }
      const onVisibility = () => {
        if (env.document.visibilityState === 'hidden') run()
        else hidden = false
      }
      const onShow = () => {
        hidden = false
      }
      env.document.addEventListener('visibilitychange', onVisibility)
      env.window.addEventListener('pagehide', run)
      env.window.addEventListener('pageshow', onShow)
      return () => {
        env.document.removeEventListener('visibilitychange', onVisibility)
        env.window.removeEventListener('pagehide', run)
        env.window.removeEventListener('pageshow', onShow)
      }
    },
    keepAlive(task) {
      // Chromium does not freeze a page that holds a lock; each task has its own name,
      // random because locks are shared by every tab and worker of the origin, so tasks
      // never wait for each other.
      const locks = env.locks
      return locks ? locks.request(`gladoffice-keep-alive-${crypto.randomUUID()}`, task) : task()
    },
  }
}

/** The web implementations; sharing falls back to `platform.files.export`. */
export function webMobileServices(platform: Pick<Platform, 'files'>): MobileServices {
  return {
    share: webShare(platform.files),
    persistence: { persist: () => requestPersistentStorage(), estimate: () => storageEstimate() },
    background: webBackground(),
  }
}
