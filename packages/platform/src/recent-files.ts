// SPDX-License-Identifier: Apache-2.0
// The small record kept beside each stored file, so that listing the files reads none of
// their bytes (docs/spec/shell.md, Recent files).
import type { PlatformStorage, RecentFile, StorageMutation, StoredFile } from './types'

const PREFIX = 'recent:'
const HEAD_BYTES = 512

/** the first bytes, ending between two characters of UTF-8 text */
function headOf(bytes: Uint8Array): Uint8Array {
  let end = Math.min(HEAD_BYTES, bytes.length)
  if (end < bytes.length) while (end > HEAD_BYTES - 4 && (bytes[end]! & 0xc0) === 0x80) end -= 1
  return bytes.slice(0, end)
}

function recordOf({ file: { bytes, ...rest }, accessedAt }: StoredFile): RecentFile {
  return { ...rest, size: bytes.byteLength, accessedAt, storedAt: accessedAt, head: headOf(bytes) }
}

const recordMutation = (stored: StoredFile): StorageMutation => ({
  store: 'settings',
  key: PREFIX + stored.id,
  value: recordOf(stored),
})

const dropRecord = (id: string): StorageMutation => ({
  store: 'settings',
  key: PREFIX + id,
  delete: true,
})

/** Store a file with its record. */
export const keepMutations = (stored: StoredFile): StorageMutation[] => [
  { store: 'files', key: stored.id, value: stored },
  recordMutation(stored),
]

/**
 * The same mutations without the file's bytes, which have no room: its record says so. A record
 * with no handle beside it goes at the next listing.
 */
export const awayMutations = (mutations: StorageMutation[]): StorageMutation[] =>
  mutations.flatMap((entry) => {
    if (entry.store === 'files') return []
    if (entry.store !== 'settings' || !('value' in entry)) return [entry]
    return [{ ...entry, value: { ...(entry.value as RecentFile), away: true } }]
  })

/** A file without a stored copy under another name: its record has it alone. */
export async function renameAway(
  storage: PlatformStorage,
  id: string,
  name: string,
): Promise<StorageMutation[]> {
  const key = PREFIX + id
  const record = await storage.get<RecentFile>('settings', key)
  return record ? [{ store: 'settings', key, value: { ...record, name } }] : []
}

/** Drop a file's copy and its record. */
export const forgetMutations = (id: string): StorageMutation[] => [
  { store: 'files', key: id, delete: true },
  dropRecord(id),
]

