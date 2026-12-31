// SPDX-License-Identifier: Apache-2.0
// The desktop app gives the same file API real paths: its pickers return handles that read
// and write through native commands, so the shared File System Access code path saves in
// place. The desktop app is Electron (its preload's `gladofficeDesktop`); no package of it
// is imported, and a browser never loads this.
// The mobile app (docs/spec/mobile.md) is a Tauri app with the same page, reached through
// Tauri's IPC: it keeps the keychain and fetch and opens files as a browser does; on Android
// it saves through the system's document picker, with handles that write through native
// commands.
import { mimeTypeForName } from './browser'
import { appIpc } from './desktop-window'
import { PlatformError, UnsupportedCapabilityError } from './errors'

/** How the native file commands start a refusal (apps/desktop/native/core/src/atomic_save.rs,
 * `PERMISSIONS_NOT_KEPT`, `FILE_IN_USE`, `PERMISSION_DENIED`, `DISK_FULL`; grants.rs, `FOLDER_MISSING`), by
 * the platform error code it is shown as. */
const REFUSALS = [
  ['permissions-not-kept:', 'permissions-not-kept'],
  ['file-in-use:', 'file-in-use'],
  ['permission-denied:', 'permission-denied'],
  ['folder-missing:', 'folder-missing'],
  ['disk-full:', 'disk-full'],
] as const
import { IndexedDbStorage } from './storage'
import type {
  BrowserFileHandle,
  BrowserPickers,
  GitFolderHost,
  PickerType,
  PlatformKeychain,
  PlatformStorage,
  StorageMutation,
  StoreName,
  StoredHandle,
} from './types'
import type { PlatformOptions } from './platform'
import { isDirectoryHandle, type DirectoryHandleLike } from './directory-handle'

interface TauriInternals {
  invoke<T>(
    command: string,
    args?: unknown,
    options?: { headers?: Record<string, string> },
  ): Promise<T>
}

/** The Electron preload's object (apps/desktop/electron/preload.ts). */
export interface ElectronDesktop {
  invoke(command: string, args?: unknown, body?: Uint8Array): Promise<unknown>
  on(event: string, listener: (payload: unknown) => void): () => void
  /** posts `{ gladofficeComputePort: request }` with a port to the window holding the app */
  computePort(request: string): Promise<void>
  /** a dropped File's path, granted by the main process first; '' for a File the page built */
  pathOf(file: File): string
}

export const electron = () => appIpc()?.window.gladofficeDesktop as ElectronDesktop | undefined
/** the mobile app's IPC */
const tauri = () => appIpc()?.window.__TAURI_INTERNALS__ as TauriInternals | undefined

/** The desktop app's main frame (the shell). */
export const isDesktopApp = (): boolean => appIpc()?.own === true

/** A same-origin frame inside the desktop app (an editor): no files, but keychain and fetch. */
export const isDesktopFrame = (): boolean => appIpc()?.own === false

/** The mobile app's system, in its main frame or an editor frame; undefined elsewhere. */
export function tauriMobileSystem(): 'android' | 'ios' | undefined {
  const system = appIpc()?.window.__GLADOFFICE_MOBILE__
  return system === 'android' || system === 'ios' ? system : undefined
}

/** The mobile app, in its main frame or an editor frame. */
export function isTauriMobile(): boolean {
  return tauriMobileSystem() !== undefined
}

/**
 * An app command (docs/spec/desktop-electron.md, IPC calls). `body` goes as raw bytes, never
 * JSON: Electron passes it beside the arguments, the mobile app's Tauri as the request body
 * with each argument in a header. Both reject with the app's own text ('cancelled',
 * 'not-found').
 */
export function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
  body?: Uint8Array,
): Promise<T> {
  const app = electron()
  if (app) return app.invoke(command, args, body) as Promise<T>
  if (body === undefined) return tauri()!.invoke<T>(command, args)
  const headers =
    args &&
    Object.fromEntries(
      Object.entries(args).map(([name, value]) => [
        name,
        encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value)),
      ]),
    )
  return tauri()!.invoke<T>(command, body, headers && { headers })
}

