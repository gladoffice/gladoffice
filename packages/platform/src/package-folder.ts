// SPDX-License-Identifier: Apache-2.0
/**
 * Package folders (docs/spec/gladdoc.md, Package folders): the entries of a ZIP package
 * whose first entry is a stored `mimetype` (`.gladdoc`, `.glad`) as the files of a folder,
 * and back. The editor never sees a folder: the platform packs one into the ZIP form when
 * it opens it and unpacks the bytes it saves. A save writes the entries that changed in
 * place, never moving anything, and removes only what the folder's previous manifest lists,
 * one file at a time, then the folders left empty; never a dot-entry (`.git`), a link, or
 * anything that came into the folder after the listing.
 */
import { zipSync, type Zippable } from 'fflate'
import { PlatformError } from './errors'
import { unzipCapped } from './unzip-capped'
import type { DirectoryHandleLike } from './directory-handle'
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from './zip-head'

/** A package's entries by their `/` path, `mimetype` first. */
export type PackageFiles = Map<string, Uint8Array>

/**
 * A folder's entry. `other` is one the package code never reads, writes or removes: a link,
 * a device, or (desktop) a name that is not UTF-8, by its lossy name. `size`: a file's bytes,
 * when the listing knows them without reading the file.
 */
export interface PackageEntry {
  name: string
  kind: 'file' | 'directory' | 'other'
  size?: number
}

/** A folder, as small as reading and writing a package needs. */
export interface PackageDirectory {
  readonly name: string
  /** the File System Access (or desktop) handle behind it, kept for the next save */
  readonly handle?: DirectoryHandleLike
  /** refused past `limit` entries while it is read: a package folder is listed with one */
  list(limit?: number): Promise<PackageEntry[]>
  /** a file's bytes without reading them (a browser's `File` is read only when asked) */
  size?(name: string): Promise<number>
  /** a file's bytes, refused past `max` on the file as opened */
  read(name: string, max?: number): Promise<Uint8Array>
  write(name: string, bytes: Uint8Array): Promise<void>
  /** the entry looked at again and removed only when it is still of `kind`: a regular file,
   * or a folder only when it is empty; never recursive, anything else is left as it is */
  remove(name: string, kind: 'file' | 'directory'): Promise<void>
  directory(name: string, create?: boolean): Promise<PackageDirectory>
}

export { isDirectoryHandle, type DirectoryHandleLike } from './directory-handle'

