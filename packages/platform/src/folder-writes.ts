// SPDX-License-Identifier: Apache-2.0
/**
 * The writes of a package-folder save, the app's and the CLI's (docs/spec/gladdoc.md, Package
 * folders, Write): all of them, or the folder as it was.
 */
import { HASH_NAMED } from './package-entries'
import { sameBytes } from './same-bytes'

/** the manifests a package's reader starts from: written after every file they name */
const MANIFESTS = ['document.json', 'workbook.json']

/** `mimetype` first, the manifests last, the rest by name */
export function writeOrder(names: Iterable<string>): string[] {
  const rank = (path: string) => (path === 'mimetype' ? 0 : MANIFESTS.includes(path) ? 2 : 1)
  return [...names].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
}

/** a medium is named by its bytes: left behind it stops no save, and it is too large to hold */
const isMedium = (path: string) => path.startsWith('media/')

/** a copy a save writes beside a file it replaces: a dot-file, so no reader lists it */
export const STAGED_COPY = '.gladoffice-save-'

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

const quiet = (done: Promise<void>) =>
  done.then(
    () => true,
    () => false,
  )

/**
 * The new files first, then a copy of each replacing file beside it, so a full disk is met
 * before anything is replaced; a copy goes just before its file is replaced, freeing the room it
 * needs. The `removals` go last, media once nothing else can fail. A failure (a full disk, a file
 * another program holds) puts the replaced and removed files back and
 * takes away the new ones and the folders `made` for them (parents first): left there, the
 * folder's old manifest would not list them, and every later save would refuse them as someone
 * else's.
 */
export async function writeAll(
  files: FolderFiles,
  writes: readonly FolderWrite[],
  made: readonly string[],
  removals: readonly string[],
): Promise<void> {
  const fresh = writes.filter((w) => w.fresh)
  const replacing = writes.filter((w) => !w.fresh)
  const copies = replacing.map(
    ({ path }, i) => `${path.slice(0, path.lastIndexOf('/') + 1)}${STAGED_COPY}${i}`,
  )
  const created: string[] = []
  const replaced: { path: string; old: Uint8Array }[] = []
  let copied = 0
  try {
    for (const { path, bytes } of fresh) {
      await files.create(path, bytes)
      created.push(path)
    }
    for (; copied < copies.length; copied++)
      await files.write(copies[copied]!, replacing[copied]!.bytes)
    for (const [i, { path, bytes }] of replacing.entries()) {
      // a medium is replaced only when damaged (its name is its hash): never read, never put back
      const old = isMedium(path) ? undefined : await files.read(path)
      await files.remove(copies[i]!, 'file')
      await files.write(path, bytes)
      if (old) replaced.push({ path, old })
    }
    for (const path of removals.filter((path) => !isMedium(path))) {
      // one already gone, or not a file now, has nothing to put back
      const old = await files.read(path).catch(() => undefined)
      await files.remove(path, 'file')
      if (old) replaced.push({ path, old })
    }
  } catch (error) {
    for (const path of copies.slice(0, copied + 1)) await quiet(files.remove(path, 'file'))
    let undone = true
    for (const { path, old } of replaced) undone = (await quiet(files.write(path, old))) && undone
    // a new text still there may name a new picture: then that stays too
    if (undone) {
      for (const path of created) await quiet(files.remove(path, 'file'))
      for (const path of [...made].reverse()) await quiet(files.remove(path, 'directory'))
    }
    throw error
  }
  for (const path of removals.filter(isMedium)) await files.remove(path, 'file')
}
