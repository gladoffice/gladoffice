// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's git folders (docs/spec/git-folder.md, Code): thin calls of the native
 * commands, which keep every path inside a folder the user turned on.
 */
import { type DirectoryHandleLike, isDirectoryHandle } from './directory-handle'
import { keepMutations } from './recent-files'
import type { StoredFile } from './storage-types'
import type {
  BrowserFileHandle,
  GitComparison,
  GitFolderHost,
  GitVersion,
  PlatformStorage,
  StoredHandle,
} from './types'

type Invoke = <T>(command: string, args?: Record<string, unknown>, body?: Uint8Array) => Promise<T>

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

/**
 * The names of a folder's files its package owns, as its format says, no medium read; undefined
 * when no format reads a package there (nor an audio project's, whose names say it themselves).
 */
async function packageFolderNames(handle: DirectoryHandleLike): Promise<string[] | undefined> {
  const [{ folderMimetype, fsaDirectory, listFolder }, { packageFormat }] = await Promise.all([
    import('./package-folder'),
    import('./package-formats'),
  ])
  const dir = fsaDirectory(handle)
  const format = await packageFormat((await folderMimetype(dir)) ?? '')
  if (!format) return undefined
  const { listed, readListed, sizeOf } = await listFolder(dir, 'Open file')
  const owned = await format.listedEntries({
    names: [...listed.keys()],
    read: (path) => readListed(path),
    size: async (path) => {
      const found = listed.get(path)
      return found && sizeOf(path, found)
    },
  })
  return owned ? [...listed.keys()].filter((p) => p === 'mimetype' || owned.has(p)) : undefined
}

/** The document's file becomes its folder (`Platform.files.toFolder`), and its records say so. */
export async function fileToFolder(
  {
    storage,
    handles,
  }: {
    storage: PlatformStorage
    handles: Map<string, BrowserFileHandle | DirectoryHandleLike | null>
  },
  id: string,
  path: string,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<boolean> {
  const handle = handles.get(id)
  // a Save As before this turn may have given the document another file
  if (!handle || isDirectoryHandle(handle) || !('path' in handle) || handle.path !== path)
    return false
  const folder = await handle.toFolder?.(files)
  if (!folder) return false
  handles.set(id, folder)
  try {
    // alone first: it fits where a full storage has no room for the document's copy
    await storage.write([
      { store: 'handles', key: id, value: { id, handle: folder } satisfies StoredHandle },
    ])
    const stored = await storage.get<StoredFile>('files', id)
    if (stored)
      await storage.write(
        keepMutations({ ...stored, file: { ...stored.file, form: 'folder' as const } }),
      )
  } catch (error) {
    console.warn('GladOffice could not record that a document is a folder now', error)
  }
  return true
}

export function desktopGitFolder(
  invoke: Invoke,
  directory: (path: string) => Promise<DirectoryHandleLike>,
): GitFolderHost {
  // a file, or a folder that cannot be listed, names none: the native side then takes every
  // file for the document's
  const entriesOf = (document: string) =>
    directory(document)
      .then(packageFolderNames)
      .catch(() => undefined)
  return {
    folders: () => invoke<string[]>('git_folders'),
    pickFolder: (document) => invoke<string | null>('pick_folder', { currentPath: document }),
    enable: async (folder, document) =>
      invoke<string>('git_folder_enable', {
        folder,
        document,
        entries: (await entriesOf(document)) ?? null,
      }),
    disable: (path) => invoke<string | null>('git_folder_disable', { path }),
    folderOf: (path) => invoke<string | null>('git_folder_of', { path }),
    // the bytes a save produced go as the raw body
    changes: (path, files) => invoke<string[]>('git_changes', { path }, frameFiles(files)),
    // no files: the native side reads the disk (turning on), where the document's own files
    // must be told from others
    commit: async (path, message, files) =>
      invoke<string | null>(
        'git_commit',
        files ? { path, message } : { path, message, entries: (await entriesOf(path)) ?? null },
        files ? frameFiles(files) : new Uint8Array(),
      ),
    log: (path) => invoke<GitVersion[]>('git_log', { path }),
    read: async (path, version, entries) =>
      unframeFiles(
        await invoke<ArrayBuffer>('git_read', { path, version, entries: entries ?? null }),
      ),
    compare: (path, version) => invoke<GitComparison>('git_compare', { path, version }),
    setNote: (path, version, note) => invoke<void>('git_set_note', { path, version, note }),
  }
}