/** `invoke` for a file command, whose refusal has its own code. */
const fileCommand: typeof invoke = <T>(
  command: string,
  args?: Record<string, unknown>,
  body?: Uint8Array,
) =>
  invoke<T>(command, args, body).catch((error: unknown) => {
    const text = String(error)
    const refusal = REFUSALS.find(([start]) => text.startsWith(start))
    if (!refusal) throw error
    throw new PlatformError(text, refusal[1], 'Save file', { cause: error })
  })

/** Hears a desktop app event: the listener gets its payload. The mobile app sends none. */
async function listen(event: string, listener: (payload: unknown) => void): Promise<void> {
  const app = electron()
  if (!app) throw new UnsupportedCapabilityError('App events')
  app.on(event, listener)
}

/** The window commands the shell's own window buttons use (docs/spec/desktop.md, Window frame). */
export type WindowCommand = 'minimize' | 'toggle_maximize' | 'close' | 'is_maximized'

/** Runs a window command on the desktop app's own window. */
export function windowCommand<T = void>(command: WindowCommand): Promise<T> {
  return invoke<T>(`window_${command}`, {})
}

/** Hears each maximise and restore of the desktop app's window; answers how to stop. */
export function onWindowMaximized(listener: (maximized: boolean) => void): () => void {
  return (
    electron()?.on('window-maximized', (maximized) => listener(maximized === true)) ?? (() => {})
  )
}

/** How long the window's close waits for the page at most (the app's own fallback is longer). */
const CLOSE_WAIT_MS = 10_000

/**
 * Hold the window's close, however it is asked for (the Close button, Alt+F4, the macOS
 * window button, quitting), while `ask` asks about unsaved changes (false keeps the window),
 * then until `prepare` settles or 10 s have passed, then close it (desktop-electron.md,
 * Unsaved changes on close; git-folder.md, Saving: a version a save is still making).
 */
export async function onWindowCloseRequested(
  prepare: () => Promise<unknown>,
  ask: () => Promise<boolean> = async () => true,
): Promise<void> {
  let asking = false
  // listening first: a close held once the guard is armed is always heard
  await listen('close-requested', () => {
    // the page is alive: the app's fallback stops, and a later close is sent again
    void invoke('close_guard_answered').catch(() => undefined)
    if (asking) return
    asking = true
    void ask()
      // a question that cannot load would keep the window for good: it closes, and the
      // recovery copies, which only an answered Discard removes, bring the changes back
      .catch((error: unknown) => {
        console.error('GladOffice could not ask about unsaved changes', error)
        return true
      })
      // a close asked for while the window waits to close starts no second question, whose
      // Cancel could not stop this close
      .then((close) => {
        if (!close) return void (asking = false)
        const limit = new Promise((resolve) => setTimeout(resolve, CLOSE_WAIT_MS))
        return Promise.race([prepare().catch(() => undefined), limit])
          .then(() => invoke('close_window_now'))
          .catch(() => void (asking = false))
      })
  })
  await invoke('close_guard_arm')
}

/** The desktop app's Updates and storage commands (docs/spec/desktop.md, Updates and storage). */
export type AppCommand =
  | 'updates_get'
  | 'updates_set_mode'
  | 'updates_skip'
  | 'updates_check'
  | 'updates_install'
  | 'updates_open_download'
  | 'app_storage'
  | 'clear_web_cache'
  | 'clear_app_data'
  // the operating system's regional format (shell.md, Settings › Region)
  | 'system_region'
  // offline mode (desktop.md, Offline mode)
  | 'offline_status'
  | 'offline_download'
  | 'offline_pause'
  | 'offline_remove'
  | 'offline_set_no_network'
  // the quick bar (desktop.md, Quick bar and file manager menus)
  | 'quickbar_settings'
  | 'quickbar_set_shortcut'
  | 'quickbar_recent'

