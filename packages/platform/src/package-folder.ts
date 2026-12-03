// SPDX-License-Identifier: Apache-2.0
/**
 * Package folders (docs/spec/gladdoc.md, Package folders): the entries of a ZIP package
 * whose first entry is a stored `mimetype` (`.gladdoc`, `.glad`) as the files of a folder,
 * and back. The editor never sees a folder: the platform packs one into the ZIP form when
 * it opens it and unpacks the bytes it saves. A save writes only the entries that changed
 * and removes the ones the document no longer has, never a dot-file or dot-folder (`.git`)
 * or a file the system leaves (`Thumbs.db`, `desktop.ini`); of an audio project only what
 * GladOffice owns is read, written or removed (docs/format/gladaudio.md, The package).
 */
import { zipSync, type Zippable } from 'fflate'
import {
  AUDIO_MEDIA_PATH,
  AUDIO_PACKAGE_LIMITS,
  referencedMedia,
  unzipAudioPackage,
} from './audio-package'
import { PlatformError } from './errors'
import { unzipCapped } from './unzip-capped'
import { assertWritableTarget } from './write-guard'
import type { DirectoryHandleLike } from './directory-handle'
import {
  GLAD_MIMETYPE,
  GLADAUDIO_MIMETYPE,
  GLADDOC_MIMETYPE,
  GLADSHEET_MIMETYPE,
  storedMimetype,
} from './zip-head'

/** A package's entries by their `/` path, `mimetype` first. */
export type PackageFiles = Map<string, Uint8Array>

/** A folder, as small as reading and writing a package needs. */
export interface PackageDirectory {
  readonly name: string
  /** the File System Access (or desktop) handle behind it, kept for the next save */
  readonly handle?: DirectoryHandleLike
  /** the entries, a file's size when the folder gives it without reading (the desktop app's) */
  list(): Promise<{ name: string; kind: 'file' | 'directory'; size?: number }[]>
  /** a file's bytes; refused, unread, when it is larger than `max` */
  read(name: string, max?: number): Promise<Uint8Array>
  /** a file's size without reading it, where the listing does not give it */
  size?(name: string): Promise<number>
  write(name: string, bytes: Uint8Array): Promise<void>
  /** a file, or a folder with what it holds */
  remove(name: string): Promise<void>
  directory(name: string, create?: boolean): Promise<PackageDirectory>
}

export { isDirectoryHandle, type DirectoryHandleLike } from './directory-handle'

/** A File System Access directory handle (or the desktop app's) as a package directory. */
export function fsaDirectory(handle: DirectoryHandleLike): PackageDirectory {
  return {
    name: handle.name,
    handle,
    async list() {
      const entries: { name: string; kind: 'file' | 'directory'; size?: number }[] = []
      for await (const entry of handle.values()) {
        const { size } = entry as { size?: unknown }
        entries.push({
          name: entry.name,
          kind: entry.kind,
          ...(typeof size === 'number' ? { size } : {}),
        })
      }
      return entries
    },
    async read(name, max) {
      const file = await (await handle.getFileHandle(name)).getFile()
      if (max !== undefined && file.size > max) throw tooLarge(name, max)
      return new Uint8Array(await file.arrayBuffer())
    },
    async size(name) {
      return (await (await handle.getFileHandle(name)).getFile()).size
    },
    async write(name, bytes) {
      const writer = await (await handle.getFileHandle(name, { create: true })).createWritable()
      try {
        await writer.write(new Uint8Array(bytes))
        await writer.close()
      } catch (error) {
        await writer.abort?.(error).catch(() => {})
        throw error
      }
    },
    remove: (name) => handle.removeEntry(name, { recursive: true }),
    async directory(name, create = false) {
      return fsaDirectory(await handle.getDirectoryHandle(name, { create }))
    },
  }
}

const isDotName = (name: string) => name.startsWith('.')

