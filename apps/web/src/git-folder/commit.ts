// SPDX-License-Identifier: Apache-2.0
// A save in a git folder becomes a version (docs/spec/git-folder.md, Saving in a git folder):
// what the save changed, its message, and the large-file notice. No shell state here.
import { unzipSync } from 'fflate'
import type { GitFolderHost, OfficeFile } from '@gladoffice/platform'
import { commitSummary, saveMessage, summaryEntries, withNote } from './messages'

/** A changed file over this size is reported once (docs/spec/git-folder.md, Large media). */
export const LARGE_FILE = 50 * 1024 * 1024

/** the formats a git folder keeps unpacked */
const PACKAGE = /\.(?:glad|gladdoc|gladsheet)$/i

/** A save of `file` at `path` in a git folder: whether its ZIP file becomes its folder. */
export interface GitSave {
  path: string
  unpack: boolean
}

/** Where a save of the tab's file goes when it is in a git folder; undefined outside one. */
export async function gitSavePlan(
  host: GitFolderHost,
  path: string | undefined,
  file: Pick<OfficeFile, 'name' | 'form'>,
): Promise<GitSave | undefined> {
  if (!path || !(await host.folderOf(path))) return undefined
  return { path, unpack: PACKAGE.test(file.name) && file.form !== 'folder' }
}

/**
 * A package's entry sizes from its ZIP directory, and only the entries `wanted` inflated: no
 * second copy of the whole document (an 800 MiB video stays where it is).
 */
function entriesOf(
  bytes: Uint8Array,
  wanted: ReadonlySet<string>,
): { sizes: Map<string, number>; entries: Map<string, Uint8Array> } {
  const sizes = new Map<string, number>()
  const inflated = unzipSync(bytes, {
    filter: (file) => {
      sizes.set(file.name, file.originalSize)
      return wanted.has(file.name)
    },
  })
  return { sizes, entries: new Map(Object.entries(inflated)) }
}

/** the files reported this session, by path and entry */
const reported = new Set<string>()

/**
 * Commit what the save wrote: the generated message (or `message`, an AI edit's or a
 * restore's), led by `note`; `expected` (`documentDigest` of what the caller has seen) refuses
 * a commit of anything else. The version's id, or null when the save changed nothing.
 */
export async function commitSaved(
  host: GitFolderHost,
  path: string,
  saved: Pick<OfficeFile, 'name' | 'bytes'>,
  options: {
    message?: string
    note?: string
    expected?: string
    /** a changed file over `LARGE_FILE`, once per file and session */
    large?(name: string, size: number): void
  } = {},
): Promise<string | null> {
  const changes = await host.changes(path)
  if (!changes.length) return null
  // a single file (or a package still in its ZIP form) is the entry ''
  const { sizes, entries } = changes.includes('')
    ? {
        sizes: new Map([['', saved.bytes.byteLength]]),
        entries: new Map([['', saved.bytes]]),
      }
    : entriesOf(saved.bytes, new Set(summaryEntries(saved.name, changes)))
  for (const entry of changes) {
    const size = sizes.get(entry) ?? 0
    const key = `${path}\n${entry}`
    if (size <= LARGE_FILE || reported.has(key)) continue
    reported.add(key)
    options.large?.(entry ? `${saved.name}/${entry}` : saved.name, size)
  }
  let message = options.message
  if (message === undefined) {
    // what the save removed is named from the last version, reading only those entries
    const gone = summaryEntries(saved.name, changes).filter((entry) => !sizes.has(entry))
    const previous = gone.length
      ? await host.read(path, 'HEAD', gone).catch(() => new Map<string, Uint8Array>())
      : new Map<string, Uint8Array>()
    const detail = commitSummary(saved.name, changes, entries, previous)
    message = saveMessage([{ name: saved.name, detail }])
  }
  const text = options.note ? withNote(options.note, message) : message
  return options.expected === undefined
    ? host.commit(path, text)
    : host.commit(path, text, options.expected)
}
