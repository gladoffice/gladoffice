// SPDX-License-Identifier: Apache-2.0
// The desktop app (Tauri) gives the same file API real paths: its pickers
// return handles that read and write through native commands, so the shared
// File System Access code path saves in place. No Tauri package is imported;
// the webview's own IPC entry point is enough, and a browser never loads it.
// The mobile app (docs/spec/mobile.md) is the same app on a phone: it keeps the
// keychain and fetch and opens files as a browser does; on Android it saves through the
// system's document picker, with handles that write through native commands.
import { mimeTypeForName } from './browser'
import { UnsupportedCapabilityError } from './errors'
import { IndexedDbStorage } from './storage'
import type {
  BrowserFileHandle,
  BrowserPickers,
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
  transformCallback(callback: (event: unknown) => void, once?: boolean): number
  unregisterCallback?(id: number): void
}
type TauriWindow = {
  __TAURI_INTERNALS__?: TauriInternals
  /** Set by the mobile app before the page runs (apps/desktop/src-tauri/src/mobile.rs). */
  __GLADOFFICE_MOBILE__?: unknown
}
const own = () => (globalThis as TauriWindow).__TAURI_INTERNALS__
/**
 * Tauri gives its IPC entry point to the main frame only. An editor frame of the same
 * origin reaches it through the top window, as it could anyway; another origin cannot.
 */
function topWindow(): TauriWindow | undefined {
  try {
    const top = (globalThis as { top?: unknown }).top as TauriWindow | null | undefined
    return top && top !== (globalThis as unknown) && top.__TAURI_INTERNALS__ ? top : undefined
  } catch {
    return undefined // a frame of another origin
  }
}
const topInternals = () => topWindow()?.__TAURI_INTERNALS__
/** The page's Tauri internals, its own or the main window's. */
export const internals = () => own() ?? topInternals()

/** The desktop app's main frame (the shell). */
export function isTauri(): boolean {
  return own() !== undefined
}

/** A same-origin frame inside the desktop app (an editor): no files, but keychain and fetch. */
export function isTauriFrame(): boolean {
  return own() === undefined && topInternals() !== undefined
}

/** The mobile app's system, in its main frame or an editor frame; undefined elsewhere. */
export function tauriMobileSystem(): 'android' | 'ios' | undefined {
  const app = own() ? (globalThis as TauriWindow) : topWindow()
  const system = app?.__GLADOFFICE_MOBILE__
  return system === 'android' || system === 'ios' ? system : undefined
}

/** The mobile app, in its main frame or an editor frame. */
export function isTauriMobile(): boolean {
  return tauriMobileSystem() !== undefined
}

/** An app command (also for `tauri-agent-host.ts`). */
export function invoke<T>(
  command: string,
  args?: unknown,
  headers?: Record<string, string>,
): Promise<T> {
  return internals()!.invoke<T>(command, args, headers ? { headers } : undefined)
}

/** The window plugin's commands the shell's own window buttons use (docs/spec/desktop.md, Window frame). */
export type WindowCommand = 'minimize' | 'toggle_maximize' | 'close' | 'is_maximized'

/** Runs a window command on the desktop app's own window. */
export function windowCommand<T = void>(command: WindowCommand): Promise<T> {
  return invoke<T>(`plugin:window|${command}`, {})
}

/** The desktop app's Updates and storage commands (docs/spec/desktop.md, Updates and storage). */
export type AppCommand =
  | 'updates_get'
  | 'updates_set_mode'
  | 'updates_check'
  | 'updates_install'
  | 'updates_open_download'
  | 'app_storage'
  | 'clear_web_cache'
  | 'clear_app_data'

export function appCommand<T = void>(
  command: AppCommand,
  args: Record<string, unknown> = {},
): Promise<T> {
  return invoke<T>(command, args)
}

/** What the app's own update checks and downloads find, as they find it. */
export async function onUpdateStatus(listener: (status: unknown) => void): Promise<void> {
  const handler = internals()!.transformCallback((event) =>
    listener((event as { payload: unknown }).payload),
  )
  await invoke('plugin:event|listen', { event: 'update-status', target: { kind: 'Any' }, handler })
}