/** a file an operating system leaves in folders (the dot-files aside): never an entry */
export const isFolderJunk = (name: string) => /^(?:thumbs\.db|desktop\.ini|icon\r)$/i.test(name)

/** a name a folder reader skips and a save never removes */
const isSkipped = (name: string) => isDotName(name) || isFolderJunk(name)

const MTIME = new Date(1980, 0, 1)
/** compressed already: stored, not deflated */
const STORED =
  /\.(?:png|jpe?g|gif|webp|avif|mp3|m4a|aac|ogg|opus|flac|weba|qta|mp4|webm|mov|zip|woff2?)$/i
/** the limits a package is read within (docs/spec/quality.md, Malformed files) */
const LIMITS = { entry: 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }

const tooLarge = (name: string, max: number) =>
  new Error(`${name} is larger than the ${max} bytes a document may hold`)

/** a file of a folder, its size checked from the listing when there is one, then read */
async function readSized(
  folder: PackageDirectory,
  entry: { name: string; size?: number },
  path: string,
  max: number,
): Promise<Uint8Array> {
  if (entry.size !== undefined && entry.size > max) throw tooLarge(path, max)
  return folder.read(entry.name, max)
}

/**
 * Every file below the folder by its `/` path, dot-files, dot-folders and system files
 * skipped; each file's size held to the package's limits before it is read. Of an audio
 * project only what GladOffice owns (`readAudioFolder`).
 */
export async function readPackageFolder(dir: PackageDirectory): Promise<PackageFiles> {
  const files =
    (await folderMimetype(dir)) === GLADAUDIO_MIMETYPE
      ? await readAudioFolder(dir)
      : await readFolderFiles(dir)
  // a final newline a person or a checkout added to `mimetype` is not part of the entry
  const mimetype = packageMimetype(files)
  if (mimetype !== undefined) files.set('mimetype', new TextEncoder().encode(mimetype))
  return sortedEntries(files)
}

async function readFolderFiles(dir: PackageDirectory): Promise<PackageFiles> {
  const files: PackageFiles = new Map()
  let total = 0
  const walk = async (folder: PackageDirectory, prefix: string) => {
    for (const entry of await folder.list()) {
      if (isSkipped(entry.name)) continue
      const path = prefix + entry.name
      if (entry.kind === 'directory') {
        await walk(await folder.directory(entry.name), `${path}/`)
        continue
      }
      if (files.size >= LIMITS.count) throw new Error(`more than ${LIMITS.count} files`)
      const bytes = await readSized(
        folder,
        entry,
        path,
        Math.min(LIMITS.entry, LIMITS.total - total),
      )
      total += bytes.length
      files.set(path, bytes)
    }
  }
  await walk(dir, '')
  return files
}

/**
 * An audio project's folder (docs/format/gladaudio.md, The package): only what GladOffice
 * owns, `mimetype`, `project.json` and the sounds under `media/` that `project.json` names,
 * each held to the limits by its listed size before it is read. Every other file (a note, a
 * sound a save cut short left behind) is never read.
 */
async function readAudioFolder(dir: PackageDirectory): Promise<PackageFiles> {
  const L = AUDIO_PACKAGE_LIMITS
  const files: PackageFiles = new Map()
  const top = await dir.list()
  const at = (name: string, kind: 'file' | 'directory') =>
    top.find((e) => e.name === name && e.kind === kind)
  let total = 0
  const take = async (
    folder: PackageDirectory,
    entry: { name: string; size?: number },
    path: string,
    max: number,
  ) => {
    const bytes = await readSized(folder, entry, path, Math.min(max, L.totalBytes - total))
    total += bytes.length
    files.set(path, bytes)
  }
  const mimetype = at('mimetype', 'file')
  if (mimetype) await take(dir, mimetype, 'mimetype', L.mimetypeBytes)
  const json = at('project.json', 'file')
  if (json) await take(dir, json, 'project.json', L.jsonBytes)
  const wanted = referencedMedia(files.get('project.json'))
  if (!wanted.size || !at('media', 'directory')) return files
  const media = await dir.directory('media')
  for (const entry of await media.list()) {
    const path = `media/${entry.name}`
    if (entry.kind !== 'file' || !wanted.has(path)) continue
    if (files.size >= L.entries) throw new Error(`more than ${L.entries} files`)
    await take(media, entry, path, L.entryBytes)
  }
  return files
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, index) => value === b[index])

