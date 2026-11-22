// SPDX-License-Identifier: Apache-2.0
// The versions every save keeps, on this device (docs/spec/version-history.md).
import {
  IndexedDbStorage,
  type OfficeFile,
  type PlatformStorage,
  type StorageMutation,
} from '@gladoffice/platform'
import { contentDigest } from '../content-digest'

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

export function createVersionStore({
  storage = new IndexedDbStorage('gladoffice-versions-v1'),
  now = Date.now,
  createId = () => crypto.randomUUID(),
  maxPerFile = MAX_VERSIONS_PER_FILE,
  maxTotalBytes = MAX_TOTAL_BYTES,
}: {
  storage?: PlatformStorage
  now?: () => number
  createId?: () => string
  /** the caps, smaller in tests */
  maxPerFile?: number
  maxTotalBytes?: number
} = {}) {
  const readIndex = async () => (await storage.get<VersionEntry[]>('settings', INDEX)) ?? []

  /** the index with `entries` written, the bytes of `added` and the deletions of `dropped` */
  const write = (
    entries: VersionEntry[],
    added: { entry: VersionEntry; bytes: Uint8Array }[],
    dropped: VersionEntry[],
  ) => {
    const kept = new Set(entries.map((entry) => entry.id))
    const mutations: StorageMutation[] = [{ store: 'settings', key: INDEX, value: entries }]
    for (const { entry, bytes } of added)
      if (kept.has(entry.id)) mutations.push({ store: 'files', key: entry.id, value: bytes })
    for (const entry of dropped)
      if (!added.some((one) => one.entry.id === entry.id))
        mutations.push({ store: 'files', key: entry.id, delete: true })
    return storage.write(mutations)
  }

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

  return {
    /**
     * Keep `saved` as its file's newest version, unless it equals that one; on the file's
     * first version, `replaced` (the stored copy the save replaced) is kept first.
     */
    async record(saved: OfficeFile, replaced?: Promise<OfficeFile | undefined>): Promise<void> {
      if (saved.bytes.byteLength > maxTotalBytes) return
      const at = now()
      const [index, digest] = await Promise.all([readIndex(), contentDigest(saved.bytes)])
      const own = index
        .filter((entry) => entry.fileId === saved.id)
        .sort((a, b) => b.savedAt - a.savedAt)
      if (own[0]?.digest === digest) return
      const added: { entry: VersionEntry; bytes: Uint8Array }[] = []
      const before = own.length ? undefined : await replaced?.catch(() => undefined)
      if (before?.id === saved.id && before.bytes.byteLength <= maxTotalBytes) {
        const old = await contentDigest(before.bytes)
        // a file's clock can be wrong or in the future: the copy it replaced is older
        if (old !== digest)
          added.push({
            entry: entryFor(before, Math.min(before.lastModified, at - 1), old),
            bytes: before.bytes,
          })
      }
      added.push({ entry: entryFor(saved, at, digest), bytes: saved.bytes })
      const all = [...index, ...added.map(({ entry }) => entry)]
      const kept = prune(all)
      const ids = new Set(kept.map((entry) => entry.id))
      await write(
        kept,
        added,
        all.filter((entry) => !ids.has(entry.id)),
      )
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
      const index = await readIndex()
      const gone = new Set(fileIds)
      const dropped = index.filter((entry) => gone.has(entry.fileId))
      if (!dropped.length) return
      await write(
        index.filter((entry) => !gone.has(entry.fileId)),
        [],
        dropped,
      )
    },
  }
}

type VersionStore = ReturnType<typeof createVersionStore>

let shared: VersionStore | undefined
/** This page's store: its database opens on the first use. */
export const versionStore = (): VersionStore => (shared ??= createVersionStore())
