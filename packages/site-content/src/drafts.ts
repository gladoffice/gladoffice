// SPDX-License-Identifier: Apache-2.0
// What is typed and not saved yet, kept on this device (docs/spec/site-content.md, 9).
import type { PlatformStorage } from '@gladoffice/platform'

export interface Draft {
  /**
   * the entry's file; of a new one, in lines, `new:` with its collection's name, the file it is a copy of
   * or nothing, and a mark of its own
   */
  entry: string
  /** the file name a person wrote for a new entry */
  name?: string | undefined
  /** git's name of the file it began from, and its text; none for a new entry */
  base?: string | undefined
  text?: string | undefined
  values: unknown
  /** pictures that were added to it and are not in the repository yet */
  files: { path: string; content: Uint8Array }[]
  /** when it was typed, in milliseconds */
  at: number
}

const PAUSE = 1000

/** the drafts of one branch of one repository, by its number or name; `storage` is a database of their own */
export function draftsOf(storage: PlatformStorage, repository: string, branch: string) {
  // neither name can hold a line end
  const place = `${repository.toLowerCase()}\n${branch}\n`
  const waiting = new Map<string, { draft: Draft; timer: ReturnType<typeof setTimeout> }>()
  // one write after the other: a slow one may not bring back what was removed
  let last: Promise<void> = Promise.resolve()
  const write = (entry: string, draft?: Draft): Promise<void> => {
    clearTimeout(waiting.get(entry)?.timer)
    waiting.delete(entry)
    const key = place + entry
    const now = last.then(() =>
      storage.write([
        draft ? { store: 'settings', key, value: draft } : { store: 'settings', key, delete: true },
      ]),
    )
    last = now.catch(() => {})
    return now
  }

  return {
    /** all of them, for the marks of the list */
    async all(): Promise<Draft[]> {
      await last
      return storage.all<Draft>('settings', place)
    },
    async get(entry: string): Promise<Draft | undefined> {
      await last
      return waiting.get(entry)?.draft ?? storage.get<Draft>('settings', place + entry)
    },
    /** writes it once nothing was typed for a second; `failed` hears of a full disk */
    keep(draft: Draft, failed: (error: unknown) => void): void {
      clearTimeout(waiting.get(draft.entry)?.timer)
      const timer = setTimeout(() => void write(draft.entry, draft).catch(failed), PAUSE)
      waiting.set(draft.entry, { draft, timer })
    },
    /** writes what still waits: the page is hidden or closes */
    async flush(): Promise<void> {
      await Promise.all([...waiting].map(([entry, { draft }]) => write(entry, draft)))
    },
    /** after a save, or Discard */
    remove: (entry: string): Promise<void> => write(entry),
  }
}

/** whether the file is another one now than the one the draft began from: it opens as a conflict */
export const isOutdated = ({ base }: Draft, sha: string | undefined): boolean => base !== sha