/** A File System Access directory handle (or the desktop app's) as a package directory. */
export function fsaDirectory(handle: DirectoryHandleLike): PackageDirectory {
  return {
    name: handle.name,
    handle,
    async list(limit) {
      // the desktop app counts and refuses natively, its links and odd names listed as `other`
      if (handle.listUpTo) return handle.listUpTo(limit)
      const entries: PackageEntry[] = []
      for await (const entry of handle.values()) {
        if (limit !== undefined && entries.length >= limit) throw tooLarge(handle.name)
        // the desktop app's listing gives each file's size; a browser's handle does not
        const { size } = entry as { size?: unknown }
        entries.push({
          name: entry.name,
          kind: entry.kind,
          ...(typeof size === 'number' ? { size } : {}),
        })
      }
      return entries
    },
    async size(name) {
      return (await (await handle.getFileHandle(name)).getFile()).size
    },
    async read(name, max) {
      // the desktop app reads at most `max + 1` bytes of the file it opens
      if (handle.readUpTo) return handle.readUpTo(name, max)
      const file = await (await handle.getFileHandle(name)).getFile()
      // the opened file's size, never one listed before it
      if (max !== undefined && file.size > max) throw tooLarge(name)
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
    async remove(name, kind) {
      // the desktop app looks at the entry again natively, a link never followed
      if (handle.removeKind) return handle.removeKind(name, kind)
      // a browser: the entry must still open as that kind
      const still = await (
        kind === 'file' ? handle.getFileHandle(name) : handle.getDirectoryHandle(name)
      )
        .then(() => true)
        .catch(() => false)
      if (!still) return
      try {
        await handle.removeEntry(name)
      } catch (error) {
        // a folder that is not empty is left as it is: never recursive
        if ((error as { name?: unknown } | null)?.name === 'InvalidModificationError') return
        throw error
      }
    },
    async directory(name, create = false) {
      return fsaDirectory(await handle.getDirectoryHandle(name, { create }))
    },
  }
}

const isDotName = (name: string) => name.startsWith('.')
const MTIME = new Date(1980, 0, 1)
/** compressed already: stored, not deflated */
const STORED =
  /\.(?:png|jpe?g|gif|webp|avif|mp3|m4a|aac|ogg|opus|flac|weba|mp4|webm|mov|zip|woff2?)$/i
/** the limits a package is read within (docs/spec/quality.md, Malformed files) */
const LIMITS = { entry: 1024 ** 3, total: 2 * 1024 ** 3, count: 20_000 }
/** a package folder's listing limit: room for the dot-files beside a full package */
const LISTED = LIMITS.count + 64
/** the longest name part and path a save writes, in UTF-8 bytes */
const NAME_BYTES = 255
const PATH_BYTES = 1024

const tooLarge = (path: string) =>
  new PlatformError(
    `${path} makes the document folder larger than a package may be.`,
    'io-error',
    'Open file',
    {
      params: {
        detail: `${path}: over ${LIMITS.count} files, ${LIMITS.entry} bytes a file or ${LIMITS.total} bytes in all`,
      },
    },
  )

/**
 * Every file below the folder by its `/` path, dot-files and dot-folders skipped, within the
 * limits its ZIP form is read within: each file's size is checked before it is read, and the
 * read itself stops at the limit.
 */
export async function readPackageFolder(dir: PackageDirectory): Promise<PackageFiles> {
  const files: PackageFiles = new Map()
  let total = 0
  // folders count too: an empty one costs a listing
  let seen = 0
  const fits = (size: number) =>
    size <= LIMITS.entry && total + size <= LIMITS.total && files.size < LIMITS.count
  const walk = async (folder: PackageDirectory, prefix: string) => {
    for (const entry of await folder.list(LISTED)) {
      if (isDotName(entry.name)) continue
      const path = prefix + entry.name
      if (++seen > LIMITS.count) throw tooLarge(path)
      // a link or an odd name is no entry of the package: never followed or read
      if (entry.kind === 'other') continue
      if (entry.kind === 'directory') {
        await walk(await folder.directory(entry.name), `${path}/`)
        continue
      }
      if (!fits(entry.size ?? (await folder.size?.(entry.name)) ?? 0)) throw tooLarge(path)
      const bytes = await folder.read(entry.name, Math.min(LIMITS.entry, LIMITS.total - total))
      if (!fits(bytes.length)) throw tooLarge(path)
      total += bytes.length
      files.set(path, bytes)
    }
  }
  await walk(dir, '')
  return sortedEntries(files)
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, index) => value === b[index])

/** the entries a package writes as text, which a checkout or an editor may give CRLF line ends */
const TEXT_ENTRY = /\.(?:gdt|gst|json|txt|xml|rels|tsv)$|^mimetype$/

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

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
 * The bytes with every lone LF made CRLF, in one buffer of its final size, refused past `max`
 * before that buffer is made; bytes without a lone LF are returned as they are.
 */
function toCrlf(bytes: Uint8Array, max = Infinity, path = ''): Uint8Array {
  let lone = 0
  for (let at = 0; at < bytes.length; at++)
    if (bytes[at] === 10 && bytes[at - 1] !== 13 && bytes.length + ++lone > max)
      throw tooLarge(path)
  if (!lone) return bytes
  const out = new Uint8Array(bytes.length + lone)
  let to = 0
  for (let at = 0; at < bytes.length; at++) {
    if (bytes[at] === 10 && bytes[at - 1] !== 13) out[to++] = 13
    out[to++] = bytes[at]!
  }
  return out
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
  max = Infinity,
): Uint8Array | undefined {
  if (sameBytes(old, bytes)) return undefined
  if (!TEXT_ENTRY.test(name) || !isCrlf(old)) return bytes
  const crlf = toCrlf(bytes, max, name)
  return sameBytes(old, crlf) ? undefined : crlf
}

