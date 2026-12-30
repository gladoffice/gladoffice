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

/** Whether a stored or picked handle is a folder's. */
export const isDirectoryHandle = (handle: unknown): handle is DirectoryHandleLike =>
  (handle as { kind?: unknown } | null)?.kind === 'directory'
