// SPDX-License-Identifier: Apache-2.0
/**
 * The writes of a package-folder save, the app's and the CLI's (docs/spec/gladdoc.md, Package
 * folders, Write): all of them, or the folder as it was.
 */
import { HASH_NAMED, type PackageFormat, type PackageListing } from './package-entries'
import { sameBytes } from './same-bytes'
import { sha256Hex } from './sha256'
import { changedOnDisk } from './write-guard'

/** the manifests a package's reader starts from: written after every file they name */
const MANIFESTS = ['document.json', 'workbook.json', 'image.json']

/** `mimetype` first, the manifests last, the rest by name */
export function writeOrder(names: Iterable<string>): string[] {
  const rank = (path: string) => (path === 'mimetype' ? 0 : MANIFESTS.includes(path) ? 2 : 1)
  return [...names].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
}

/** a medium is named by its bytes: left behind it stops no save, and it is too large to hold */
const isMedium = (path: string) => path.startsWith('media/')

/** a copy a save writes beside a file it replaces: a dot-file, so no reader lists it */
export const STAGED_COPY = '.gladoffice-save-'
/** such a copy's name, which a save that was cut short leaves */
export const isStagedCopy = (name: string) => /^\.gladoffice-save-\d+$/.test(name)
/** those of `copies` the next save removes: a save makes them only beside the package's own
 * files (`own`), so in any other folder, as of a package within this one, they are not ours */
export function leftCopies(copies: readonly string[], own: Iterable<string>): string[] {
  const parent = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
  const folders = new Set(Array.from(own, parent))
  return copies.filter((path) => folders.has(parent(path)))
}

/** what a running save changes under plain names, a line each in its order: a new file
 * `<sha256> <path>`, a replaced one `<sha256>=<path>`, one it removes `<sha256>-<path>`; and last
 * the time it was written, anew each minute; gone once the save ends */
export const SAVE_NOTE = '.gladoffice-save'
const RENEWED = 60_000
/** a note no older is a running save's: its files are not touched. Ten times `RENEWED`, as one
 * large file on a slow drive holds up the next note */
const STOPPED = 10 * RENEWED

/** What saves that stopped left: the files their old note names that still hold the bytes it gives,
 * and those of them the manifest there does not list. */
export interface StoppedSave {
  /** with their sizes: 0 for one a browser had made and not written yet */
  left: ReadonlyMap<string, number>
  unlisted: ReadonlySet<string>
  note: string
  /** follows the reason of a refusal while the note may be a running save's, else empty */
  wait: string
}

/**
 * The files of `names` a stopped save left. By their bytes, never by path alone: a file someone
 * put or changed there is theirs, and stays. An empty one is a browser's, made before its bytes.
 * `reading`: also a save's that may still run, as a reader changes nothing.
 */
export async function stoppedSave(
  names: Iterable<string>,
  read: (path: string) => Promise<Uint8Array>,
  reading = false,
): Promise<StoppedSave> {
  const quietly = (path: string) => read(path).catch(() => undefined)
  const bytes = await quietly(SAVE_NOTE)
  const note = bytes ? new TextDecoder().decode(bytes) : ''
  const lines = note.split('\n').filter(Boolean)
  const age = Date.now() - Number(lines.at(-1))
  const old = reading || age > STOPPED
  const wait =
    age <= STOPPED
      ? '. Another save may still be running in this folder, or was cut off: first wait ten minutes and save again'
      : ''
  const entries = (old ? lines : []).map((line) => ({
    sha: line.slice(0, 64),
    kind: line[64],
    path: line.slice(65),
  }))
  const noted = new Set(entries.map(({ path }) => path))
  const known = new Set(entries.map(({ sha, path }) => sha + path))
  const left = new Map<string, number>()
  const manifests = new Set<string>()
  for (const path of names) {
    if (!noted.has(path)) continue
    const now = await quietly(path)
    const key = now && sha256Hex(now) + path
    if (key === undefined || (now!.length && !known.has(key))) continue
    left.set(path, now!.length)
    if (MANIFESTS.includes(path)) manifests.add(key)
  }
  // one save after the other: until its manifest is there its new files are unlisted; after it,
  // only what it had still to remove
  const unlisted = new Set<string>()
  let landed = false
  for (const { sha, kind, path } of entries) {
    if (!path) landed = false
    else if (manifests.has(sha + path)) {
      landed = true
      unlisted.clear()
    } else if (left.has(path) && (kind === ' ' || (kind === '-' && landed))) unlisted.add(path)
  }
  return { left, unlisted, note, wait }
}