/** The text entries with CRLF line ends: what a later save of the same folder writes CRLF. */
export function crlfEntries(files: PackageFiles): Set<string> {
  return new Set(
    [...files]
      .filter(([path, bytes]) => TEXT_ENTRY.test(baseName(path)) && isCrlf(bytes))
      .map(([path]) => path),
  )
}

/**
 * Write the entries into the folder (docs/spec/gladdoc.md, Package folders): plan, then
 * write. The plan lists the folder once, checks the entries and the folder as it will be,
 * and works out every write and removal; a save it refuses has written and removed nothing,
 * and nothing is ever moved. After every write, GladOffice removes only what the folder's
 * previous manifest lists, each file looked at again as it goes, then the folders left
 * empty. `lineEnds`: the text entries read or
 * written with CRLF line ends, kept so; without it a text file there is read again to tell.
 * Returns the paths written and removed, and every entry as the folder holds it now (its line
 * ends included: what a git folder commits).
 */
export async function writePackageFolder(
  dir: PackageDirectory,
  files: PackageFiles,
  lineEnds?: ReadonlySet<string>,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  return carryOut(dir, await planWrite(dir, files, lineEnds))
}

/** A destination entry as the save's own listing found it, `name` as the folder spells it. */
interface Found {
  name: string
  kind: 'file' | 'directory' | 'other'
  size?: number
  /** a folder's entries by their case-folded name */
  children?: Map<string, Found>
  /** a folder's dot-entries: counted and kept, never entered */
  dots?: number
  /** a file this save writes, or a folder it makes */
  planned?: boolean
}

interface Plan {
  writes: { path: string; bytes: Uint8Array }[]
  /** the owned files the document no longer has, by the paths the folder spells */
  removals: string[]
  /** the folders that held them, deepest first: removed when they are left empty */
  emptied: string[]
  entries: PackageFiles
}

/**
 * A name as every volume may compare it, in the platform and the CLI alike: Unicode NFC (a
 * normalisation-insensitive volume), then lower case (a case-insensitive one).
 */
const fold = (name: string) => name.normalize('NFC').toLowerCase()

/** What a save could only make by moving an entry or changing its kind: refused. */
const notInPlace = (path: string) =>
  new PlatformError(
    `The document cannot be saved into this folder as it is: ${path} is in the way. Save it under another name.`,
    'io-error',
    'Save file',
    { params: { detail: `${path}: save under another name` } },
  )

/** What each package's reader reads, by its media type (docs/spec/gladdoc.md, Ownership). */
const OWNED: Record<string, RegExp> = {
  [GLADDOC_MIMETYPE]:
    /^(?:mimetype|document\.json|rels\.txt|raw\/[0-9a-f]{16}\.xml)$|^(?:parts|media)\//,
  [GLADSHEET_MIMETYPE]:
    /^(?:mimetype|workbook\.json|names\.txt|media\.txt|sheets\/[a-km-z2-9]{6}\.gst|styles\/[0-9a-f]{6,64}\.txt|cache\/[a-km-z2-9]{6}\.tsv)$|^(?:marks|parts|media)\//,
  [GLAD_MIMETYPE]:
    /^(?:mimetype|kind|document\.json|pages\/[^/]+\.json|media\/[0-9a-f]{16}\.[a-z0-9]{1,10})$/,
}

