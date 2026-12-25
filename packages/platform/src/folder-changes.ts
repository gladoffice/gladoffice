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
import { HASH_NAMED } from './package-entries'
import { folderWork } from './package-formats'
import { sameBytes } from './same-bytes'
import { answered, answeredBytes, NoAnswer } from './slow-drive'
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

/**
 * A folder the user waits for, read for as long as its drive answers. Once it was silent nothing
 * more is asked of it (`drive`, shared by its folders): a listing that failed in the worker is
 * read again on the page, and each question would wait as long again.
 */
export function answeringDirectory(
  handle: DirectoryHandleLike,
  signal?: AbortSignal,
  drive: { silent?: NoAnswer } = {},
): PackageDirectory {
  const dir = fsaDirectory(handle)
  const ask = async <T>(question: () => Promise<T>): Promise<T> => {
    if (drive.silent) throw drive.silent
    return question().catch((error: unknown) => {
      if (error instanceof NoAnswer) drive.silent = error
      throw error
    })
  }
  return {
    ...dir,
    list: (limit) => ask(() => answered(dir.list(limit), signal)),
    size: (name) => ask(() => answered(dir.size!(name), signal)),
    read: (name, max) =>
      ask(async () => {
        const file = await answered(handle.getFileHandle(name), signal)
        return (await answeredBytes(file, signal, max)).bytes
      }),
    directory: (name) =>
      ask(async () => {
        const inner = await answered(handle.getDirectoryHandle(name), signal)
        return answeringDirectory(inner, signal, drive)
      }),
  }
}

/**
 * Refuse to write over a folder that holds none of the `expected` packages. Gives the look to take
 * once more right before the first write, as reading a large folder and planning its save take
 * seconds: whether the texts the save replaces or removes are still those of the package found.
 */
export async function assertFolderUnchanged(
  handle: DirectoryHandleLike,
  expected: readonly Uint8Array[],
): Promise<((paths: string[]) => Promise<void>) | void> {
  const dir = fsaDirectory(handle)
  // a folder that cannot be reached, or of a newer version, is said to be so first
  await assertWritableTarget({ kind: 'folder', name: dir.name, dir })
  const disk = await readFolderHandle(handle).catch((error: unknown) => {
    // emptied: nothing there to replace
    if (error instanceof PlatformError && error.code === 'not-a-package') return undefined
    throw changedOnDisk(dir.name)
  })
  if (!disk) return
  for (const bytes of expected)
    if (await sameFolder(disk.bytes, bytes))
      return (paths) => assertTextsUnchanged(dir, bytes, paths)
  throw changedOnDisk(dir.name)
}

async function assertTextsUnchanged(dir: PackageDirectory, bytes: Uint8Array, paths: string[]) {
  // a medium is named by its bytes, and `mimetype` may hold a line end the package leaves out
  const texts = new Set(paths.filter((p) => !HASH_NAMED.test(p) && p !== 'mimetype'))
  for (const [path, own] of unpackPackage(bytes, (name) => texts.has(name))) {
    const names = path.split('/')
    const name = names.pop()!
    let folder = dir
    // one gone meanwhile has nothing to lose
    const there = await (async () => {
      for (const part of names) folder = await folder.directory(part)
      return folder.read(name)
    })().catch(() => undefined)
    if (there && keepLineEnds(name, there, own)) throw changedOnDisk(dir.name)
  }
}