export function appCommand<T = void>(
  command: AppCommand,
  args: Record<string, unknown> = {},
): Promise<T> {
  return invoke<T>(command, args)
}

/** What the app's own update checks and downloads find, as they find it. */
export function onUpdateStatus(listener: (status: unknown) => void): Promise<void> {
  return listen('update-status', listener)
}

/** Offline mode's downloads and switch, as they change. */
export function onOfflineStatus(listener: (status: unknown) => void): () => void {
  const app = electron()
  if (!app) throw new UnsupportedCapabilityError('App events')
  return app.on('offline-status', listener)
}

/**
 * A recent file the quick bar asks the main window to open: its id in the files store. Only the
 * Electron app has a quick bar; elsewhere nothing is heard.
 */
export function onQuickBarOpenRecent(listener: (id: string) => void): () => void {
  const app = electron()
  if (!app) return () => {}
  return app.on('quickbar-open-recent', (id) => {
    if (typeof id === 'string') listener(id)
  })
}

interface PathHandle extends BrowserFileHandle {
  readonly path: string
}

function pathHandle(path: string): PathHandle {
  const name = path.split(/[\\/]/).pop() || path
  return {
    name,
    path,
    renamed: async (to) => pathHandle(await invoke<string>('rename_file', { path, name: to })),
    async toFolder(files) {
      const { frameFiles } = await import('./desktop-git')
      const done = await invoke<boolean>('file_to_folder', { path }, frameFiles(files))
      return done ? pathDirectoryHandle(path) : undefined
    },
    async getFile() {
      const bytes = await fileCommand<ArrayBuffer>('read_file', { path })
      return new File([bytes], name, { type: mimeTypeForName(name), lastModified: Date.now() })
    },
    // a save's check reads only the ranges it needs, never the whole file
    async ranges() {
      const size = await fileCommand<number | null>('file_size', { path })
      if (size === null) return undefined
      return {
        size,
        read: async (from: number, to: number) =>
          new Uint8Array(
            await fileCommand<ArrayBuffer>('read_file_range', {
              path,
              offset: from,
              length: Math.max(0, to - from),
            }),
          ),
      }
    },
    async isSameEntry(other) {
      return (other as Partial<PathHandle> | undefined)?.path === path
    },
    async queryPermission() {
      return 'granted'
    },
    async createWritable() {
      let pending = new Uint8Array()
      return {
        async write(bytes) {
          pending = bytes
        },
        // The native side writes a sibling file and renames it, so a failed
        // save never truncates the original; one it refuses (Windows: the file's
        // permissions cannot be kept, or another program holds it; a read-only file or folder;
        // docs/spec/desktop-atomic-save.md) has its own code.
        close: () => fileCommand<void>('write_file', { path }, pending),
      }
    },
  }
}

/** A dropped file's handle by its path, so it saves in place (desktop-electron.md, Drag and drop). */
export function droppedFileHandle(file: File): PathHandle | undefined {
  const path = electron()?.pathOf(file)
  return path ? pathHandle(path) : undefined
}

/** A package folder's handle by its path; the folder code loads only for a folder. */
async function pathDirectoryHandle(path: string): Promise<DirectoryHandleLike> {
  return (await import('./desktop-folder')).pathDirectoryHandle(path, {
    invoke: fileCommand,
    fileHandle: pathHandle,
  })
}

/**
 * A document the user picked in Android's document picker: its `content://` address and
 * the name its provider gave it. It is only written, never read back: files open through
 * the file input.
 */
interface DocumentHandle extends BrowserFileHandle {
  readonly uri: string
}

function documentHandle(uri: string, name: string, created = false): DocumentHandle {
  return {
    name,
    uri,
    writeOnly: true,
    ...(created ? { created: true as const } : {}),
    async getFile() {
      throw new UnsupportedCapabilityError('Reading a saved document')
    },
    async isSameEntry(other) {
      return (other as Partial<DocumentHandle> | undefined)?.uri === uri
    },
    async queryPermission() {
      return 'granted'
    },
    async createWritable() {
      let pending = new Uint8Array()
      return {
        async write(bytes) {
          pending = bytes
        },
        close: () => fileCommand<void>('write_document', { uri }, pending),
      }
    },
  }
}