export function recentFiles(storage: PlatformStorage) {
  /** records that storage had no room for */
  const unwritten = new Map<string, RecentFile>()
  /** ids that had no file when it was to be read: removed meanwhile */
  const empty = new Set<string>()
  let building: { id: string; done: Promise<void> } | undefined

  /**
   * Write the record of a file stored without one, or with an outdated one (by an older app).
   * One transaction, so a save or a removal in another window is never undone.
   */
  async function describe(id: string): Promise<void> {
    let record: RecentFile | undefined
    try {
      await storage.update<StoredFile>({ store: 'files', key: id }, ['settings'], (stored) => {
        record = stored && recordOf(stored)
        return stored ? [recordMutation(stored)] : []
      })
    } catch (error) {
      if (!record) throw error
      unwritten.set(id, record)
    }
    if (!record) empty.add(id)
  }

  /** The files whose record is known, last opened first, and one of those without to read next. */
  async function known(
    failed: ReadonlyMap<string, unknown>,
  ): Promise<{ files: RecentFile[]; next?: string }> {
    // the keys first: a file stored after them is in the next listing
    const ids = await storage.keys('files')
    const records = new Map(
      (await storage.all<RecentFile>('settings', PREFIX)).map((record) => [record.id, record]),
    )
    const files: RecentFile[] = []
    let next: string | undefined
    for (const id of ids) {
      const record = records.get(id)
      // an older app has stored a file that was away: its record is out of date
      const file = record?.away ? undefined : (record ?? unwritten.get(id))
      if (file) files.push(file)
      else if (!empty.has(id) && !failed.has(id)) next ??= id
      records.delete(id)
    }
    const away = [...records.values()].filter((record) => record.away)
    const handles = new Set(away.length ? await storage.keys('handles') : [])
    for (const record of away)
      if (handles.has(record.id)) {
        files.push(record)
        records.delete(record.id)
      }
    // an older app removes a file without its record; the record of a file stored since the
    // keys were read is written again by the next listing
    if (records.size) await storage.write([...records.keys()].map(dropRecord)).catch(() => {})
    files.sort((a, b) => b.accessedAt - a.accessedAt)
    return next === undefined ? { files } : { files, next }
  }

  return {
    /**
     * Every stored file, last opened first. While files still need their record, `soFar` gets
     * those that have one, again after each, and can hold up the next; listings running
     * together share the reading, so one file is read at a time and none twice. A file the
     * browser cannot read is passed over: `soFar` gets all the others, then the list fails, as
     * it is not whole.
     */
    async list(soFar?: (files: RecentFile[]) => void | Promise<void>): Promise<RecentFile[]> {
      const failed = new Map<string, unknown>()
      for (;;) {
        const { files, next } = await known(failed)
        if (next === undefined && !failed.size) return files
        await soFar?.(files)
        if (next === undefined) throw [...failed.values()][0]
        building ??= { id: next, done: describe(next).finally(() => (building = undefined)) }
        const { id, done } = building
        await done.catch((error: unknown) => failed.set(id, error))
      }
    },
    /**
     * Drop the oldest copies until `bytes` hold the rest, except those `inUse`, those with a
     * recovery copy and those whose file `onDisk` does not vouch for. Each goes in a
     * transaction that checks it once more, as another window may be using it by now.
     */
    async limit(
      bytes: number,
      inUse: ReadonlySet<string>,
      onDisk: (file: RecentFile) => Promise<boolean>,
    ): Promise<void> {
      const copies = (await known(new Map())).files.filter((file) => !file.away)
      let total = copies.reduce((sum, { size }) => sum + size, 0)
      for (const file of copies.reverse()) {
        const { id, size, accessedAt } = file
        if (total <= bytes) return
        if (inUse.has(id) || !(await onDisk(file))) continue
        let gone = false
        await storage.update<RecentFile>(
          { store: 'settings', key: PREFIX + id },
          ['files', 'handles', 'autosaves'],
          (record, files, handles, autosaves) => {
            gone = !files!.includes(id)
            if (gone || record?.accessedAt !== accessedAt) return []
            if (!handles!.includes(id) || autosaves!.includes(id)) return []
            gone = true
            return [
              { store: 'files', key: id, delete: true },
              { store: 'settings', key: PREFIX + id, value: { ...record, away: true } },
            ]
          },
        )
        if (gone) total -= size
      }
    },
    /** The user opened a stored file: the limit takes it last. */
    async opened(id: string, accessedAt: number): Promise<void> {
      await storage
        .update<RecentFile>({ store: 'settings', key: PREFIX + id }, ['settings'], (record) =>
          record ? [{ store: 'settings', key: PREFIX + id, value: { ...record, accessedAt } }] : [],
        )
        .catch(() => undefined)
    },
    /** A file just read in full: its record is written again when it says something else. */
    async correct(stored: StoredFile): Promise<void> {
      const kept = await storage
        .get<RecentFile>('settings', PREFIX + stored.id)
        .catch(() => undefined)
      const { file, accessedAt } = stored
      if (
        kept?.name === file.name &&
        kept.size === file.bytes.byteLength &&
        kept.lastModified === file.lastModified &&
        kept.storedAt === accessedAt
      )
        return
      await describe(stored.id).catch(() => undefined)
    },
  }
}
