// SPDX-License-Identifier: Apache-2.0
/**
 * Package folders (docs/spec/gladdoc.md, Package folders): the entries of a ZIP package
 * whose first entry is a stored `mimetype` (`.gladdoc`, `.glad`) as the files of a folder,
 * and back. The editor never sees a folder: the platform packs one into the ZIP form when
 * it opens it and unpacks the bytes it saves. A save writes only the entries that changed
 * and removes the ones the document no longer has, never a dot-file or dot-folder (`.git`)
 * or a file the system leaves (`Thumbs.db`, `desktop.ini`); an audio project's save removes
 * only the sounds it wrote (docs/format/gladaudio.md, The package).
 */
import { inflateSync, unzipSync, zipSync, type Zippable } from 'fflate'
import { PlatformError } from './errors'
import { unzipCapped } from './unzip-capped'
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
  list(): Promise<{ name: string; kind: 'file' | 'directory' }[]>
  /** a file's bytes; refused, unread, when it is larger than `max` */
  read(name: string, max?: number): Promise<Uint8Array>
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
      const entries: { name: string; kind: 'file' | 'directory' }[] = []
      for await (const entry of handle.values())
        entries.push({ name: entry.name, kind: entry.kind })
      return entries
    },
    async read(name, max) {
      const file = await (await handle.getFileHandle(name)).getFile()
      if (max !== undefined && file.size > max) throw tooLarge(name, max)
      return new Uint8Array(await file.arrayBuffer())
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

/** an audio project's sound, as this version writes it (MEDIA_FILE of audio-core's tables) */
export const GLADAUDIO_MEDIA = /^media\/[0-9a-f]{16}\.(?:wav|flac|mp3|m4a|aac|ogg|opus|weba)$/
const MTIME = new Date(1980, 0, 1)
/** compressed already: stored, not deflated */
const STORED =
  /\.(?:png|jpe?g|gif|webp|avif|mp3|m4a|aac|ogg|opus|flac|weba|mp4|webm|mov|zip|woff2?)$/i
/** the limits a package is read within (docs/spec/quality.md, Malformed files) */
const LIMITS = { entry: 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }
/** an audio project's own (docs/format/gladaudio.md, Limits: `LIMITS` of audio-core) */
const AUDIO_LIMITS = { entry: 2 * 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }
const AUDIO_JSON_BYTES = 64 * 1024 ** 2

const tooLarge = (name: string, max: number) =>
  new Error(`${name} is larger than the ${max} bytes a document may hold`)

/**
 * Every file below the folder by its `/` path, dot-files, dot-folders and system files
 * skipped; each file's size held to the package's limits before it is read.
 */
export async function readPackageFolder(dir: PackageDirectory): Promise<PackageFiles> {
  const files: PackageFiles = new Map()
  const audio = (await folderMimetype(dir)) === GLADAUDIO_MIMETYPE
  const limits = audio ? AUDIO_LIMITS : LIMITS
  let total = 0
  const walk = async (folder: PackageDirectory, prefix: string) => {
    for (const entry of await folder.list()) {
      if (isSkipped(entry.name)) continue
      const path = prefix + entry.name
      if (entry.kind === 'directory') {
        await walk(await folder.directory(entry.name), `${path}/`)
        continue
      }
      if (files.size >= limits.count) throw new Error(`more than ${limits.count} files`)
      const max = audio && path === 'project.json' ? AUDIO_JSON_BYTES : limits.entry
      const bytes = await folder.read(entry.name, Math.min(max, limits.total - total))
      total += bytes.length
      files.set(path, bytes)
    }
  }
  await walk(dir, '')
  // a final newline a person or a checkout added to `mimetype` is not part of the entry
  const mimetype = packageMimetype(files)
  if (mimetype !== undefined) files.set('mimetype', new TextEncoder().encode(mimetype))
  return sortedEntries(files)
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
 * dot-folder or system file, and of an audio project only the sounds of the shape it writes.
 * Returns the paths written and removed, and every entry as the folder holds it
 * now (its kept line ends included: what a git folder commits).
 */
export async function writePackageFolder(
  dir: PackageDirectory,
  files: PackageFiles,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  const written: string[] = []
  const removed: string[] = []
  const entries: PackageFiles = new Map()
  const audio = packageMimetype(files) === GLADAUDIO_MIMETYPE
  const removable = (path: string) => !audio || GLADAUDIO_MEDIA.test(path)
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
      if (kind === 'file' && !removable(path)) {
        kept = true
        continue
      }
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
  const audio = storedMimetype(bytes) === GLADAUDIO_MIMETYPE
  const entries = audio
    ? unzipCapped(bytes, AUDIO_LIMITS, (name) => name.startsWith('media/'))
    : unzipCapped(bytes, LIMITS)
  // the views come after the inflated entries: back in the package's order
  if (audio)
    return sortedEntries(new Map(Object.entries(entries).filter(([name]) => !name.endsWith('/'))))
  return new Map(Object.entries(entries).filter(([name]) => !name.endsWith('/')))
}

/** The media type a package's `mimetype` entry names, if any. */
export function packageMimetype(files: PackageFiles): string | undefined {
  const entry = files.get('mimetype')
  return entry ? new TextDecoder().decode(entry).trim() : undefined
}

/** The media type the folder's `mimetype` file names, if it has one. */
async function folderMimetype(dir: PackageDirectory): Promise<string | undefined> {
  const entries = await dir.list()
  if (!entries.some((entry) => entry.name === 'mimetype' && entry.kind === 'file')) return
  return new TextDecoder().decode(await dir.read('mimetype', 4096)).trim()
}

const notAPackage = (name: string) =>
  new PlatformError(`${name} is not a GladOffice document folder.`, 'not-a-package', 'Save file', {
    params: { name },
  })

/** `project.json`'s schema and minor, or undefined when there is none or it is not JSON */
function versionOf(json: Uint8Array | undefined): [number, number] | undefined {
  if (!json) return undefined
  try {
    const { schema, minor = 0 } = JSON.parse(new TextDecoder().decode(json)) as {
      schema?: unknown
      minor?: unknown
    }
    return typeof schema === 'number' && typeof minor === 'number' ? [schema, minor] : undefined
  } catch {
    return undefined
  }
}

/**
 * Refuse to write an audio project over a folder holding one of a newer version: this version
 * would leave entries there its own reader refuses (docs/format/gladaudio.md, Versions).
 */
async function refuseNewer(dir: PackageDirectory, written: PackageFiles): Promise<void> {
  const listed = (await dir.list()).some((e) => e.name === 'project.json' && e.kind === 'file')
  const there = listed ? await dir.read('project.json', AUDIO_JSON_BYTES) : undefined
  refuseOver(dir.name, there, written.get('project.json'))
}

/** the refusal when the project `there` is of a newer version than the one `mine` writes */
function refuseOver(
  name: string,
  there: Uint8Array | undefined,
  mine: Uint8Array | undefined,
  file = false,
) {
  const [old, own] = [versionOf(there), versionOf(mine)]
  if (!old || !own) return
  if (old[0] > own[0] || (old[0] === own[0] && old[1] > own[1]))
    throw new PlatformError(
      `${name} was made by a newer GladOffice; save it ${file ? 'under another name' : 'in another folder'}.`,
      file ? 'newer-file' : 'newer-package',
      'Save file',
      { params: { name } },
    )
}

/**
 * Refuse to write an audio project's ZIP over a file holding one of a newer version (a Save
 * As onto the file it was opened from), as over a folder: only the existing file's
 * `project.json` is read, found by its central directory. A file that cannot be read back
 * (a new one, a document provider's) is written.
 */
export async function refuseNewerFile(
  handle: { getFile(): Promise<Blob> },
  bytes: Uint8Array,
): Promise<void> {
  let file: Blob
  try {
    file = await handle.getFile()
  } catch {
    return
  }
  const head = new Uint8Array(await file.slice(0, 128).arrayBuffer())
  if (storedMimetype(head) !== GLADAUDIO_MIMETYPE) return
  // the project this version wrote: its own bytes, read for its version alone
  const mine = unzipSync(bytes, { filter: (entry) => entry.name === 'project.json' })[
    'project.json'
  ]
  const there = await zipEntryOf(file, 'project.json', AUDIO_JSON_BYTES)
  refuseOver(handleName(handle), there, mine, true)
}

const handleName = (handle: object) => (handle as { name?: string }).name ?? ''

/**
 * A ZIP's entry `name`, read from `file` by its central directory without reading the rest;
 * undefined when it is not there, declares more than `max` bytes, or the ZIP is not a plain one.
 */
async function zipEntryOf(file: Blob, name: string, max: number): Promise<Uint8Array | undefined> {
  const at = async (from: number, to: number) =>
    new Uint8Array(await file.slice(from, to).arrayBuffer())
  const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    const tail = await at(Math.max(0, file.size - 22 - 0xffff), file.size)
    const t = view(tail)
    let eocd = -1
    for (let i = tail.length - 22; i >= 0 && eocd < 0; i--)
      if (t.getUint32(i, true) === 0x06054b50) eocd = i
    if (eocd < 0) return undefined
    const size = t.getUint32(eocd + 12, true)
    const offset = t.getUint32(eocd + 16, true)
    if (offset + size > file.size || size > 16 << 20) return undefined
    const dir = await at(offset, offset + size)
    const d = view(dir)
    for (let i = 0; i + 46 <= dir.length;) {
      if (d.getUint32(i, true) !== 0x02014b50) return undefined
      const nameLength = d.getUint16(i + 28, true)
      if (new TextDecoder().decode(dir.subarray(i + 46, i + 46 + nameLength)) === name) {
        const method = d.getUint16(i + 10, true)
        const csize = d.getUint32(i + 20, true)
        const usize = d.getUint32(i + 24, true)
        if (usize > max || (method !== 0 && method !== 8)) return undefined
        const local = d.getUint32(i + 42, true)
        const head = view(await at(local, local + 30))
        if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) return undefined
        const start = local + 30 + head.getUint16(26, true) + head.getUint16(28, true)
        const data = await at(start, start + csize)
        return method === 0 ? data : inflateSync(data, { out: new Uint8Array(usize) })
      }
      i += 46 + nameLength + d.getUint16(i + 30, true) + d.getUint16(i + 32, true)
    }
  } catch {
    return undefined
  }
  return undefined
}