const cancelled = () => new DOMException('The user cancelled the dialog.', 'AbortError')

function filters(types: PickerType[] | undefined) {
  return types?.map((type) => ({
    name: type.description ?? 'Documents',
    extensions: Object.values(type.accept)
      .flat()
      .map((extension) => extension.replace(/^\./, '')),
  }))
}

/** The dialogs run natively so the app records which paths the user granted. */
export const desktopPickers: BrowserPickers = {
  async showOpenFilePicker({ multiple, types }) {
    const picked = await invoke<string[]>('pick_open_files', {
      multiple: multiple ?? false,
      filters: filters(types) ?? [],
    })
    if (!picked.length) throw cancelled()
    return picked.map(pathHandle)
  },
  async showSaveFilePicker({ suggestedName, types, currentPath }) {
    const path = await invoke<string | null>('pick_save_file', {
      suggestedName: suggestedName ?? null,
      currentPath: currentPath ?? null,
      filters: filters(types) ?? [],
    })
    if (!path) throw cancelled()
    return pathHandle(path)
  },
  async showDirectoryPicker() {
    const path = await invoke<string | null>('pick_folder')
    if (!path) throw cancelled()
    return pathDirectoryHandle(path)
  },
}

/**
 * The Android app saves through the system's document picker (docs/spec/mobile.md,
 * Saving); it has no open picker, so files open through the file input.
 */
export const documentPickers: BrowserPickers = {
  async showSaveFilePicker({ suggestedName }) {
    const picked = await invoke<{ uri: string; name: string } | null>('pick_save_document', {
      name: suggestedName,
    })
    if (!picked) throw cancelled()
    // the system's picker makes a new document for every save it picks
    return documentHandle(picked.uri, picked.name, true)
  },
}

/**
 * Handles hold functions, which IndexedDB cannot store; keep only their paths, or a
 * document's address and name.
 */
export function pathHandleStorage(inner: PlatformStorage): PlatformStorage {
  const restore = async <T>(store: StoreName, value: T): Promise<T> => {
    if (store !== 'handles' || !value) return value
    const { id, path, uri, name, folder } = value as unknown as {
      id: string
      path?: string
      uri?: string
      name?: string
      folder?: true
    }
    const handle =
      uri !== undefined
        ? documentHandle(uri, name ?? '')
        : folder
          ? await pathDirectoryHandle(path!)
          : pathHandle(path!)
    return { id, handle } satisfies StoredHandle as unknown as T
  }
  return {
    async get<T>(store: StoreName, key: string) {
      const value = await inner.get<T>(store, key)
      return value === undefined ? undefined : restore(store, value)
    },
    async all<T>(store: StoreName, prefix?: string) {
      const values = await inner.all<T>(store, prefix)
      return Promise.all(values.map((value) => restore(store, value)))
    },
    keys: (store) => inner.keys(store),
    // never reads or writes a value of `handles`, the one store whose values are restored
    update: (read, keysOf, plan) => inner.update(read, keysOf, plan),
    write(mutations: StorageMutation[]) {
      return inner.write(
        mutations.map((mutation) => {
          if (mutation.store !== 'handles' || !mutation.value) return mutation
          const { id, handle } = mutation.value as StoredHandle
          if ('uri' in handle) {
            const { uri, name } = handle as DocumentHandle
            return { ...mutation, value: { id, uri, name } }
          }
          if (isDirectoryHandle(handle))
            return {
              ...mutation,
              value: { id, path: (handle as unknown as PathHandle).path, folder: true },
            }
          return { ...mutation, value: { id, path: (handle as PathHandle).path } }
        }),
      )
    },
  }
}

/** GladOffice's own entries in the system keychain (`keychain_*` commands). */
export const desktopKeychain: PlatformKeychain = {
  get: async (name) => (await invoke<string | null>('keychain_get', { name })) ?? undefined,
  set: (name, secret) => invoke<void>('keychain_set', { name, secret }),
  delete: (name) => invoke<void>('keychain_delete', { name }),
}