interface PathHandle extends BrowserFileHandle {
  readonly path: string
}

function pathHandle(path: string): PathHandle {
  const name = path.split(/[\\/]/).pop() || path
  return {
    name,
    path,
    async getFile() {
      const bytes = await invoke<ArrayBuffer>('read_file', { path })
      return new File([bytes], name, { type: mimeTypeForName(name), lastModified: Date.now() })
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
        // save never truncates the original.
        close: () => invoke<void>('write_file', pending, { path: encodeURIComponent(path) }),
      }
    },
  }
}

/** A path below a folder, with the folder's own separator. */
const joinPath = (folder: string, name: string) =>
  `${folder}${folder.includes('\\') && !folder.includes('/') ? '\\' : '/'}${name}`

interface PathDirectoryHandle extends DirectoryHandleLike {
  readonly path: string
}

/**
 * A package folder the folder dialog granted (docs/spec/gladdoc.md, Folder form), shaped
 * like a File System Access directory handle so the same package code reads and writes it;
 * the native commands stay inside the granted folder.
 */
function pathDirectoryHandle(path: string): PathDirectoryHandle {
  return {
    kind: 'directory',
    name: path.split(/[\\/]/).pop() || path,
    path,
    async *values() {
      yield* await invoke<{ name: string; kind: 'file' | 'directory' }[]>('list_dir', { path })
    },
    async getFileHandle(name) {
      return pathHandle(joinPath(path, name))
    },
    async getDirectoryHandle(name, options) {
      const inner = joinPath(path, name)
      if (options?.create) await invoke<void>('make_dir', { path: inner })
      return pathDirectoryHandle(inner)
    },
    removeEntry: (name) => invoke<void>('remove_path', { path: joinPath(path, name) }),
    async isSameEntry(other) {
      return (other as Partial<PathDirectoryHandle> | undefined)?.path === path
    },
    async queryPermission() {
      return 'granted'
    },
  }
}

/**
 * A document the user picked in Android's document picker: its `content://` address and
 * the name its provider gave it. It is only written, never read back: files open through
 * the file input.
 */
interface DocumentHandle extends BrowserFileHandle {
  readonly uri: string
}

function documentHandle(uri: string, name: string): DocumentHandle {
  return {
    name,
    uri,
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
        close: () => invoke<void>('write_document', pending, { uri: encodeURIComponent(uri) }),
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
export const tauriPickers: BrowserPickers = {
  async showOpenFilePicker({ multiple, types }) {
    const picked = await invoke<string[]>('pick_open_files', {
      multiple: multiple ?? false,
      filters: filters(types) ?? [],
    })
    if (!picked.length) throw cancelled()
    return picked.map(pathHandle)
  },
  async showSaveFilePicker({ suggestedName, types }) {
    const path = await invoke<string | null>('pick_save_file', {
      suggestedName: suggestedName ?? null,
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
    return documentHandle(picked.uri, picked.name)
  },
}

/**
 * Handles hold functions, which IndexedDB cannot store; keep only their paths, or a
 * document's address and name.
 */
export function pathHandleStorage(inner: PlatformStorage): PlatformStorage {
  const restore = <T>(store: StoreName, value: T): T => {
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
          ? pathDirectoryHandle(path!)
          : pathHandle(path!)
    return { id, handle } satisfies StoredHandle as unknown as T
  }
  return {
    async get<T>(store: StoreName, key: string) {
      const value = await inner.get<T>(store, key)
      return value === undefined ? undefined : restore(store, value)
    },
    async all<T>(store: StoreName) {
      return (await inner.all<T>(store)).map((value) => restore(store, value))
    },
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
              value: { id, path: (handle as PathDirectoryHandle).path, folder: true },
            }
          return { ...mutation, value: { id, path: (handle as PathHandle).path } }
        }),
      )
    },
  }
}