/**
 * Where a folder save writes (docs/spec/gladdoc.md, Folder form): the picked folder when it
 * holds a package of this media type, or is empty and named like the file (`*.gladdoc`);
 * else a subfolder `name` in it, refused when that exists and is neither empty nor such a
 * package. A save never removes a file it did not write. An audio project (`written`, its
 * entries) is refused over a folder holding one of a newer version.
 */
export async function prepareSaveFolder(
  picked: PackageDirectory,
  name: string,
  mimetype: string,
  written?: PackageFiles,
): Promise<PackageDirectory> {
  const dir = await saveFolder(picked, name, mimetype)
  if (written && mimetype === GLADAUDIO_MIMETYPE) await refuseNewer(dir, written)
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
  return (await writePackageFolder(fsaDirectory(handle), unpackPackage(bytes))).entries
}

/** Where a folder Save As of `name` writes, in the folder the user picked (`prepareSaveFolder`). */
export async function saveFolderHandle(
  picked: DirectoryHandleLike,
  name: string,
  bytes: Uint8Array,
): Promise<DirectoryHandleLike> {
  const files = unpackPackage(bytes)
  const mimetype = packageMimetype(files) ?? ''
  return (await prepareSaveFolder(fsaDirectory(picked), name, mimetype, files)).handle!
}
