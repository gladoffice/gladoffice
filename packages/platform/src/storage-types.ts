// SPDX-License-Identifier: Apache-2.0
// The browser's file handles and pickers, and the platform's stored records (types.ts
// exports them all).
import type { DirectoryHandleLike } from './directory-handle'
import type { OfficeFile } from './types'
import type { RangeReader } from './write-guard'

/** Structural subset: browsers without File System Access still compile and run this package. */
export interface BrowserFileHandle {
  readonly name: string
  /** the desktop app: the file under this name in its folder, refused where another has it */
  renamed?(name: string): Promise<BrowserFileHandle>
  /** the desktop app: the file replaced by the folder of `files` in one step, if it still holds
   * the entry `''`; undefined where the system has no such step */
  toFolder?(files: ReadonlyMap<string, Uint8Array>): Promise<DirectoryHandleLike | undefined>
  getFile(): Promise<File>
  /** Chromium: delete the file */
  remove?(): Promise<void>
  /**
   * the desktop app: the file read by ranges without transferring it whole, undefined when
   * it is not there (what a save checks before writing over it)
   */
  ranges?(): Promise<RangeReader | undefined>
  isSameEntry?(other: unknown): Promise<boolean>
  /**
   * the platform never reads this document back (Android's saved documents), but through
   * `newer` when the user opens it
   */
  readonly writeOnly?: true
  /** a file in the cloud: as it is there now, undefined when it holds `kept` */
  newer?(kept: Uint8Array, signal?: AbortSignal): Promise<File | undefined>
  /** the picker made this file in the save that picked it (Android's document picker) */
  readonly created?: true
  queryPermission?(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  /** `expected`: a `writeOnly` file's own check, the only contents a Save may replace */
  createWritable(
    options?: FileSystemCreateWritableOptions & { expected?: readonly Uint8Array[] },
  ): Promise<{
    write(bytes: Uint8Array<ArrayBuffer>): Promise<void>
    close(): Promise<void>
    abort?(reason?: unknown): Promise<void>
  }>
}

export interface PickerType {
  description?: string
  accept: Record<string, string[]>
}
export interface BrowserPickers {
  showOpenFilePicker?(options: {
    multiple: boolean
    types?: PickerType[]
  }): Promise<BrowserFileHandle[]>
  showSaveFilePicker?(options: {
    suggestedName: string
    types?: PickerType[]
    /** The desktop app: the path of the file a Save As started from, where the dialog starts */
    currentPath?: string
  }): Promise<BrowserFileHandle>
  /** Chromium and the desktop app: a folder for a package's folder form (gladdoc.md) */
  showDirectoryPicker?(options: { mode: 'readwrite' }): Promise<DirectoryHandleLike>
}

export interface StoredFile {
  id: string
  file: OfficeFile
  accessedAt: number
}
/** A stored file as Recent files list it: all but its bytes (docs/spec/shell.md, Recent files) */
export interface RecentFile extends Omit<OfficeFile, 'bytes'> {
  size: number
  /** when it was last opened or saved */
  accessedAt: number
  /** when its copy was stored; opening the copy again leaves it */
  storedAt?: number
  /** its first bytes, which tell a design's or an unknown file's kind */
  head: Uint8Array
  /** its copy is not stored: it opens from disk, through its handle */
  away?: true
}
export interface StoredHandle {
  id: string
  /** a file's, or a package folder's (docs/spec/gladdoc.md, Folder form) */
  handle: BrowserFileHandle | DirectoryHandleLike
}
export type StoreName = 'files' | 'handles' | 'autosaves' | 'settings'
export interface StorageMutation {
  store: StoreName
  key: string
  value?: unknown
  delete?: boolean
  ifFileEquals?: OfficeFile
}
/** Injectable storage contract used by unit tests; browser default is durable IndexedDB. */
export interface PlatformStorage {
  get<T>(store: StoreName, key: string): Promise<T | undefined>
  /** every value, or those whose key starts with `prefix` */
  all<T>(store: StoreName, prefix?: string): Promise<T[]>
  /** every key, without reading a value */
  keys(store: StoreName): Promise<string[]>
  write(mutations: StorageMutation[]): Promise<void>
  /**
   * Read `read.key` of `read.store` and every key of each store in `keysOf` (one at least), then
   * write the mutations `plan` makes of them (in those stores only), all in one read-write
   * transaction. `plan` runs synchronously inside the transaction; if it throws, nothing is
   * written.
   */
  update<T>(
    read: { store: StoreName; key: string },
    keysOf: StoreName[],
    plan: (value: T | undefined, ...keys: string[][]) => StorageMutation[],
  ): Promise<void>
  /** Remove the parts of values that a tab from before parts removed or stored whole. */
  sweep?(): Promise<void>
}