/** GladOffice's own entries in the system keychain (`keychain_*` commands). */
export const tauriKeychain: PlatformKeychain = {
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
 * piece by piece, `fetch_cancel` aborts it. Only POST with a text or byte body; the app
 * never follows a redirect, so `redirect: 'error'` fails on one like a browser does.
 */
export const desktopFetch: typeof fetch = async (input, init: RequestInit = {}) => {
  const url = input instanceof Request ? input.url : String(input)
  const bytes = bodyBytes(init.body)
  if ((init.method ?? 'GET').toUpperCase() !== 'POST' || !bytes)
    throw new TypeError('The desktop app sends only POST requests with a text or byte body.')
  const signal = init.signal ?? undefined
  if (signal?.aborted) throw aborted()
  const id = crypto.randomUUID()
  const cancel = () => void invoke<void>('fetch_cancel', { id }).catch(() => undefined)
  signal?.addEventListener('abort', cancel, { once: true })
  const finish = () => signal?.removeEventListener('abort', cancel)
  let head: FetchHead
  try {
    const request = { id, url, headers: [...new Headers(init.headers).entries()] }
    head = await invoke<FetchHead>('fetch_send', bytes, {
      request: encodeURIComponent(JSON.stringify(request)),
    })
  } catch {
    finish()
    throw signal?.aborted ? aborted() : unreachable()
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
      const handler = internals()!.transformCallback(() => void take())
      await invoke('plugin:event|listen', {
        event: 'bridge-mail',
        target: { kind: 'Any' },
        handler,
      })
      await take()
    },
    send: (lines) => invoke<void>('bridge_send', encoder.encode(lines)),
  }
}

/**
 * The desktop app's reader of installed font files (docs/spec/font-embedding.md, section 8):
 * the `font_file` command, which answers an empty buffer when no installed face matches.
 * Null outside the desktop app (a browser, the mobile app), which has no such reader.
 */
export function desktopFontReader():
  | ((query: { family: string; bold: boolean; italic: boolean }) => Promise<Uint8Array | null>)
  | null {
  if ((!isTauri() && !isTauriFrame()) || isTauriMobile()) return null
  return async ({ family, bold, italic }) => {
    const bytes = await invoke<ArrayBuffer>('font_file', { family, bold, italic })
    return bytes && bytes.byteLength > 0 ? new Uint8Array(bytes) : null
  }
}

/**
 * An editor frame inside the app, and the mobile app's shell: the app's keychain and
 * fetch, nothing else. Files open and save as in a browser there.
 */
export function tauriFrameOptions(): PlatformOptions {
  return {
    keychain: tauriKeychain,
    fetch: desktopFetch,
    app: isTauriMobile() ? 'mobile' : 'desktop',
  }
}

export function tauriPlatformOptions(): PlatformOptions {
  const mobile = tauriMobileSystem()
  // Android saves through its document picker; iOS has none yet and downloads.
  if (mobile === 'android')
    return {
      ...tauriFrameOptions(),
      pickers: () => documentPickers,
      abortIsClose: true,
      storage: pathHandleStorage(new IndexedDbStorage()),
    }
  if (mobile) return tauriFrameOptions()
  return {
    pickers: () => tauriPickers,
    abortIsClose: true,
    storage: pathHandleStorage(new IndexedDbStorage()),
    keychain: tauriKeychain,
    fetch: desktopFetch,
    app: 'desktop',
  }
}

/**
 * Files the operating system asked the desktop app to open: those given at
 * launch, then each one opened while it runs.
 */
export async function onDesktopOpen(listener: (handles: PathHandle[]) => void): Promise<void> {
  const deliver = (paths: string[]) => paths.length && listener(paths.map(pathHandle))
  const handler = internals()!.transformCallback((event) =>
    deliver((event as { payload: string[] }).payload),
  )
  await invoke('plugin:event|listen', { event: 'open-files', target: { kind: 'Any' }, handler })
  deliver(await invoke<string[]>('get_launch_files'))
}
