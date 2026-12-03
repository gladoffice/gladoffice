// SPDX-License-Identifier: Apache-2.0
// A save in a git folder becomes a version (docs/spec/git-folder.md, Saving in a git folder):
// what the save changed, its message, and the large-file notice. No shell state here.
import { unzipSync } from 'fflate'
import type { GitFolderHost, OfficeFile } from '@gladoffice/platform'
import { commitSummary, saveMessage, summaryEntries, withNote } from './messages'

/** A changed file over this size is reported once (docs/spec/git-folder.md, Large media). */
export const LARGE_FILE = 50 * 1024 * 1024

/** A save of a tab's file in a git folder: the document's path there. */
export interface GitSave {
  path: string
}

/** Where a save of the tab's file goes when it is in a git folder; undefined outside one. */
export async function gitSavePlan(
  host: GitFolderHost,
  path: string | undefined,
): Promise<GitSave | undefined> {
  if (!path || !(await host.folderOf(path))) return undefined
  return { path }
}

/**
 * The files a save produced, as the version holds them: a package folder's entries as the
 * folder writer left them (`entries`, kept line ends included), else its ZIP's entries; any
 * other file (a single file, a package in its ZIP form) as the entry `''`.
 */
function filesOf(
  saved: Pick<OfficeFile, 'bytes' | 'form'>,
  entries?: ReadonlyMap<string, Uint8Array>,
): ReadonlyMap<string, Uint8Array> {
  if (saved.form !== 'folder') return new Map([['', saved.bytes]])
  if (entries) return entries
  const unzipped = unzipSync(saved.bytes, { filter: (file) => !file.name.endsWith('/') })
  return new Map(Object.entries(unzipped))
}

/** the files reported this session, by path and entry */
const reported = new Set<string>()

/**
 * Commit the bytes the save produced, never a re-read of the disk: what changed and whether
 * anything did are that snapshot against the last version. The generated message (or
 * `message`, an AI edit's), led by `note`. The version's id, or null when nothing changed.
 */
export async function commitSaved(
  host: GitFolderHost,
  path: string,
  saved: Pick<OfficeFile, 'name' | 'bytes' | 'form'>,
  options: {
    /** a package folder's entries as the save left them (`SaveResult.entries`) */
    entries?: ReadonlyMap<string, Uint8Array>
    message?: string
    note?: string
    /** a changed file over `LARGE_FILE`, once per file and session */
    large?(name: string, size: number): void
  } = {},
): Promise<string | null> {
  const entries = filesOf(saved, options.entries)
  const changes = await host.changes(path, entries)
  if (!changes.length) return null
  for (const entry of changes) {
    const size = entries.get(entry)?.byteLength ?? 0
    const key = `${path}\n${entry}`
    if (size <= LARGE_FILE || reported.has(key)) continue
    reported.add(key)
    options.large?.(entry ? `${saved.name}/${entry}` : saved.name, size)
  }
  let message = options.message
  if (message === undefined) {
    // what the save removed is named from the last version, reading only those entries
    const gone = summaryEntries(saved.name, changes).filter((entry) => !entries.has(entry))
    const previous = gone.length
      ? await host.read(path, 'HEAD', gone).catch(() => new Map<string, Uint8Array>())
      : new Map<string, Uint8Array>()
    const detail = commitSummary(saved.name, changes, entries, previous)
    message = saveMessage([{ name: saved.name, detail }])
  }
  return host.commit(path, options.note ? withNote(options.note, message) : message, entries)
}
