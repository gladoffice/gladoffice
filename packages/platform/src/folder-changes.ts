// SPDX-License-Identifier: Apache-2.0
// Whether a package folder still holds what a tab last read or wrote (docs/spec/shell.md, A
// file changed on disk); loaded for a folder only.
import type { DirectoryHandleLike } from './directory-handle'
import { PlatformError } from './errors'
import { fsaDirectory, keepLineEnds, readFolderHandle, unpackPackage } from './package-folder'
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
  if (disk && !expected.some((bytes) => sameEntries(disk.bytes, bytes)))
    throw changedOnDisk(dir.name)
}
