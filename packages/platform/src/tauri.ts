// SPDX-License-Identifier: Apache-2.0
// The desktop app (Tauri) gives the same file API real paths: its pickers
// return handles that read and write through native commands, so the shared
// File System Access code path saves in place. No Tauri package is imported;
// the webview's own IPC entry point is enough, and a browser never loads it.
import { mimeTypeForName } from './browser'
import { IndexedDbStorage } from './storage'
import type {
  BrowserFileHandle,
  BrowserPickers,
  PickerType,
  PlatformStorage,
  StorageMutation,
  StoreName,
  StoredHandle,
} from './types'
import type { PlatformOptions } from './platform'

interface TauriInternals {
  invoke<T>(
    command: string,
    args?: unknown,
    options?: { headers?: Record<string, string> },
  ): Promise<T>
  transformCallback(callback: (event: unknown) => void, once?: boolean): number
}
const internals = () => (globalThis as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__

export function isTauri(): boolean {
  return internals() !== undefined
}

function invoke<T>(command: string, args?: unknown, headers?: Record<string, string>): Promise<T> {
  return internals()!.invoke<T>(command, args, headers ? { headers } : undefined)
}

export interface PathHandle extends BrowserFileHandle {
  readonly path: string
}

export function pathHandle(path: string): PathHandle {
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
}

/** Handles hold functions, which IndexedDB cannot store; keep only their paths. */
export function pathHandleStorage(inner: PlatformStorage): PlatformStorage {
  const restore = <T>(store: StoreName, value: T): T => {
    if (store !== 'handles' || !value) return value
    const { id, path } = value as unknown as { id: string; path: string }
    return { id, handle: pathHandle(path) } satisfies StoredHandle as unknown as T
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
          return { ...mutation, value: { id, path: (handle as PathHandle).path } }
        }),
      )
    },
  }
}

export function tauriPlatformOptions(): PlatformOptions {
  return { pickers: () => tauriPickers, storage: pathHandleStorage(new IndexedDbStorage()) }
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
