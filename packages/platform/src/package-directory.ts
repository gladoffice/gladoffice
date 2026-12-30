// SPDX-License-Identifier: Apache-2.0
// What the package-folder code asks of a folder (docs/spec/gladdoc.md, Folder form).
import type { DirectoryHandleLike } from './directory-handle'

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