/** The entries a package's manifest makes GladOffice's: what its reader reads. */
function ownedBy(mimetype: string, manifest: object): (path: string) => boolean {
  const own = OWNED[mimetype]
  if (!own) return () => false
  // a .gladdoc's parts: each its file, the .gdt files of its folder, the .xml of its entities
  const listed = mimetype === GLADDOC_MIMETYPE ? (manifest as { parts?: unknown }).parts : []
  const parts = (Array.isArray(listed) ? listed : []).filter(
    (part): part is { file?: unknown; dir?: unknown; entities?: unknown } =>
      typeof part === 'object' && part !== null,
  )
  const below = (folder: unknown, path: string, ext: string) =>
    typeof folder === 'string' && path.startsWith(`${folder}/`) && path.endsWith(ext)
  return (path) =>
    own.test(path) ||
    parts.some(
      (part) =>
        part.file === path || below(part.dir, path, '.gdt') || below(part.entities, path, '.xml'),
    )
}

/**
 * What the folder's previous manifest owns: none unless its own `mimetype` names `mimetype`
 * and its manifest reads as a JSON object.
 */
async function previousOwner(
  dir: PackageDirectory,
  root: Found,
  mimetype: string | undefined,
): Promise<(path: string) => boolean> {
  const none = () => false
  const file = (name: string) => {
    const found = root.children!.get(fold(name))
    return found?.kind === 'file' && found.name === name
  }
  const manifest = mimetype === GLADSHEET_MIMETYPE ? 'workbook.json' : 'document.json'
  if (!mimetype || !file('mimetype') || !file(manifest)) return none
  const text = (name: string, max: number) =>
    dir.read(name, max).then((bytes) => new TextDecoder().decode(bytes))
  if ((await text('mimetype', MIMETYPE_MAX).catch(() => '')).trim() !== mimetype) return none
  try {
    const parsed: unknown = JSON.parse(await text(manifest, LIMITS.entry))
    return typeof parsed === 'object' && parsed !== null ? ownedBy(mimetype, parsed) : none
  } catch {
    return none
  }
}

/** the manifests a package's reader starts from: written after every file they name */
const MANIFESTS = ['document.json', 'workbook.json']

