// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's git folders (docs/spec/git-folder.md, Code): thin calls of the native
 * commands, which keep every path inside a folder the user turned on.
 */
import type { GitComparison, GitFolderHost, GitVersion } from './types'

type Invoke = <T>(command: string, args?: unknown, headers?: Record<string, string>) => Promise<T>

/** Files framed as `unframeFiles` reads them, for a raw request body. */
export function frameFiles(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const u32 = (value: number) => {
    const part = new Uint8Array(4)
    new DataView(part.buffer).setUint32(0, value, true)
    return part
  }
  for (const [name, bytes] of files) {
    const encoded = encoder.encode(name)
    parts.push(u32(encoded.byteLength), encoded, u32(bytes.byteLength), bytes)
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}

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
    // the bytes a save produced go as the raw body; none: the native side reads the disk
    commit: (path, message, files) =>
      invoke<string | null>('git_commit', files ? frameFiles(files) : new Uint8Array(), {
        path: encodeURIComponent(path),
        message: encodeURIComponent(message),
      }),
    digest: (path) => invoke<string>('git_digest', { path }),
    restore: (path, version, before, after) =>
      invoke<string | null>('git_restore', { path, version, before, after }),
    log: (path) => invoke<GitVersion[]>('git_log', { path }),
    read: async (path, version, entries) =>
      unframeFiles(
        await invoke<ArrayBuffer>('git_read', { path, version, entries: entries ?? null }),
      ),
    compare: (path, version) => invoke<GitComparison>('git_compare', { path, version }),
    setNote: (path, version, note) => invoke<void>('git_set_note', { path, version, note }),
  }
}