const aborted = () => new DOMException('The request was aborted.', 'AbortError')
const unreachable = () => new TypeError('Failed to fetch')
/** Statuses whose response has no body (the Response constructor refuses one). */
const NULL_BODY = new Set([101, 103, 204, 205, 304])

interface FetchHead {
  status: number
  statusText: string
  headers: [string, string][]
}

/** A request body the app can send: text or bytes. */
function bodyBytes(body: BodyInit | null | undefined): Uint8Array | undefined {
  if (typeof body === 'string') return new TextEncoder().encode(body)
  if (body instanceof ArrayBuffer) return new Uint8Array(body)
  if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
  return undefined
}

/**
 * `fetch` sent by the desktop app (docs/spec/desktop-network.md): `fetch_send` sends the
 * request (the body raw, the rest in a header), `fetch_read` hands the response body over
 * piece by piece, `fetch_cancel` aborts it. Only POST with a text or byte body, and GET
 * without one (Test connection's model list); the app never follows a redirect, so
 * `redirect: 'error'` fails on one like a browser does.
 */
export const desktopFetch: typeof fetch = async (input, init: RequestInit = {}) => {
  // a Request carries its own method, headers, body and signal, which only `init` gives here
  if (typeof Request !== 'undefined' && input instanceof Request)
    throw new TypeError('The desktop app sends a URL with its options, not a Request.')
  const url = String(input)
  const method = (init.method ?? 'GET').toUpperCase()
  const bytes =
    method === 'GET' && init.body == null
      ? new Uint8Array(0)
      : method === 'POST'
        ? bodyBytes(init.body)
        : undefined
  if (!bytes)
    throw new TypeError(
      'The desktop app sends only GET requests and POST requests with a text or byte body.',
    )
  const signal = init.signal ?? undefined
  if (signal?.aborted) throw aborted()
  const id = crypto.randomUUID()
  const cancel = () => void invoke<void>('fetch_cancel', { id }).catch(() => undefined)
  signal?.addEventListener('abort', cancel, { once: true })
  const finish = () => signal?.removeEventListener('abort', cancel)
  let head: FetchHead
  try {
    const request = { id, url, method, headers: [...new Headers(init.headers).entries()] }
    head = await invoke<FetchHead>('fetch_send', { request }, bytes)
  } catch (error) {
    finish()
    if (signal?.aborted) throw aborted()
    // Work fully offline refused it (docs/spec/desktop.md, Offline mode): the AI panel says so
    throw error === 'offline' ? new TypeError('offline') : unreachable()
  }
  const redirected = head.status >= 300 && head.status < 400
  if (head.status < 200 || (redirected && init.redirect === 'error')) {
    finish()
    cancel()
    throw unreachable()
  }
  const options = { status: head.status, statusText: head.statusText, headers: head.headers }
  if (NULL_BODY.has(head.status)) {
    finish()
    cancel()
    return new Response(null, options)
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const piece = new Uint8Array(await invoke<ArrayBuffer>('fetch_read', { id }))
        if (piece.byteLength) return controller.enqueue(piece)
        finish()
        controller.close()
      } catch {
        finish()
        controller.error(signal?.aborted ? aborted() : unreachable())
      }
    },
    cancel() {
      finish()
      cancel()
    },
  })
  return new Response(body, options)
}

/**
 * The desktop app's bridge endpoint as the page sees it (docs/spec/browser-bridge.md,
 * Desktop endpoint): NDJSON both ways. The app announces mail with a `bridge-mail` event
 * and the page takes it with `bridge_receive`; the first take tells the app the page
 * listens.
 */
export interface DesktopBridgeChannel {
  /** Hand the page's mail (bytes of NDJSON lines) to `receive` from now on, starting with any that waited. */
  listen(receive: (bytes: Uint8Array) => void): Promise<void>
  /** Send NDJSON lines to the clients. */
  send(lines: string): Promise<void>
}

