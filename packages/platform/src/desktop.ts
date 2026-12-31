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
import { CLOUD_STORAGE } from './cloud-build'
import { cloudRecords } from './cloud-handle'
import { appIpc, electron } from './desktop-window'
import { PlatformError, UnsupportedCapabilityError } from './errors'
import { handleRecords } from './handle-records'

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
  StoredHandle,
} from './types'
import type { PlatformOptions } from './platform'
import { isDirectoryHandle, type DirectoryHandleLike } from './directory-handle'

export { electron }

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
export async function listen(event: string, listener: (payload: unknown) => void): Promise<void> {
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
export const pathHandleStorage = (inner: PlatformStorage): PlatformStorage =>
  handleRecords(
    inner,
    (stored) => {
      const { id, handle } = stored
      // a file in the cloud, already as its record (cloud-handle.ts)
      if (!handle) return stored
      if ('uri' in handle) {
        const { uri, name } = handle as DocumentHandle
        return { id, uri, name }
      }
      const { path } = handle as unknown as PathHandle
      return isDirectoryHandle(handle) ? { id, path, folder: true } : { id, path }
    },
    async (value) => {
      if ('cloud' in (value as object)) return value as StoredHandle
      const { id, path, uri, name, folder } = value as {
        id: string
        path?: string
        uri?: string
        name?: string
        folder?: true
      }
      if (uri !== undefined) return { id, handle: documentHandle(uri, name ?? '') }
      return { id, handle: folder ? await pathDirectoryHandle(path!) : pathHandle(path!) }
    },
  )

/** GladOffice's own entries in the system keychain (`keychain_*` commands). */
export const desktopKeychain: PlatformKeychain = {
  get: async (name) => (await invoke<string | null>('keychain_get', { name })) ?? undefined,
  set: (name, secret) => invoke<void>('keychain_set', { name, secret }),
  delete: (name) => invoke<void>('keychain_delete', { name }),
}

/** The app's `fetch` (desktop-network.ts), which loads with its first request: only the apps ask. */
export const desktopFetch: typeof fetch = async (input, init) =>
  (await import('./desktop-network')).desktopFetch(input, init)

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
    storage: CLOUD_STORAGE
      ? cloudRecords(pathHandleStorage(new IndexedDbStorage()))
      : pathHandleStorage(new IndexedDbStorage()),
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
