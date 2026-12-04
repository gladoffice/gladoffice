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
 * granted folder. `root`: the folder the dialog gave, which every folder below it keeps: a
 * removal looks at each folder between it and the entry again, never through a link.
 */
export function pathDirectoryHandle(
  path: string,
  deps: TauriFolderDeps,
  root = path,
): PathDirectoryHandle {
  const { invoke } = deps
  return {
    kind: 'directory',
    name: path.split(/[\\/]/).pop() || path,
    path,
    async *values() {
      // what a File System Access handle lists: files and folders, each file's size with it,
      // so a package's limits hold before a file is read
      const listed = await invoke<{ name: string; kind: string; size?: number }[]>('list_dir', {
        path,
      })
      for (const entry of listed)
        if (entry.kind === 'file' || entry.kind === 'directory')
          yield {
            name: entry.name,
            kind: entry.kind,
            ...(entry.size === undefined ? {} : { size: entry.size }),
          }
    },
    listUpTo: (limit) => invoke('list_dir', { path, limit }),
    async readUpTo(name, max) {
      return new Uint8Array(
        await invoke<ArrayBuffer>('read_file', { path: joinPath(path, name), max }),
      )
    },
    async getFileHandle(name) {
      return deps.fileHandle(joinPath(path, name))
    },
    async getDirectoryHandle(name, options) {
      const inner = joinPath(path, name)
      if (options?.create) await invoke<void>('make_dir', { path: inner })
      return pathDirectoryHandle(inner, deps, root)
    },
    removeEntry: (name) => invoke<void>('remove_path', { path: joinPath(path, name), root }),
    removeKind: (name, kind) =>
      invoke<void>('remove_path', { path: joinPath(path, name), kind, root }),
    async isSameEntry(other) {
      return (other as Partial<PathDirectoryHandle> | undefined)?.path === path
    },
    async queryPermission() {
      return 'granted'
    },
  }
}
