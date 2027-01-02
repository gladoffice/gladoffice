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
/** typing without a pause is written too: a crash, and a reload in Safari, lose what still waits */
const LONGEST = 5000

/** the drafts of one branch of one repository, by its number or name; `storage` is a database of their own */
export function draftsOf(storage: PlatformStorage, repository: string, branch: string) {
  // neither name can hold a line end
  const place = `${repository.toLowerCase()}\n${branch}\n`
  const waiting = new Map<
    string,
    { draft: Draft; timer: ReturnType<typeof setTimeout>; since: number }
  >()
  // one write after the other: a slow one may not bring back what was removed
  let last: Promise<void> = Promise.resolve()
  /** the time of the draft this tab wrote or opened last, by entry */
  const own = new Map<string, number>()
  function next(entry: string, work: (key: string) => Promise<void>): Promise<void> {
    clearTimeout(waiting.get(entry)?.timer)
    waiting.delete(entry)
    const now = last.then(() => work(place + entry))
    last = now.catch(() => {})
    return now
  }
  const write = (entry: string, draft: Draft): Promise<void> =>
    next(entry, async (key) => {
      await storage.write([{ store: 'settings', key, value: draft }])
      own.set(entry, draft.at)
    })

  return {
    /** all of them, for the marks of the list */
    async all(): Promise<Draft[]> {
      await last
      return storage.all<Draft>('settings', place)
    },
    async get(entry: string): Promise<Draft | undefined> {
      await last
      const typed = waiting.get(entry)?.draft
      if (typed) return typed
      const draft = await storage.get<Draft>('settings', place + entry)
      if (draft) own.set(entry, draft.at)
      return draft
    },
    /** writes it once nothing was typed for a second, or after five; `failed` hears of a full disk */
    keep(draft: Draft, failed: (error: unknown) => void): void {
      const before = waiting.get(draft.entry)
      clearTimeout(before?.timer)
      const now = Date.now()
      const since = before?.since ?? now
      const wait = Math.max(0, Math.min(PAUSE, since + LONGEST - now))
      const timer = setTimeout(() => void write(draft.entry, draft).catch(failed), wait)
      waiting.set(draft.entry, { draft, timer, since })
    },
    /** writes what still waits: the page is hidden or closes */
    async flush(): Promise<void> {
      await Promise.all([...waiting].map(([entry, { draft }]) => write(entry, draft)))
    },
    /** whoever wrote it: its entry is deleted, or a person discards it by name */
    remove: (entry: string): Promise<void> =>
      next(entry, (key) => storage.write([{ store: 'settings', key, delete: true }])),
    /**
     * After a save, or Discard in the form: the draft this tab wrote or opened last. Whether none is left: a
     * newer one of another tab stays.
     */
    async removeOwn(entry: string): Promise<boolean> {
      let left = false
      await next(entry, (key) =>
        storage.update<Draft>({ store: 'settings', key }, [], (draft) => {
          left = !!draft && draft.at !== own.get(entry)
          return draft && !left ? [{ store: 'settings', key, delete: true }] : []
        }),
      )
      return !left
    },
  }
}

/** whether the file is another one now than the one the draft began from: it opens as a conflict */
export const isOutdated = ({ base }: Draft, sha: string | undefined): boolean => base !== sha
