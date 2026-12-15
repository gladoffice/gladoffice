// SPDX-License-Identifier: Apache-2.0
// The versions every save keeps, on this device (docs/spec/version-history.md).
import {
  IndexedDbStorage,
  type OfficeFile,
  type StorageMutation,
  type TransactionalStorage,
} from '@gladoffice/platform'
import { contentDigest } from '@gladoffice/platform/content-digest'

/** Retention (docs/spec/version-history.md, Storage and retention). */
export const MAX_VERSIONS_PER_FILE = 20
export const MAX_TOTAL_BYTES = 200 * 1024 * 1024

/** One kept version, without its bytes: what the index holds. */
export interface VersionEntry {
  id: string
  /** the platform file id, as Recent files know the file */
  fileId: string
  name: string
  mimeType: string
  size: number
  savedAt: number
  digest: string
}

const INDEX = 'index'
/** the index's version (docs/spec/version-history.md, Storage and retention) */
const INDEX_VERSION = 1
type StoredIndex = { v: number; entries: VersionEntry[] } | VersionEntry[] | undefined

/** the entries of a stored index; a bare list is version 1; null for a newer version's */
const entriesOf = (stored: StoredIndex): VersionEntry[] | null =>
  !stored ? [] : Array.isArray(stored) ? stored : stored.v <= INDEX_VERSION ? stored.entries : null

