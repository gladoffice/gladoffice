// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's package folders (docs/spec/gladdoc.md, Folder form), loaded only when a
 * folder is picked or a folder's stored handle is read back, so the platform's first-open
 * code (every editor's) carries none of it.
 */
import type { DirectoryHandleLike } from './directory-handle'
import type { BrowserFileHandle } from './types'

/** What the folder handle needs from tauri.ts, passed in so the two modules form no cycle. */
interface TauriFolderDeps {
  invoke<T>(command: string, args?: unknown): Promise<T>
  fileHandle(path: string): BrowserFileHandle
}

interface PathDirectoryHandle extends DirectoryHandleLike {
  readonly path: string
}

/** A path below a folder, with the folder's own separator. */
const joinPath = (folder: string, name: string) =>
  `${folder}${folder.includes('\\') && !folder.includes('/') ? '\\' : '/'}${name}`

/**
 * A package folder the folder dialog granted, shaped like a File System Access directory
 * handle so the same package code reads and writes it; the native commands stay inside the
 * granted folder.
 */
export function pathDirectoryHandle(path: string, deps: TauriFolderDeps): PathDirectoryHandle {
  const { invoke } = deps
  return {
    kind: 'directory',
    name: path.split(/[\\/]/).pop() || path,
    path,
    async *values() {
      // each file's size comes with it, so a package's limits hold before a file is read
      yield* await invoke<{ name: string; kind: 'file' | 'directory'; size: number }[]>(
        'list_dir',
        { path },
      )
    },
    async getFileHandle(name) {
      return deps.fileHandle(joinPath(path, name))
    },
    async getDirectoryHandle(name, options) {
      const inner = joinPath(path, name)
      if (options?.create) await invoke<void>('make_dir', { path: inner })
      return pathDirectoryHandle(inner, deps)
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
