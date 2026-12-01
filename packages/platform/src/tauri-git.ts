// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's git folders (docs/spec/git-folder.md, Code): thin calls of the native
 * commands, which keep every path inside a folder the user turned on.
 */
import type { GitComparison, GitFolderHost, GitVersion } from './types'

type Invoke = <T>(command: string, args?: unknown) => Promise<T>

/**
 * The files `git_read` frames: per file a `u32` name length, the UTF-8 name, a `u32` size and
 * the bytes, little-endian.
 */
export function unframeFiles(buffer: ArrayBuffer | Uint8Array): Map<string, Uint8Array> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder()
  const files = new Map<string, Uint8Array>()
  let at = 0
  const take = (length: number) => {
    if (at + length > bytes.length) throw new Error('A version came back cut short.')
    const part = bytes.subarray(at, at + length)
    at += length
    return part
  }
  const size = () => {
    take(4)
    return view.getUint32(at - 4, true)
  }
  while (at < bytes.length) {
    const name = decoder.decode(take(size()))
    files.set(name, take(size()).slice())
  }
  return files
}

export function tauriGitFolder(invoke: Invoke): GitFolderHost {
  return {
    folders: () => invoke<string[]>('git_folders'),
    pickFolder: () => invoke<string | null>('pick_folder'),
    enable: (folder, document) => invoke<string>('git_folder_enable', { folder, document }),
    disable: (path) => invoke<string | null>('git_folder_disable', { path }),
    folderOf: (path) => invoke<string | null>('git_folder_of', { path }),
    changes: (path) => invoke<string[]>('git_changes', { path }),
    commit: (path, message, expected) =>
      invoke<string | null>('git_commit', { path, message, expected: expected ?? null }),
    restore: (path, version, before, after) =>
      invoke<void>('git_restore', { path, version, before, after }),
    log: (path) => invoke<GitVersion[]>('git_log', { path }),
    read: async (path, version, entries) =>
      unframeFiles(
        await invoke<ArrayBuffer>('git_read', { path, version, entries: entries ?? null }),
      ),
    compare: (path, version) => invoke<GitComparison>('git_compare', { path, version }),
    setNote: (path, version, note) => invoke<void>('git_set_note', { path, version, note }),
  }
}