export function createVersionStore({
  storage = new IndexedDbStorage('gladoffice-versions-v1'),
  now = Date.now,
  createId = () => crypto.randomUUID(),
  maxPerFile = MAX_VERSIONS_PER_FILE,
  maxTotalBytes = MAX_TOTAL_BYTES,
}: {
  storage?: TransactionalStorage
  now?: () => number
  createId?: () => string
  /** the caps, smaller in tests */
  maxPerFile?: number
  maxTotalBytes?: number
} = {}) {
  const readIndex = async () => entriesOf(await storage.get<StoredIndex>('settings', INDEX)) ?? []

  /**
   * Read the index, change it and write it with its bytes in one transaction, so no other
   * record or forget works from the same old index; bytes the new index does not name (pruned,
   * forgotten, or left by an interrupted write) are deleted in it too.
   */
  const change = (
    plan: (index: VersionEntry[]) => {
      entries: VersionEntry[]
      added?: { entry: VersionEntry; bytes: Uint8Array }[]
    },
  ) =>
    storage.update<StoredIndex>({ store: 'settings', key: INDEX }, 'files', (stored, keys) => {
      const index = entriesOf(stored)
      // a newer version's index is never written over
      if (!index) return []
      const { entries, added = [] } = plan(index)
      const kept = new Set(entries.map((entry) => entry.id))
      const mutations: StorageMutation[] = [
        { store: 'settings', key: INDEX, value: { v: INDEX_VERSION, entries } },
      ]
      for (const { entry, bytes } of added)
        if (kept.has(entry.id)) mutations.push({ store: 'files', key: entry.id, value: bytes })
      for (const key of keys)
        if (!kept.has(key)) mutations.push({ store: 'files', key, delete: true })
      return mutations
    })

  const entryFor = (file: OfficeFile, savedAt: number, digest: string): VersionEntry => ({
    id: createId(),
    fileId: file.id,
    name: file.name,
    mimeType: file.mimeType,
    size: file.bytes.byteLength,
    savedAt,
    digest,
  })

  /** the oldest first; a file's beyond the per-file cap go, then any file's over the total cap */
  const prune = (entries: VersionEntry[]) => {
    const sorted = [...entries].sort((a, b) => a.savedAt - b.savedAt)
    const counts = new Map<string, number>()
    for (const entry of sorted) counts.set(entry.fileId, (counts.get(entry.fileId) ?? 0) + 1)
    const kept = sorted.filter((entry) => {
      const count = counts.get(entry.fileId)!
      if (count <= maxPerFile) return true
      counts.set(entry.fileId, count - 1)
      return false
    })
    let total = kept.reduce((sum, entry) => sum + entry.size, 0)
    while (total > maxTotalBytes) total -= kept.shift()!.size
    return kept
  }

  /**
   * Records still hashing or reading what they replaced: a forget waits for them, or one would
   * write a forgotten file's versions back after it (the transaction orders only the writes)
   */
  const underway = new Set<Promise<void>>()

  return {
    /**
     * Keep `saved` as its file's newest version, unless it equals that one; `replaced` (the
     * stored copy the save replaced) is kept first when it differs from that newest version.
     */
    async record(
      saved: OfficeFile,
      replaced?: Promise<OfficeFile | undefined>,
      /** the file a tab reopened on `saved` was editing: its versions become `saved`'s */
      from?: string,
    ): Promise<void> {
      const run = recordNow(saved, replaced, from)
      underway.add(run)
      try {
        await run
      } finally {
        underway.delete(run)
      }
    },
    /** the file's versions, newest first */
    async list(fileId: string): Promise<VersionEntry[]> {
      return (await readIndex())
        .filter((entry) => entry.fileId === fileId)
        .sort((a, b) => b.savedAt - a.savedAt)
    },
    /** a version as a file of its own: the file's id and the version's name, bytes and time */
    async read(entry: VersionEntry): Promise<OfficeFile | undefined> {
      const bytes = await storage.get<Uint8Array>('files', entry.id)
      return (
        bytes && {
          id: entry.fileId,
          name: entry.name,
          bytes,
          mimeType: entry.mimeType,
          lastModified: entry.savedAt,
        }
      )
    },
    /** remove every version of these files (Recent files › Remove, Clear history) */
    async forget(fileIds: string[]): Promise<void> {
      await Promise.allSettled([...underway])
      const gone = new Set(fileIds)
      await change((index) => ({ entries: index.filter((entry) => !gone.has(entry.fileId)) }))
    },
  }

  async function recordNow(
    saved: OfficeFile,
    replaced: Promise<OfficeFile | undefined> | undefined,
    from: string | undefined,
  ): Promise<void> {
    if (saved.bytes.byteLength > maxTotalBytes) return
    const at = now()
    // the digests first: a transaction cannot wait for them
    const read = await replaced?.catch(() => undefined)
    const before = read && from === read.id ? { ...read, id: saved.id } : read
    const usable = before?.id === saved.id && before.bytes.byteLength <= maxTotalBytes
    const [digest, old] = await Promise.all([
      contentDigest(saved.bytes),
      usable ? contentDigest(before.bytes) : undefined,
    ])
    await change((stored) => {
      const index = from
        ? stored.map((entry) => (entry.fileId === from ? { ...entry, fileId: saved.id } : entry))
        : stored
      const own = index
        .filter((entry) => entry.fileId === saved.id)
        .sort((a, b) => b.savedAt - a.savedAt)
      const newest = own[0]
      // what the save replaced, when it is not the newest version: the file as first opened,
      // or as another program left it since the last save here
      const keepReplaced = old !== undefined && old !== digest && old !== newest?.digest
      if (newest?.digest === digest && !keepReplaced) return { entries: index }
      const added: { entry: VersionEntry; bytes: Uint8Array }[] = []
      // a file's clock can be wrong: the copy it replaced is dated after the newest version
      // and before this save
      if (keepReplaced && before) {
        const after = newest ? newest.savedAt + 1 : -Infinity
        added.push({
          entry: entryFor(before, Math.min(Math.max(before.lastModified, after), at - 1), old),
          bytes: before.bytes,
        })
      }
      added.push({ entry: entryFor(saved, at, digest), bytes: saved.bytes })
      return { entries: prune([...index, ...added.map(({ entry }) => entry)]), added }
    })
  }
}

type VersionStore = ReturnType<typeof createVersionStore>

let shared: VersionStore | undefined
/** This page's store: its database opens on the first use. */
export const versionStore = (): VersionStore => (shared ??= createVersionStore())