/** the entries a package writes as text, which a checkout or an editor may give CRLF line ends */
const TEXT_ENTRY = /\.(?:gdt|gst|json|txt|xml|rels|tsv)$|^mimetype$/

/** a file whose every line ends CRLF (and that has a line end) */
function isCrlf(bytes: Uint8Array): boolean {
  let lines = 0
  for (let at = 0; at < bytes.length; at++)
    if (bytes[at] === 10) {
      if (bytes[at - 1] !== 13) return false
      lines++
    }
  return lines > 0
}

/**
 * What to write over the file `old` holds, or undefined when nothing: the packages write LF,
 * and a checkout (`core.autocrlf`, `text eol=crlf`) may have given a text file CRLF line ends.
 * A text file whose only difference is its line ends is not written again, and one that
 * changes keeps its CRLF, so a save shows the lines it changed and not every line.
 */
export function keepLineEnds(
  name: string,
  old: Uint8Array,
  bytes: Uint8Array,
): Uint8Array | undefined {
  if (sameBytes(old, bytes)) return undefined
  if (!TEXT_ENTRY.test(name) || !isCrlf(old)) return bytes
  const out: number[] = []
  for (let at = 0; at < bytes.length; at++) {
    if (bytes[at] === 10 && bytes[at - 1] !== 13) out.push(13)
    out.push(bytes[at]!)
  }
  const crlf = Uint8Array.from(out)
  return sameBytes(old, crlf) ? undefined : crlf
}

/**
 * Write the entries into the folder: only those whose bytes differ from what is there; then
 * remove the files (and the folders left empty) that are not entries, never a dot-file,
 * dot-folder or system file; an audio project's only through `writeAudioFolder`.
 * Returns the paths written and removed, and every entry as the folder holds it
 * now (its kept line ends included: what a git folder commits).
 */
export async function writePackageFolder(
  dir: PackageDirectory,
  files: PackageFiles,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  await assertSameKind(dir, files)
  if (packageMimetype(files) === GLADAUDIO_MIMETYPE) return writeAudioFolder(dir, files)
  const written: string[] = []
  const removed: string[] = []
  const entries: PackageFiles = new Map()
  const keep = new Set<string>()
  for (const path of files.keys()) {
    const parts = path.split('/')
    for (let at = 1; at < parts.length; at++) keep.add(`${parts.slice(0, at).join('/')}/`)
  }
  // what is no longer an entry goes only once every entry is written
  const removals: (() => Promise<void>)[] = []
  const walk = async (folder: PackageDirectory, prefix: string): Promise<boolean> => {
    const present = new Map((await folder.list()).map((entry) => [entry.name, entry.kind]))
    const own = [...files].filter(([path]) => {
      const rest = path.slice(prefix.length)
      return path.startsWith(prefix) && !rest.includes('/')
    })
    const subfolders = new Set(
      [...keep]
        .filter(
          (path) =>
            path !== prefix &&
            path.startsWith(prefix) &&
            !path.slice(prefix.length, -1).includes('/'),
        )
        .map((path) => path.slice(prefix.length, -1)),
    )
    let empty = own.length === 0
    // the subfolders first, then this folder's own entries: a package's manifest at the top
    // (project.json) is written after the files it names, so a save cut short leaves the
    // previous one whole
    for (const name of [...subfolders].sort()) {
      if (present.get(name) === 'file') {
        await folder.remove(name)
        present.delete(name)
      }
      await walk(await folder.directory(name, true), `${prefix}${name}/`)
      empty = false
    }
    for (const [path, bytes] of own) {
      const name = path.slice(prefix.length)
      if (present.get(name) === 'directory') {
        await folder.remove(name)
        present.delete(name)
      }
      const old = present.get(name) === 'file' ? await folder.read(name) : undefined
      const out = old ? keepLineEnds(name, old, bytes) : bytes
      // what the folder holds now, its kept line ends included
      entries.set(path, out ?? old!)
      if (!out) continue
      await folder.write(name, out)
      written.push(path)
    }
    let kept = false
    for (const [name, kind] of present) {
      if (isSkipped(name)) {
        kept = true
        continue
      }
      const path = prefix + name
      if (kind === 'file' ? files.has(path) : subfolders.has(name)) continue
      if (kind === 'directory') {
        // a folder the document no longer uses: its entries go, its dot-files stay
        const inner = await folder.directory(name)
        if (!(await walk(inner, `${path}/`))) {
          kept = true
          continue
        }
      }
      removals.push(async () => {
        await folder.remove(name)
        removed.push(path)
      })
    }
    return empty && !kept
  }
  await walk(dir, '')
  for (const remove of removals) await remove()
  return { written, removed, entries }
}