/** What the previous manifest lists; an unlisted page a stopped save left can keep its reader from it. */
export const listedDespite = async (
  { left, unlisted }: StoppedSave,
  format: PackageFormat,
  listing: PackageListing,
): Promise<ReadonlySet<string> | null> => {
  if (!unlisted.size) return format.listedEntries(listing)
  const only = (keep: (name: string) => boolean) =>
    format.listedEntries({ ...listing, names: listing.names.filter(keep) })
  // a workbook lists no sheets, so one written whole is shown and only an empty one left out
  const written = await only((name) => !unlisted.has(name) || !!left.get(name))
  return written ?? only((name) => !unlisted.has(name))
}

/** The note a save finds, what it names that the previous package does not show, and the copies
 * to remove (`leftCopies`), none while they may be a running save's. */
export type Before = { note: string; hidden: readonly string[]; staged: readonly string[] }

export interface FolderWrite {
  path: string
  bytes: Uint8Array
  /** no file is there to replace */
  fresh: boolean
}

/** One folder's files by their `/` path. */
export interface FolderFiles {
  read(path: string): Promise<Uint8Array>
  /** a file that is not there yet; when it fails, nothing of it stays */
  create(path: string, bytes: Uint8Array): Promise<void>
  write(path: string, bytes: Uint8Array): Promise<void>
  remove(path: string, kind: 'file' | 'directory'): Promise<void>
}

/** Whether a file is what a stopped save left under the name of its own bytes: those bytes, or still empty. */
export const isLeftover = async (
  path: string,
  size: number | undefined,
  bytes: Uint8Array,
  read: () => Promise<Uint8Array>,
): Promise<boolean> =>
  HASH_NAMED.test(path) && (size === 0 || (size === bytes.length && sameBytes(await read(), bytes)))

const quiet = (done: Promise<void>) => done.catch(() => {})

/** nothing is there to put back: gone, or a folder now (a browser's names, then Node's) */
const isGone = ({ name, code }: { name?: string; code?: string }) =>
  name === 'NotFoundError' || name === 'TypeMismatchError' || code === 'ENOENT'

/**
 * The new files first, then a copy of each replacing file beside it, so a full disk is met
 * before anything is replaced; a copy goes just before its file is replaced, freeing the room it
 * needs. The `removals` go last, media once nothing else can fail: one left there harms nothing.
 * A failure (a full disk, a file another program holds) puts the replaced and removed files back
 * and takes away the new ones and the folders `made` for them (parents first): left there, the
 * folder's old manifest would not list them, and every later save would refuse them as someone
 * else's. A crash cannot do that, so the save's note names them until it ends (`stoppedSave`;
 * `before` is the note found, kept while its files are). The last change is put back first and a manifest last, and the first that fails ends it:
 * until then the new manifest is there, and so is every file it names.
 */
