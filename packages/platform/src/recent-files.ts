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
  return { ...rest, size: bytes.byteLength, accessedAt, head: headOf(bytes) }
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

/** Drop a file's copy and its record. */
export const forgetMutations = (id: string): StorageMutation[] => [
  { store: 'files', key: id, delete: true },
  dropRecord(id),
]

export function recentFiles(storage: PlatformStorage) {
  /** records that storage had no room for */
  const unwritten = new Map<string, RecentFile>()
  let listing: Promise<unknown> = Promise.resolve()

  /**
   * Write the record of a file stored without one, or with an outdated one (by an older app).
   * One transaction, so a save or a removal in another window is never undone.
   */
  async function describe(id: string): Promise<RecentFile | undefined> {
    let record: RecentFile | undefined
    try {
      await storage.update<StoredFile>({ store: 'files', key: id }, 'settings', (stored) => {
        record = stored && recordOf(stored)
        return stored ? [recordMutation(stored)] : []
      })
    } catch (error) {
      if (!record) throw error
      unwritten.set(id, record)
    }
    return record
  }

  async function read(): Promise<RecentFile[]> {
    // the keys first: a file stored after them is in the next listing
    const ids = await storage.keys('files')
    const records = new Map(
      (await storage.all<RecentFile>('settings', PREFIX)).map((record) => [record.id, record]),
    )
    const files: RecentFile[] = []
    for (const id of ids) {
      const file = records.get(id) ?? unwritten.get(id) ?? (await describe(id))
      if (file) files.push(file)
      records.delete(id)
    }
    // an older app removes a file without its record; the record of a file stored since the
    // keys were read is written again by the next listing
    if (records.size) await storage.write([...records.keys()].map(dropRecord)).catch(() => {})
    return files.sort((a, b) => b.accessedAt - a.accessedAt)
  }

  return {
    /** The stored files, last opened first; one listing at a time, so no file is read twice. */
    list(): Promise<RecentFile[]> {
      const result = listing.then(read, read)
      listing = result
      return result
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
        kept.accessedAt === accessedAt
      )
        return
      await describe(stored.id).catch(() => undefined)
    },
  }
}