/**
 * Refuse to write `files` into a folder that holds a package of another kind: what one kind
 * of package removes as no longer its own is another kind's (an audio project's notes.txt).
 * The folder's own `mimetype` says its kind; a folder without one takes the package's.
 */
export async function assertSameKind(dir: PackageDirectory, files: PackageFiles): Promise<void> {
  const there = await folderMimetype(dir)
  if (there !== undefined && there !== packageMimetype(files))
    throw new PlatformError(
      `${dir.name} holds another kind of GladOffice document; choose another name.`,
      'other-kind',
      'Save file',
      { params: { name: dir.name } },
    )
}

/** a file's size: the listing's, or asked (a browser's listing gives none) */
const sizeOf = async (dir: PackageDirectory, entry: { name: string; size?: number }) =>
  entry.size ?? (await dir.size?.(entry.name))

const notOurs = (dir: PackageDirectory, name: string) =>
  new PlatformError(
    `${name} in ${dir.name} is not what an audio project keeps there; nothing was written.`,
    'not-a-package',
    'Save file',
    { params: { name: dir.name } },
  )

/**
 * An audio project into its folder (docs/format/gladaudio.md, The package): GladOffice owns
 * only `mimetype`, `project.json` and `media/<hash>.<ext>`, and writes, replaces and removes
 * nothing else, never a folder. The sounds first (one already there by its hash name is the
 * same sound, not read again), `project.json` last, so a save cut short leaves the previous
 * one whole; then the owned sounds the project no longer names go. Returns, as
 * `writePackageFolder`, the owned entries as the folder holds them now.
 */