export async function writeAll(
  files: FolderFiles,
  writes: readonly FolderWrite[],
  made: readonly string[],
  removals: readonly string[],
  { note: before, hidden, staged }: Before = { note: '', hidden: [], staged: [] },
  /** the folder's, for the user */
  name = '',
): Promise<void> {
  const fresh = writes.filter((w) => w.fresh)
  const replacing = writes.filter((w) => !w.fresh)
  const copies = replacing.map(
    ({ path }, i) => `${path.slice(0, path.lastIndexOf('/') + 1)}${STAGED_COPY}${i}`,
  )
  // a medium is replaced only when damaged (its name is its hash): never read, never put back
  const texts = [...replacing.map(({ path }) => path), ...removals].filter((p) => !isMedium(p))
  const old = new Map<string, Uint8Array>()
  for (const path of texts)
    try {
      old.set(path, await files.read(path))
    } catch (error) {
      if (!isGone(error as object)) throw error
    }
  const plain = writes.filter(({ path }) => !HASH_NAMED.test(path))
  const going = removals.filter((path) => old.has(path) && !HASH_NAMED.test(path))
  // one text replaced leaves no mix of old and new to tell of
  const noted = before !== '' || going.length + plain.length > 1 || plain.some((w) => w.fresh)
  const line = (path: string, kind: string, bytes: Uint8Array) =>
    `${sha256Hex(bytes)}${kind}${path}\n`
  const lines = noted
    ? [
        ...plain.map(({ path, bytes, fresh }) => line(path, fresh ? ' ' : '=', bytes)),
        ...going.map((path) => line(path, '-', old.get(path)!)),
      ]
    : []
  const created: string[] = []
  /** noted before each change: a network drive can make one and still report a failure */
  const touched: string[] = []
  let copied = 0
  let renewed = -Infinity
  const renewNote = async () => {
    const now = Date.now()
    if (!noted || now - renewed < RENEWED) return
    await files.write(SAVE_NOTE, new TextEncoder().encode(`${before}${lines.join('')}${now}\n`))
    renewed = now
  }
  // two saves that both planned over one stopped save's files: only the first may have them
  const found = noted && (await files.read(SAVE_NOTE).catch(() => undefined))
  if (noted && (found ? new TextDecoder().decode(found) : '') !== before) throw changedOnDisk(name)
  try {
    await renewNote()
    for (const { path, bytes } of fresh) {
      await renewNote()
      await files.create(path, bytes)
      created.push(path)
    }
    // a page the stopped save had added whole, which nobody may have seen, is kept beside the
    // package under a name no reader takes for its own
    for (const [path, bytes] of old) {
      if (!bytes.length || !hidden.includes(path) || !before.includes(` ${path}\n`)) continue
      const kept = `unsaved-${sha256Hex(bytes).slice(0, 8)}-${path.split('/').pop()}`
      // there from a save cut off after it: the user may have changed it since
      if (await files.read(kept).catch(() => undefined)) continue
      created.push(kept)
      await files.write(kept, bytes)
    }
    for (; copied < copies.length; copied++) {
      await renewNote()
      await files.write(copies[copied]!, replacing[copied]!.bytes)
    }
    for (const [i, { path, bytes }] of replacing.entries()) {
      await renewNote()
      await files.remove(copies[i]!, 'file')
      touched.push(path)
      await files.write(path, bytes)
    }
    for (const path of removals.filter((path) => !isMedium(path))) {
      touched.push(path)
      await files.remove(path, 'file')
    }
  } catch (error) {
    for (const path of copies.slice(0, copied + 1)) await quiet(files.remove(path, 'file'))
    const isManifest = (path: string) => Number(MANIFESTS.includes(path))
    for (const path of touched.reverse().sort((a, b) => isManifest(a) - isManifest(b))) {
      const bytes = old.get(path)
      if (!bytes) continue
      try {
        // the change that failed may not have been made: a file in use cannot be written either
        const there = await files.read(path).catch(() => undefined)
        if (!there || !sameBytes(there, bytes)) await files.write(path, bytes)
      } catch {
        // the new files stay: the new texts still there name them
        const value = `${(error as Error).message} ("${path}" could not be put back: the folder may hold files of both versions)`
        // defined, not set: a browser's DOMException has only getters; by its own name (a full
        // disk, a missing folder) the app would say only that (`diskFault`)
        throw Object.defineProperties(error as Error, {
          message: { value },
          name: { value: 'FolderNotPutBack' },
        })
      }
    }
    for (const path of created) await quiet(files.remove(path, 'file'))
    for (const path of [...made].reverse()) await quiet(files.remove(path, 'directory'))
    if (before) await quiet(files.write(SAVE_NOTE, new TextEncoder().encode(before)))
    else if (noted) await quiet(files.remove(SAVE_NOTE, 'file'))
    throw error
  }
  if (noted) await quiet(files.remove(SAVE_NOTE, 'file'))
  for (const path of [...staged, ...removals.filter(isMedium)])
    await quiet(files.remove(path, 'file'))
}
