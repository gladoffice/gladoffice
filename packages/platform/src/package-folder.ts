// SPDX-License-Identifier: Apache-2.0
/**
 * Package folders (docs/spec/gladdoc.md, Package folders): the entries of a ZIP package
 * whose first entry is a stored `mimetype` (`.gladdoc`, `.glad`) as the files of a folder,
 * and back. The editor never sees a folder: the platform packs one into the ZIP form when
 * it opens it and unpacks the bytes it saves. A save writes the entries that changed and
 * removes only what it owns: the files its own listing found as the package, one at a time,
 * and a folder only when it is left empty; never a dot-entry (`.git`), a link, or anything
 * that came into the folder after the listing.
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
  /** a file, or a folder only when it is empty: never recursive, a folder that is not empty
   * is left as it is */
  remove(name: string): Promise<void>
  /** a file renamed within the folder, never over an existing entry (the desktop app's) */
  rename?(from: string, to: string): Promise<void>
  directory(name: string, create?: boolean): Promise<PackageDirectory>
}

export { isDirectoryHandle, type DirectoryHandleLike } from './directory-handle'

/** A File System Access directory handle (or the desktop app's) as a package directory. */
export function fsaDirectory(handle: DirectoryHandleLike): PackageDirectory {
  return {
    name: handle.name,
    handle,
    // a browser's folder has no rename for its files: a save copies a backup instead
    ...(handle.renameEntry ? { rename: handle.renameEntry.bind(handle) } : {}),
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
    async remove(name) {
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

/** the bytes with every lone LF made CRLF */
function toCrlf(bytes: Uint8Array): Uint8Array {
  const out: number[] = []
  for (let at = 0; at < bytes.length; at++) {
    if (bytes[at] === 10 && bytes[at - 1] !== 13) out.push(13)
    out.push(bytes[at]!)
  }
  return Uint8Array.from(out)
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
  const crlf = toCrlf(bytes)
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
 * and works out every write and removal; a save it refuses has written and removed nothing.
 * GladOffice removes only what it owns (the files its listing found as the package), one at
 * a time, and a folder only when it is left empty. `lineEnds`: the text entries read or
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
  /** a folder holding a dot-entry or an `other` at any depth */
  keeps?: boolean
  /** a file this save writes, or a folder it makes */
  planned?: boolean
}

/** before a write: an owned file kept as a backup (a folder goes there), or a path removed */
type Step = { backup: string } | { remove: string }

interface Plan {
  writes: { path: string; bytes: Uint8Array; before: Step[] }[]
  /** owned files, then owned folders once empty, by the paths the folder spells */
  removals: string[]
  /** an entry whose name now differs only in letter case: `old` and `now` in `parent`, and the
   * owned paths under the old spelling as the listing found them */
  renames: { parent: string; old: string; now: string; owned: string[] }[]
  entries: PackageFiles
}

/** a name as a case-insensitive volume compares it (the CLI's folder writer folds the same) */
const fold = (name: string) => name.toLowerCase()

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
  node.keeps = false
  for (const entry of await folder.list(LISTED)) {
    if (isDotName(entry.name)) {
      node.dots!++
      node.keeps = true
      continue
    }
    const path = prefix + entry.name
    if (--left.count < 0) throw tooLarge(path)
    // two names that differ only in letter case: no volume-independent save is possible
    if (node.children!.has(fold(entry.name))) throw unsafe(path)
    let child: Found
    if (entry.kind === 'directory') {
      child = await survey(await folder.directory(entry.name), `${path}/`, left)
      child.name = entry.name
      node.keeps ||= child.keeps === true
    } else {
      child = { name: entry.name, kind: entry.kind }
      if (entry.size !== undefined) child.size = entry.size
      node.keeps ||= entry.kind === 'other'
    }
    node.children!.set(fold(entry.name), child)
  }
  return node
}

/** an owned folder's files, then its folders, bottom-up: what emptying it removes */
function emptying(node: Found, path: string): string[] {
  const out: string[] = []
  for (const child of node.children!.values()) {
    if (child.kind === 'file') out.push(`${path}/${child.name}`)
    else if (child.kind === 'directory') out.push(...emptying(child, `${path}/${child.name}`))
  }
  out.push(path)
  return out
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
  // the folder as it is, listed once
  const root = await survey(dir, '', { count: LISTED })
  const opened = new Map<string, PackageDirectory>([['', dir]])
  const existing = async (prefix: string): Promise<PackageDirectory> => {
    const known = opened.get(prefix)
    if (known) return known
    const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    const found = await (await existing(parent)).directory(prefix.slice(parent.length, -1))
    opened.set(prefix, found)
    return found
  }
  const plan: Plan = { writes: [], removals: [], renames: [], entries: new Map() }
  let total = 0
  for (const path of writeOrder(files)) {
    const bytes = files.get(path)!
    const parts = path.split('/')
    const name = parts.pop()!
    const before: Step[] = []
    let node = root
    // the path as the folder spells it now, and whether it is new or spelled anew
    let actual = ''
    let fresh = false
    for (const part of parts) {
      let next = node.children!.get(fold(part))
      if (next?.kind === 'other') throw unsafe(path)
      if (next?.kind === 'file') {
        // an owned file where a folder now goes: kept as a backup until every write succeeded
        before.push({ backup: actual + next.name })
        next = undefined
      } else if (next && !next.planned && next.name !== part && !fresh) {
        const owned = emptying(next, actual + next.name)
        plan.renames.push({ parent: actual, old: next.name, now: part, owned })
        fresh = true
      }
      if (!next) {
        next = { name: part, kind: 'directory', children: new Map(), dots: 0, planned: true }
        node.children!.set(fold(part), next)
        fresh = true
      }
      node = next
      actual += `${node.name}/`
    }
    const found = node.children!.get(fold(name))
    if (found?.kind === 'other' || (found?.kind === 'directory' && found.keeps)) throw unsafe(path)
    if (found?.kind === 'directory')
      for (const owned of emptying(found, actual + found.name)) before.push({ remove: owned })
    if (found?.kind === 'file' && found.name !== name && !fresh) {
      plan.renames.push({
        parent: actual,
        old: found.name,
        now: name,
        owned: [actual + found.name],
      })
      fresh = true
    }
    // line ends as the folder was read (`lineEnds`), never found by reading the old file
    const text = TEXT_ENTRY.test(name)
    let out = text && lineEnds?.has(path) ? toCrlf(bytes) : bytes
    let same = false
    if (found?.kind === 'file' && !fresh) {
      const folder = await existing(actual)
      if (!lineEnds && text) {
        // a folder whose read was not recorded: its text file read again, within the limit
        const old = await folder.read(found.name, LIMITS.entry)
        const kept = keepLineEnds(name, old, bytes)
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
    }
    total += out.length
    if (out.length > LIMITS.entry || total > LIMITS.total) throw tooLarge(path)
    node.children!.set(fold(name), { name, kind: 'file', planned: true })
    plan.entries.set(path, out)
    if (!same) plan.writes.push({ path, bytes: out, before })
  }
  // every removal: owned files the document no longer has, then folders left empty
  const sweep = (node: Found, actual: string, key: string) => {
    for (const [childKey, child] of node.children!) {
      if (child.planned && child.kind === 'file') continue
      if (child.kind === 'other') continue
      const path = actual + child.name
      if (child.kind === 'file') {
        plan.removals.push(path)
        node.children!.delete(childKey)
        continue
      }
      sweep(child, `${path}/`, `${key}${childKey}/`)
      if (folders.has(key + childKey) || child.children!.size || child.dots) continue
      plan.removals.push(path)
      node.children!.delete(childKey)
    }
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

const backupName = (name: string) => `.${name}.gladoffice-backup`

/** Carry the plan out: the writes in order, then the removals; a failed write puts back the
 * files it had kept as backups. */
async function carryOut(
  dir: PackageDirectory,
  plan: Plan,
): Promise<{ written: string[]; removed: string[]; entries: PackageFiles }> {
  const written: string[] = []
  const removed = new Set<string>()
  const folders = new Map<string, PackageDirectory>([['', dir]])
  const folderAt = async (prefix: string): Promise<PackageDirectory> => {
    const known = folders.get(prefix)
    if (known) return known
    const parent = prefix.slice(0, prefix.lastIndexOf('/', prefix.length - 2) + 1)
    const made = await (await folderAt(parent)).directory(prefix.slice(parent.length, -1), true)
    folders.set(prefix, made)
    return made
  }
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
  const removeAt = async (path: string) => {
    if (removed.has(path)) return
    await (await folderAt(parentOf(path))).remove(baseName(path))
    removed.add(path)
  }
  // `bytes`: the file as read, where the folder has no rename (a browser's)
  const backups: { path: string; bytes?: Uint8Array }[] = []
  try {
    for (const write of plan.writes) {
      for (const step of write.before) {
        if ('remove' in step) {
          await removeAt(step.remove)
          continue
        }
        const folder = await folderAt(parentOf(step.backup))
        const name = baseName(step.backup)
        if (folder.rename) {
          await folder.rename(name, backupName(name))
          backups.push({ path: step.backup })
          continue
        }
        const bytes = await folder.read(name, LIMITS.entry)
        await folder.write(backupName(name), bytes)
        await folder.remove(name)
        backups.push({ path: step.backup, bytes })
      }
      await (await folderAt(parentOf(write.path))).write(baseName(write.path), write.bytes)
      written.push(write.path)
    }
  } catch (error) {
    // the files a folder replaced come back: what was written into it goes, then the folder
    for (const { path, bytes } of backups.reverse()) {
      const inside = written.filter((done) => done.startsWith(`${path}/`)).reverse()
      const made = new Set(inside.flatMap((done) => ancestorsBelow(path, done)))
      await Promise.resolve()
        .then(async () => {
          for (const done of inside) await removeAt(done)
          for (const folder of [...made].sort((a, b) => b.length - a.length)) await removeAt(folder)
          await removeAt(path)
          const folder = await folderAt(parentOf(path))
          const name = baseName(path)
          if (!bytes) return folder.rename!(backupName(name), name)
          await folder.write(name, bytes)
          await folder.remove(backupName(name))
        })
        .catch(() => {})
    }
    throw error
  }
  // every write succeeded: the backups go
  for (const { path } of backups)
    await (await folderAt(parentOf(path))).remove(backupName(baseName(path)))
  for (const path of plan.removals) await removeAt(path)
  // a case-only rename: the old spelling still listed beside the new one is another file (a
  // case-sensitive volume), owned, and goes; on any other volume it is the file just written
  for (const rename of plan.renames) {
    const names = new Set((await (await folderAt(rename.parent)).list()).map((e) => e.name))
    if (!names.has(rename.old) || !names.has(rename.now)) continue
    for (const path of rename.owned) await removeAt(path)
  }
  return {
    written,
    removed: plan.removals.filter((path) => removed.has(path)),
    entries: plan.entries,
  }
}

/** the folders between `top` (not itself) and the file `path` below it */
function ancestorsBelow(top: string, path: string): string[] {
  const out: string[] = []
  for (let at = path.indexOf('/', top.length + 1); at > 0; at = path.indexOf('/', at + 1))
    out.push(path.slice(0, at))
  return out
}

const utf8Length = (text: string) => new TextEncoder().encode(text).length

/** A package entry's path: `/`-separated names, none empty, `.`, `..` or a dot-name, none
 * longer than a volume holds. */
const safeEntry = (path: string) =>
  !path.includes('\\') &&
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
  // a case-insensitive volume opens `report.gladdoc` for `Report.gladdoc`: any letter case
  const existing = listed.find((entry) => fold(entry.name) === fold(name))
  if (existing && existing.kind !== 'directory') throw notAPackage(name)
  if (!existing) return picked.directory(name, true)
  const dir = await picked.directory(existing.name)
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