export async function writeAudioFolder(
  dir: PackageDirectory,
  files: PackageFiles,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  const written: string[] = []
  const removed: string[] = []
  const entries: PackageFiles = new Map()
  const top = new Map((await dir.list()).map((e) => [e.name, e]))
  const sounds = [...files].filter(([path]) => AUDIO_MEDIA_PATH.test(path))
  if (top.get('media')?.kind === 'file') throw notOurs(dir, 'media')
  const hasMedia = sounds.length > 0 || top.get('media')?.kind === 'directory'
  const media = hasMedia ? await dir.directory('media', true) : undefined
  const there = new Map(media ? (await media.list()).map((e) => [e.name, e]) : [])
  for (const [path, bytes] of sounds) {
    const name = path.slice('media/'.length)
    const old = there.get(name)
    if (old?.kind === 'directory') throw notOurs(dir, path)
    entries.set(path, bytes)
    // one there by its hash name at the size it should be is the same sound; one a failed
    // write left short, or of a size not known, is written again
    if (old && (await sizeOf(media!, old)) === bytes.length) continue
    await media!.write(name, bytes)
    written.push(path)
  }
  // every sound written is there whole before project.json names it
  if (written.length) {
    const now = new Map((await media!.list()).map((e) => [e.name, e]))
    for (const path of written) {
      const entry = now.get(path.slice('media/'.length))
      if (!entry || (await sizeOf(media!, entry)) !== files.get(path)!.length)
        throw new PlatformError(
          `${path} in ${dir.name} was not written whole; project.json was not written.`,
          'io-error',
          'Save file',
          { params: { detail: `${path} was not written whole` } },
        )
    }
  }
  for (const name of ['mimetype', 'project.json']) {
    const bytes = files.get(name)
    if (!bytes) continue
    const old = top.get(name)
    if (old?.kind === 'directory') throw notOurs(dir, name)
    const before = old ? await dir.read(name, AUDIO_PACKAGE_LIMITS.jsonBytes) : undefined
    const out = before ? keepLineEnds(name, before, bytes) : bytes
    entries.set(name, out ?? before!)
    if (!out) continue
    await dir.write(name, out)
    written.push(name)
  }
  for (const [name, entry] of there) {
    const path = `media/${name}`
    if (entry.kind !== 'file' || !AUDIO_MEDIA_PATH.test(path) || files.has(path)) continue
    await media!.remove(name)
    removed.push(path)
  }
  return { written, removed, entries: sortedEntries(entries) }
}

/** entries a package keeps first, in this order and stored: `mimetype`, and the `.glad`
 * `kind`, which the shell reads without unzipping (docs/spec/editors/design.md) */
const LEADING = ['mimetype', 'kind']

/** the leading entries first, the other entries by name */
function sortedEntries(files: PackageFiles): PackageFiles {
  const names = [...files.keys()].filter((name) => !LEADING.includes(name)).sort()
  return new Map(
    [...LEADING.filter((name) => files.has(name)), ...names].map((name) => [
      name,
      files.get(name)!,
    ]),
  )
}

/** The ZIP form of the entries: `mimetype` (and `kind`) first and stored, the rest sorted,
 * fixed dates: the same entries give the same bytes. A `.gladaudio` stores every sound, WAV
 * included (docs/format/gladaudio.md, Media). */
export function packPackage(files: PackageFiles): Uint8Array {
  const zippable: Zippable = {}
  const allMedia = packageMimetype(files) === GLADAUDIO_MIMETYPE
  const stored = (name: string) =>
    LEADING.includes(name) || STORED.test(name) || (allMedia && name.startsWith('media/'))
  for (const [name, bytes] of sortedEntries(files))
    zippable[name] = [bytes, { level: stored(name) ? 0 : 6, mtime: MTIME }]
  return zipSync(zippable)
}

/**
 * The entries of a package's ZIP form, within the platform's limits (an audio project's own,
 * its stored sounds as views into `bytes`), folders left out.
 */
export function unpackPackage(bytes: Uint8Array): PackageFiles {
  // an audio project's by the one reader of its ZIP form, the views back in the package's order
  if (storedMimetype(bytes) === GLADAUDIO_MIMETYPE) return sortedEntries(unzipAudioPackage(bytes))
  const entries = unzipCapped(bytes, LIMITS)
  return new Map(Object.entries(entries).filter(([name]) => !name.endsWith('/')))
}

/** The media type a package's `mimetype` entry names, if any. */
export function packageMimetype(files: PackageFiles): string | undefined {
  const entry = files.get('mimetype')
  return entry ? new TextDecoder().decode(entry).trim() : undefined
}