/** `mimetype` first, the manifests last, the rest by name */
function writeOrder(files: PackageFiles): string[] {
  const rank = (path: string) => (path === 'mimetype' ? 0 : MANIFESTS.includes(path) ? 2 : 1)
  return [...files.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
}

/** The folder listed once, within the package limits, dot-entries counted and not entered. */
async function survey(
  folder: PackageDirectory,
  prefix: string,
  left: { count: number },
): Promise<Found> {
  const node: Found = { name: folder.name, kind: 'directory', children: new Map(), dots: 0 }
  for (const entry of await folder.list(LISTED)) {
    if (isDotName(entry.name)) {
      node.dots!++
      continue
    }
    const path = prefix + entry.name
    if (--left.count < 0) throw tooLarge(path)
    // two names one volume may take for the same: no save there is the same on every volume
    if (node.children!.has(fold(entry.name))) throw notInPlace(path)
    let child: Found
    if (entry.kind === 'directory') {
      child = await survey(await folder.directory(entry.name), `${path}/`, left)
      child.name = entry.name
    } else {
      child = { name: entry.name, kind: entry.kind }
      if (entry.size !== undefined) child.size = entry.size
    }
    node.children!.set(fold(entry.name), child)
  }
  return node
}

async function planWrite(
  dir: PackageDirectory,
  files: PackageFiles,
  lineEnds: ReadonlySet<string> | undefined,
): Promise<Plan> {
  // the entries: names inside the folder, none twice in another case, none both a file and
  // a folder of others
  const keys = new Map<string, string>()
  const folders = new Map<string, string>()
  for (const path of files.keys()) {
    if (!safeEntry(path) || keys.has(fold(path))) throw unsafe(path)
    keys.set(fold(path), path)
  }
  for (const path of files.keys())
    for (let at = path.indexOf('/'); at > 0; at = path.indexOf('/', at + 1)) {
      const folder = path.slice(0, at)
      const known = folders.get(fold(folder))
      if (known !== undefined && known !== folder) throw unsafe(path)
      folders.set(fold(folder), folder)
    }
  for (const [key, path] of keys) if (folders.has(key)) throw unsafe(path)
  // the folder as it is, listed once, and what its previous manifest owns
  const root = await survey(dir, '', { count: LISTED })
  const owns = await previousOwner(dir, root, packageMimetype(files))
  const opened = new Map<string, PackageDirectory>([['', dir]])
  const existing = async (prefix: string): Promise<PackageDirectory> => {
    const known = opened.get(prefix)
    if (known) return known
    const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    const found = await (await existing(parent)).directory(prefix.slice(parent.length, -1))
    opened.set(prefix, found)
    return found
  }
  const plan: Plan = { writes: [], removals: [], emptied: [], entries: new Map() }
  let total = 0
  for (const path of writeOrder(files)) {
    const bytes = files.get(path)!
    const parts = path.split('/')
    const name = parts.pop()!
    let node = root
    let actual = ''
    for (const part of parts) {
      let next = node.children!.get(fold(part))
      // a file or a link where a folder goes, or a folder spelled otherwise: never moved
      if (next && (next.kind !== 'directory' || next.name !== part))
        throw notInPlace(actual + next.name)
      if (!next) {
        next = { name: part, kind: 'directory', children: new Map(), dots: 0, planned: true }
        node.children!.set(fold(part), next)
      }
      node = next
      actual += `${part}/`
    }
    const found = node.children!.get(fold(name))
    // a folder or a link where a file goes, or a file spelled otherwise: never moved
    if (found && (found.kind !== 'file' || found.name !== name))
      throw notInPlace(actual + found.name)
    // line ends as the folder was read (`lineEnds`), never found by reading the old file
    const text = TEXT_ENTRY.test(name)
    let out = text && lineEnds?.has(path) ? toCrlf(bytes, LIMITS.entry, path) : bytes
    let same = false
    if (found) {
      const folder = await existing(actual)
      if (!lineEnds && text) {
        // a folder whose read was not recorded: its text file read again, within the limit
        const old = await folder.read(found.name, LIMITS.entry)
        const kept = keepLineEnds(name, old, bytes, LIMITS.entry)
        same = kept === undefined
        out = kept ?? old
      } else {
        // compared only at the same size, and read no further than it: a huge file the save
        // replaces is never read
        const size = found.size ?? (await folder.size?.(found.name))
        if (size === undefined || size === out.length) {
          const old = await folder.read(found.name, out.length).catch(() => undefined)
          same = old !== undefined && sameBytes(old, out)
        }
      }
      // a file the previous manifest does not list is never written over
      if (!same && !owns(path)) throw notInPlace(path)
    }
    total += out.length
    if (out.length > LIMITS.entry || total > LIMITS.total) throw tooLarge(path)
    node.children!.set(fold(name), { name, kind: 'file', planned: true })
    plan.entries.set(path, out)
    if (!same) plan.writes.push({ path, bytes: out })
  }
  // the owned files the document no longer has, then the folders that held only such files;
  // says whether anything stays in `node`
  const sweep = (node: Found, actual: string, key: string): boolean => {
    let stays = (node.dots ?? 0) > 0
    for (const [childKey, child] of node.children!) {
      const path = actual + child.name
      if (child.kind === 'file' && !child.planned && owns(path)) {
        plan.removals.push(path)
        node.children!.delete(childKey)
        continue
      }
      if (child.kind === 'directory' && !child.planned) {
        const before = plan.removals.length
        const kept = sweep(child, `${path}/`, `${key}${childKey}/`)
        if (!kept && plan.removals.length > before && !folders.has(key + childKey)) {
          plan.emptied.push(path)
          node.children!.delete(childKey)
          continue
        }
      }
      stays = true
    }
    return stays
  }
  sweep(root, '', '')
  // the folder as it will be must open again: every folder within its listing limit, its
  // dot-entries counted, and the visible entries within the package's
  let visible = 0
  const count = (node: Found, path: string) => {
    if (node.children!.size + (node.dots ?? 0) > LISTED) throw tooLarge(path || dir.name)
    for (const child of node.children!.values()) {
      visible++
      if (child.kind === 'directory') count(child, `${path}${child.name}/`)
    }
  }
  count(root, '')
  if (visible > LIMITS.count) throw tooLarge(dir.name)
  return plan
}

/** Carry the plan out: the writes in order, then, only once every write has succeeded, the
 * owned files, each looked at again as it goes, then the folders left empty. */
async function carryOut(
  dir: PackageDirectory,
  plan: Plan,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  const folders = new Map<string, PackageDirectory>([['', dir]])
  const folderAt = async (prefix: string, create: boolean): Promise<PackageDirectory> => {
    const known = folders.get(prefix)
    if (known) return known
    const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    const folder = await folderAt(parent, create)
    const found = await folder.directory(prefix.slice(parent.length, -1), create)
    folders.set(prefix, found)
    return found
  }
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
  const written: string[] = []
  for (const write of plan.writes) {
    await (await folderAt(parentOf(write.path), true)).write(baseName(write.path), write.bytes)
    written.push(write.path)
  }
  // a folder gone meanwhile has nothing left to remove
  const remove = async (path: string, kind: 'file' | 'directory') => {
    const folder = await folderAt(parentOf(path), false).catch(() => undefined)
    await folder?.remove(baseName(path), kind)
  }
  for (const path of plan.removals) await remove(path, 'file')
  for (const path of plan.emptied) await remove(path, 'directory')
  return { written, removed: [...plan.removals, ...plan.emptied], entries: plan.entries }
}

const utf8Length = (text: string) => new TextEncoder().encode(text).length

/** A package entry's path: `/`-separated names, none empty, `.`, `..` or a dot-name, none
 * with `\` or `:` (a Windows drive or stream), none longer than a volume holds. */
const safeEntry = (path: string) =>
  !/[\\:]/.test(path) &&
  utf8Length(path) <= PATH_BYTES &&
  path.split('/').every((name) => name !== '' && !isDotName(name) && utf8Length(name) <= NAME_BYTES)

const unsafe = (path: string) =>
  new PlatformError(
    `The document cannot be saved as a folder: ${path || 'an entry without a name'} cannot be written there.`,
    'io-error',
    'Save file',
    { params: { detail: `${path}: not a file name inside the document folder` } },
  )

/** entries a package keeps first, in this order and stored: `mimetype`, and the `.glad`
 * `kind`, which the shell reads without unzipping (docs/spec/editors/design.md) */
const LEADING = ['mimetype', 'kind']

/**
 * The leading entries first, the other entries by name; a final newline a person or a
 * checkout added to `mimetype` (a folder's file, or a git version's) is not part of the entry.
 */
function sortedEntries(files: PackageFiles): PackageFiles {
  const names = [...files.keys()].filter((name) => !LEADING.includes(name)).sort()
  const mimetype = packageMimetype(files)
  return new Map(
    [...LEADING.filter((name) => files.has(name)), ...names].map((name) => [
      name,
      name === 'mimetype' ? new TextEncoder().encode(mimetype) : files.get(name)!,
    ]),
  )
}

/** The ZIP form of the entries: `mimetype` (and `kind`) first and stored, the rest sorted,
 * fixed dates: the same entries give the same bytes. */
export function packPackage(files: PackageFiles): Uint8Array {
  const zippable: Zippable = {}
  for (const [name, bytes] of sortedEntries(files))
    zippable[name] = [
      bytes,
      { level: LEADING.includes(name) || STORED.test(name) ? 0 : 6, mtime: MTIME },
    ]
  return zipSync(zippable)
}

/** The entries of a package's ZIP form, within the platform's limits, folders left out. */
export function unpackPackage(bytes: Uint8Array): PackageFiles {
  const entries = unzipCapped(bytes, LIMITS)
  return new Map(Object.entries(entries).filter(([name]) => !name.endsWith('/')))
}

/** The media type a package's `mimetype` entry names, if any. */
export function packageMimetype(files: PackageFiles): string | undefined {
  const entry = files.get('mimetype')
  return entry ? new TextDecoder().decode(entry).trim() : undefined
}

/** The media type the folder's `mimetype` file names, if it has one. */
async function folderMimetype(
  dir: PackageDirectory,
  listed?: PackageEntry[],
): Promise<string | undefined> {
  const entries = listed ?? (await dir.list(LISTED))
  const entry = entries.find((e) => e.name === 'mimetype' && e.kind === 'file')
  if (!entry) return
  // a media type is a short line: a larger file is no package's, and is never read
  if ((entry.size ?? (await dir.size?.('mimetype')) ?? 0) > MIMETYPE_MAX) return
  return new TextDecoder().decode(await dir.read('mimetype', MIMETYPE_MAX)).trim()
}

const MIMETYPE_MAX = 256

const notAPackage = (name: string) =>
  new PlatformError(`${name} is not a GladOffice document folder.`, 'not-a-package', 'Save file', {
    params: { name },
  })

/**
 * Where a folder save writes (docs/spec/gladdoc.md, Folder form): the picked folder when it
 * holds a package of this media type, or is empty and named like the file (`*.gladdoc`);
 * else a subfolder `name` in it, refused when one of that name in any letter case exists and
 * is neither empty nor such a package. A save never removes a file it did not write.
 */
export async function prepareSaveFolder(
  picked: PackageDirectory,
  name: string,
  mimetype: string,
): Promise<PackageDirectory> {
  const extension = /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? ''
  const empty = (listed: PackageEntry[]) => !listed.some((entry) => !isDotName(entry.name))
  // the folder picked is the user's, not a package: listed once, without the package limit
  const listed = await picked.list()
  if (
    (await folderMimetype(picked, listed)) === mimetype ||
    (picked.name.toLowerCase().endsWith(extension) && empty(listed))
  )
    return picked
  // the folder spelled exactly so; else a case-insensitive volume opens `report.gladdoc` for
  // `Report.gladdoc`: the one folded match, and several with none exact are refused
  const folded = listed.filter((entry) => fold(entry.name) === fold(name))
  const exact = folded.find((entry) => entry.name === name)
  if (!exact && folded.length > 1) throw notAPackage(name)
  const existing = exact ?? folded[0]
  if (existing && existing.kind !== 'directory') throw notAPackage(name)
  const dir = await picked.directory(existing?.name ?? name, !existing)
  // listed again, even when made just now: a sync client may have filled it meanwhile
  const inside = await dir.list(LISTED)
  if (!empty(inside) && (await folderMimetype(dir, inside)) !== mimetype) throw notAPackage(name)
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
const FOLDER_PACKAGES = [GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE, GLAD_MIMETYPE]

/** The CRLF text entries of each folder handle as it was last read or written. */
const lineEndsRead = new WeakMap<object, Set<string>>()

/** A package folder's handle read as the package's ZIP bytes and media type (the platform). */
export async function readFolderHandle(
  handle: DirectoryHandleLike,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const files = await openPackageFolder(fsaDirectory(handle), FOLDER_PACKAGES)
  lineEndsRead.set(handle, crlfEntries(files))
  return { bytes: packPackage(files), mimeType: packageMimetype(files)! }
}

/** The package's ZIP bytes written into a folder's handle, only the changed entries, each
 * text entry with the line ends the folder was read with. */
export async function writeFolderHandle(
  handle: DirectoryHandleLike,
  bytes: Uint8Array,
): Promise<PackageFiles> {
  const { entries } = await writePackageFolder(
    fsaDirectory(handle),
    unpackPackage(bytes),
    lineEndsRead.get(handle),
  )
  lineEndsRead.set(handle, crlfEntries(entries))
  return entries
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
