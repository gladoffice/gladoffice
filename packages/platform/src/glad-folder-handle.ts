// SPDX-License-Identifier: Apache-2.0
/**
 * A `.glad` design's folder form in the app (docs/spec/shell.md, Files › Folders): a picked
 * directory handle (Chromium's File System Access, or the desktop app's folder by its path)
 * read as the package's ZIP bytes and written from them. Loaded only when a folder is opened
 * or saved, so no editor's first open carries it.
 */
import {
  type GladFolder,
  readGladFolder,
  unzipGlad,
  writeGladFolder,
  zipGlad,
} from './glad-container'
import { PlatformError } from './errors'
import { GLAD_MIMETYPE } from './zip-head'
import { invoke } from './tauri'
import type { BrowserDirectoryHandle, OfficeFile, PlatformStorage, StoredHandle } from './types'

const notFound = (error: unknown) => error instanceof DOMException && error.name === 'NotFoundError'

/** A File System Access directory handle as a `GladFolder`: its entries' names, files by path. */
function fsaFolder(root: BrowserDirectoryHandle): GladFolder {
  const media = async (create = false) => {
    try {
      return await root.getDirectoryHandle!('media', { create })
    } catch (error) {
      if (notFound(error)) return undefined
      throw error
    }
  }
  const parent = async (path: string, create = false) => {
    if (!path.startsWith('media/')) return { dir: root, name: path }
    const dir = await media(create)
    return { dir, name: path.slice(6) }
  }
  return {
    async list(dir) {
      const folder = dir === 'media' ? await media() : root
      const names: string[] = []
      if (folder?.keys) for await (const name of folder.keys()) names.push(name)
      return names
    },
    async read(path) {
      const { dir, name } = await parent(path)
      const file = await (await dir!.getFileHandle!(name)).getFile()
      return new Uint8Array(await file.arrayBuffer())
    },
    async write(path, bytes) {
      const { dir, name } = await parent(path, true)
      const writer = await (await dir!.getFileHandle!(name, { create: true })).createWritable()
      try {
        await writer.write(new Uint8Array(bytes))
        await writer.close()
      } catch (error) {
        await writer.abort?.(error)?.catch(() => undefined)
        throw error
      }
    },
    async remove(path) {
      const { dir, name } = await parent(path)
      await dir?.removeEntry?.(name)
    },
  }
}

/**
 * The desktop app's folder by its path: the app's folder commands read and write only the
 * package's entries inside it (apps/desktop/src-tauri/src/folders.rs).
 */
function desktopFolder(root: string): GladFolder {
  return {
    list: (dir) => invoke<string[]>('folder_list', { root, dir }),
    read: async (path) => new Uint8Array(await invoke<ArrayBuffer>('folder_read', { root, path })),
    write: (path, bytes) =>
      invoke<void>('folder_write', bytes, {
        root: encodeURIComponent(root),
        path: encodeURIComponent(path),
      }),
    remove: (path) => invoke<void>('folder_remove', { root, path }),
  }
}

const folderOf = (handle: BrowserDirectoryHandle): GladFolder =>
  handle.path !== undefined ? desktopFolder(handle.path) : fsaFolder(handle)

/** Two handles of one folder: the same path in the desktop app, else the browser's answer. */
async function sameFolder(a: BrowserDirectoryHandle, b: BrowserDirectoryHandle) {
  if (a.path !== undefined || b.path !== undefined) return a.path === b.path
  return !!(await a.isSameEntry?.(b))
}

const refuse = (name: string, operation: string) =>
  new PlatformError(
    `${name} is not a GladOffice design folder. Choose an empty folder or one GladOffice saved.`,
    'not-glad-folder',
    operation,
    { params: { name } },
  )

/** Whether a folder is a `.glad` folder: its `mimetype` file names the package. */
async function isGladFolder(folder: GladFolder, names: string[]): Promise<boolean> {
  if (!names.includes('mimetype')) return false
  const text = new TextDecoder().decode(await folder.read('mimetype'))
  return text.replace(/\r?\n$/, '') === GLAD_MIMETYPE
}

/** A folder holding nothing but dot files (`.git`, `.gitattributes`). */
const isEmpty = (names: string[]) => names.every((name) => name.startsWith('.'))

/** Write access to a folder handle, asked again when the browser no longer grants it. */
async function writable(handle: BrowserDirectoryHandle): Promise<void> {
  if (
    !handle.queryPermission ||
    (await handle.queryPermission({ mode: 'readwrite' })) === 'granted'
  )
    return
  if ((await handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted')
    throw new PlatformError(
      'Write permission was denied. Your document remains open. Use Save As to choose another destination.',
      'permission-denied',
      'Save file',
    )
}

/**
 * A picked `.glad` folder as a recent file whose bytes are its package's ZIP: the id of the
 * same folder seen before, else a new one; its handle is kept for the next save.
 */
export async function openFolderFile(
  picked: BrowserDirectoryHandle,
  storage: PlatformStorage,
  createId: () => string,
  now: number,
): Promise<OfficeFile> {
  const folder = folderOf(picked)
  if (!(await isGladFolder(folder, await folder.list('')))) throw refuse(picked.name, 'Open folder')
  const bytes = zipGlad(await readGladFolder(folder))
  let id: string | undefined
  for (const entry of await storage.all<StoredHandle>('handles'))
    if ((entry.handle as { kind?: string }).kind === 'directory')
      if (await sameFolder(picked, entry.handle as BrowserDirectoryHandle)) id = entry.id
  id ??= createId()
  const file: OfficeFile = {
    id,
    name: picked.name,
    bytes,
    mimeType: GLAD_MIMETYPE,
    lastModified: now,
  }
  await storage.write([
    { store: 'files', key: id, value: { id, file, accessedAt: now } },
    { store: 'handles', key: id, value: { id, handle: picked } satisfies StoredHandle },
  ])
  return file
}

/**
 * The folder a Save As into `picked` writes: `picked` itself when it is a `.glad` folder,
 * else `<name>` inside it, made when missing (docs/spec/shell.md, Files › Folders).
 */
export async function saveTargetIn(
  picked: BrowserDirectoryHandle,
  name: string,
): Promise<BrowserDirectoryHandle> {
  await writable(picked)
  const folder = folderOf(picked)
  if (await isGladFolder(folder, await folder.list(''))) return picked
  const safe = name.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '') || 'Untitled.glad'
  const child = /\.glad$/i.test(safe) ? safe : `${safe}.glad`
  if (picked.path === undefined) return picked.getDirectoryHandle!(child, { create: true })
  const path = await invoke<string>('folder_child', { root: picked.path, name: child })
  return { kind: 'directory', name: child, path }
}

/**
 * Write a `.glad` package's ZIP bytes into a folder: only the changed files. A folder that
 * is neither empty nor a `.glad` folder is refused before anything is written.
 */
export async function writeFolderPackage(
  handle: BrowserDirectoryHandle,
  bytes: Uint8Array,
): Promise<void> {
  await writable(handle)
  const entries = unzipGlad(bytes)
  const folder = folderOf(handle)
  const names = await folder.list('')
  if (!isEmpty(names) && !(await isGladFolder(folder, names)))
    throw refuse(handle.name, 'Save file')
  await writeGladFolder(folder, entries)
}
