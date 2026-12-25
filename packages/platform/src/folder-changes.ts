// SPDX-License-Identifier: Apache-2.0
// Whether a package folder still holds what a tab last read or wrote (docs/spec/shell.md, A
// file changed on disk); loaded for a folder only.
import type { DirectoryHandleLike } from './directory-handle'
import { PlatformError } from './errors'
import {
  fsaDirectory,
  keepLineEnds,
  readFolderHandle,
  unpackPackage,
  type PackageDirectory,
} from './package-folder'
import { folderWork } from './package-formats'
import { sameBytes } from './same-bytes'
import { answered, answeredBytes } from './slow-drive'
import { assertWritableTarget, changedOnDisk } from './write-guard'

/**
 * Whether every entry of the package `disk` is in `bytes` too, whatever its line ends: an entry
 * only `bytes` has is nothing a save would replace.
 */
export function sameEntries(disk: Uint8Array, bytes: Uint8Array): boolean {
  const known = unpackPackage(bytes)
  return [...unpackPackage(disk)].every(([path, there]) => {
    const own = known.get(path)
    return !!own && !keepLineEnds(path.split('/').pop()!, there, own)
  })
}

/** `sameEntries`, off the page where the shell has a worker for it. */
export async function sameFolder(disk: Uint8Array, bytes: Uint8Array): Promise<boolean> {
  // an unchanged folder mostly packs to the same bytes: cheaper than their copy to the worker
  if (sameBytes(disk, bytes)) return true
  const here = () => sameEntries(disk, bytes)
  // a worker that fails has only copies
  return (await folderWork())?.same(disk, bytes).catch(here) ?? here()
}

/** A folder the user waits for, read for as long as its drive answers. */
export function answeringDirectory(
  handle: DirectoryHandleLike,
  signal?: AbortSignal,
): PackageDirectory {
  const dir = fsaDirectory(handle)
  return {
    ...dir,
    list: (limit) => answered(dir.list(limit), signal),
    size: (name) => answered(dir.size!(name), signal),
    read: async (name, max) =>
      (await answeredBytes(await answered(handle.getFileHandle(name), signal), signal, max)).bytes,
    directory: async (name) =>
      answeringDirectory(await answered(handle.getDirectoryHandle(name), signal), signal),
  }
}

/** Refuse to write over a folder that holds none of the `expected` packages. */
export async function assertFolderUnchanged(
  handle: DirectoryHandleLike,
  expected: readonly Uint8Array[],
): Promise<void> {
  const dir = fsaDirectory(handle)
  // a folder that cannot be reached, or of a newer version, is said to be so first
  await assertWritableTarget({ kind: 'folder', name: dir.name, dir })
  const disk = await readFolderHandle(handle).catch((error: unknown) => {
    // emptied: nothing there to replace
    if (error instanceof PlatformError && error.code === 'not-a-package') return undefined
    throw changedOnDisk(dir.name)
  })
  if (!disk) return
  for (const bytes of expected) if (await sameFolder(disk.bytes, bytes)) return
  throw changedOnDisk(dir.name)
}