/** The media type the folder's `mimetype` file names, if it has one. */
async function folderMimetype(dir: PackageDirectory): Promise<string | undefined> {
  const entry = (await dir.list()).find((e) => e.name === 'mimetype' && e.kind === 'file')
  if (!entry) return
  // a large file that happens to be named mimetype is refused from the listing, unread
  if ((entry.size ?? 0) > AUDIO_PACKAGE_LIMITS.mimetypeBytes) throw notAPackage(dir.name)
  return new TextDecoder()
    .decode(await dir.read('mimetype', AUDIO_PACKAGE_LIMITS.mimetypeBytes))
    .trim()
}

const notAPackage = (name: string) =>
  new PlatformError(`${name} is not a GladOffice document folder.`, 'not-a-package', 'Save file', {
    params: { name },
  })

/**
 * Where a folder save writes (docs/spec/gladdoc.md, Folder form): the picked folder when it
 * holds a package of this media type, or is empty and named like the file (`*.gladdoc`);
 * else a subfolder `name` in it, refused when that exists and is neither empty nor such a
 * package. A save never removes a file it did not write, nor writes over a newer audio
 * project (`assertWritableTarget`).
 */
export async function prepareSaveFolder(
  picked: PackageDirectory,
  name: string,
  mimetype: string,
): Promise<PackageDirectory> {
  const dir = await saveFolder(picked, name, mimetype)
  await assertWritableTarget({ kind: 'folder', name: dir.name, dir })
  return dir
}

async function saveFolder(
  picked: PackageDirectory,
  name: string,
  mimetype: string,
): Promise<PackageDirectory> {
  const extension = /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? ''
  const empty = async (dir: PackageDirectory) =>
    !(await dir.list()).some((entry) => !isDotName(entry.name))
  const ours = async (dir: PackageDirectory) => (await folderMimetype(dir)) === mimetype
  if (
    (await ours(picked)) ||
    (picked.name.toLowerCase().endsWith(extension) && (await empty(picked)))
  )
    return picked
  const existing = (await picked.list()).find((entry) => entry.name === name)
  if (existing?.kind === 'file') throw notAPackage(name)
  const dir = await picked.directory(name, true)
  if (existing && !(await empty(dir)) && !(await ours(dir))) throw notAPackage(name)
  return dir
}

/**
 * A folder dropped or picked to open: its entries when its `mimetype` names a package
 * GladOffice opens (`accept`), else the error the shell words.
 */
export async function openPackageFolder(
  dir: PackageDirectory,
  accept: readonly string[],
): Promise<PackageFiles> {
  const mimetype = await folderMimetype(dir)
  if (!mimetype || !accept.includes(mimetype)) throw notAPackage(dir.name)
  return readPackageFolder(dir)
}

/** The packages whose folder form opens (docs/spec/gladdoc.md, Folder form). */
const FOLDER_PACKAGES = [GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE, GLAD_MIMETYPE, GLADAUDIO_MIMETYPE]

/** A package folder's handle read as the package's ZIP bytes and media type (the platform). */
export async function readFolderHandle(
  handle: DirectoryHandleLike,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const files = await openPackageFolder(fsaDirectory(handle), FOLDER_PACKAGES)
  return { bytes: packPackage(files), mimeType: packageMimetype(files)! }
}

/** The package's ZIP bytes written into a folder's handle, only the changed entries. */
export async function writeFolderHandle(
  handle: DirectoryHandleLike,
  bytes: Uint8Array,
): Promise<PackageFiles> {
  const dir = fsaDirectory(handle)
  // the folder as it is now, which another program may have changed since it opened
  await assertWritableTarget({ kind: 'folder', name: dir.name, dir })
  return (await writePackageFolder(dir, unpackPackage(bytes))).entries
}

/** Where a folder Save As of `name` writes, in the folder the user picked (`prepareSaveFolder`). */
export async function saveFolderHandle(
  picked: DirectoryHandleLike,
  name: string,
  bytes: Uint8Array,
): Promise<DirectoryHandleLike> {
  const mimetype = packageMimetype(unpackPackage(bytes)) ?? ''
  return (await prepareSaveFolder(fsaDirectory(picked), name, mimetype)).handle!
}
