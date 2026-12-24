// SPDX-License-Identifier: Apache-2.0
/**
 * A package folder's handle (docs/spec/gladdoc.md, Folder form), with no imports: the
 * platform tells it from a file's handle at once and loads the package-folder code (and its
 * ZIP library) only when a folder is opened or saved.
 */

/** The File System Access directory handle's methods used here (the desktop app's too). */
export interface DirectoryHandleLike {
  readonly kind: 'directory'
  readonly name: string
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string }>
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<{
    getFile(): Promise<File>
    createWritable(): Promise<{
      write(bytes: Uint8Array<ArrayBuffer>): Promise<void>
      close(): Promise<void>
      abort?(reason?: unknown): Promise<void>
    }>
  }>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>
  /** the desktop app's listing: every entry (links and odd names as `other`), refused past
   * `limit` while the folder is read */
  listUpTo?(
    limit?: number,
  ): Promise<{ name: string; kind: 'file' | 'directory' | 'other'; size?: number }[]>
  /** the desktop app's read of a file in the folder: refused past `max` on the opened file */
  readUpTo?(name: string, max?: number): Promise<Uint8Array>
  /** the desktop app's removal: the entry removed only when it is still of `kind` (a regular
   * file, or an empty folder), else left */
  removeKind?(name: string, kind: 'file' | 'directory'): Promise<void>
  isSameEntry?(other: unknown): Promise<boolean>
  queryPermission?(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
  requestPermission?(options: { mode: 'read' | 'readwrite' }): Promise<PermissionState>
}

/**
 * A folder's entry. `other` is one the package code never reads, writes or removes: a link,
 * a device, or (desktop) a name that is not UTF-8, by its lossy name. `size`: a file's bytes,
 * when the listing knows them without reading the file.
 */
export interface PackageEntry {
  name: string
  kind: 'file' | 'directory' | 'other'
  size?: number
}

/** A folder, as small as reading and writing a package needs. */
export interface PackageDirectory {
  readonly name: string
  /** the File System Access (or desktop) handle behind it, kept for the next save */
  readonly handle?: DirectoryHandleLike
  /** refused past `limit` entries while it is read: a package folder is listed with one */
  list(limit?: number): Promise<PackageEntry[]>
  /** a file's bytes without reading them (a browser's `File` is read only when asked) */
  size?(name: string): Promise<number>
  /** a file's bytes, refused past `max` on the file as opened */
  read(name: string, max?: number): Promise<Uint8Array>
  write(name: string, bytes: Uint8Array): Promise<void>
  /** the entry looked at again and removed only when it is still of `kind`: a regular file,
   * or a folder only when it is empty; never recursive, anything else is left as it is */
  remove(name: string, kind: 'file' | 'directory'): Promise<void>
  directory(name: string, create?: boolean): Promise<PackageDirectory>
}

/** Whether a stored or picked handle is a folder's. */
export const isDirectoryHandle = (handle: unknown): handle is DirectoryHandleLike =>
  (handle as { kind?: unknown } | null)?.kind === 'directory'