export function desktopBridgeChannel(): DesktopBridgeChannel {
  const encoder = new TextEncoder()
  return {
    async listen(receive) {
      let taking = false
      let again = false
      // one take at a time, so mail is handed over in order
      const take = async () => {
        if (taking) return void (again = true)
        taking = true
        try {
          do {
            again = false
            const mail = new Uint8Array(await invoke<ArrayBuffer>('bridge_receive'))
            if (mail.byteLength) receive(mail)
          } while (again)
        } catch (error) {
          console.error('GladOffice could not read bridge messages', error)
        } finally {
          taking = false
        }
      }
      await listen('bridge-mail', () => void take())
      await take()
    },
    send: (lines) => invoke<void>('bridge_send', undefined, encoder.encode(lines)),
  }
}

/**
 * An editor frame inside the app: the app's fetch, nothing else. No keychain: only the
 * shell reads the remembered AI key (docs/spec/ai.md, Keys stay in the shell). Files open
 * and save as in a browser there.
 */
export function desktopFrameOptions(): PlatformOptions {
  return { fetch: desktopFetch, app: isTauriMobile() ? 'mobile' : 'desktop' }
}

/** The mobile app's shell: a frame's options and the keychain. */
const tauriMobileShellOptions = (): PlatformOptions => ({
  ...desktopFrameOptions(),
  keychain: desktopKeychain,
})

export function desktopPlatformOptions(): PlatformOptions {
  const mobile = tauriMobileSystem()
  // Android saves through its document picker; iOS has none yet and downloads.
  if (mobile === 'android')
    return {
      ...tauriMobileShellOptions(),
      pickers: () => documentPickers,
      abortIsClose: true,
      storage: pathHandleStorage(new IndexedDbStorage()),
    }
  if (mobile) return tauriMobileShellOptions()
  return {
    pickers: () => desktopPickers,
    handleOf: droppedFileHandle,
    abortIsClose: true,
    storage: pathHandleStorage(new IndexedDbStorage()),
    keychain: desktopKeychain,
    fetch: desktopFetch,
    app: 'desktop',
    gitFolder: lazyGitFolder,
  }
}

// The git-folder calls (`desktop-git.ts`) load on the first call, in a small chunk of their
// own with no imports: out of every first open, and the shared `index` chunk lists none of
// the `git-folder` chunk's dependencies (tests/desktop-git.test.ts checks every call is here).
let gitHost: Promise<GitFolderHost> | undefined
type GitCall = (...args: unknown[]) => Promise<unknown>
const lazyGitFolder = Object.fromEntries(
  'folders pickFolder enable disable folderOf changes commit log read compare setNote'
    .split(' ')
    .map((name) => [
      name,
      (...args: unknown[]) =>
        (gitHost ??= import('./desktop-git').then((m) =>
          m.desktopGitFolder(invoke, pathDirectoryHandle),
        )).then((host) => (host[name as keyof GitFolderHost] as GitCall)(...args)),
    ]),
) as unknown as GitFolderHost

/** A file or document folder the system handed over (`launch_files.rs`, `Opened`). */
interface DesktopOpened {
  path: string
  folder: boolean
}

/**
 * Files and document folders the operating system asked the desktop app to open: those
 * given at launch, then each one opened while it runs (docs/spec/desktop.md, Opening a
 * file from the system). A document folder opens as a package folder.
 */
export async function onDesktopOpen(
  listener: (handles: (PathHandle | DirectoryHandleLike)[]) => void,
): Promise<void> {
  const deliver = async (opened: DesktopOpened[]) => {
    if (!opened.length) return
    listener(
      await Promise.all(
        opened.map(({ path, folder }) => (folder ? pathDirectoryHandle(path) : pathHandle(path))),
      ),
    )
  }
  await listen('open-files', (opened) => void deliver(opened as DesktopOpened[]))
  await deliver(await invoke<DesktopOpened[]>('get_launch_files'))
}
