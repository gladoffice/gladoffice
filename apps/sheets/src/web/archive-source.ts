// SPDX-License-Identifier: Apache-2.0
import { MAX_ENTRY_BYTES, type XlsxWorkerClient, type SheetRows } from '@gladoffice/xlsx-wasm'

import {
  finishStreamingPlan,
  projectedXml,
  worksheetPaths,
  type StreamingEntrySource,
  type BrowserMutationPlan,
} from './streaming-save'

/** The worker client's archive operations; tests pass the in-process engine. */
type ArchiveClient = Pick<
  XlsxWorkerClient,
  'archiveManifest' | 'readEntries' | 'readSheetRows' | 'scanEntries' | 'saveArchive'
>

/** Small XML parts ride along with the first read, so the planner's many
 * sequential reads of them (rels, content types, workbook, styles) share one
 * worker round trip instead of copying the workbook to the worker for each. */
const PREFETCH_PART_BYTES = 256 * 1024
const PREFETCH_TOTAL_BYTES = 8 * 1024 * 1024

/** Only selected XML parts cross the worker boundary. Untouched compressed ZIP
 * members never round-trip through JavaScript or get recompressed on save. */
export async function browserEntrySource(
  client: ArchiveClient,
  bytes: Uint8Array,
): Promise<StreamingEntrySource> {
  const manifest = await client.archiveManifest(bytes)
  const byName = new Map(manifest.map((entry) => [entry.name, entry]))
  const cache = new Map<string, string>()
  // parts as written: the gateway reads the ones a save touches through its canonical
  // reader, which refuses what it cannot rewrite (spreadsheet.md, Canonical parts)
  const decode = (entry: { bytes: Uint8Array }) => new TextDecoder().decode(entry.bytes)
  let prefetch: string[] | undefined = []
  let budget = PREFETCH_TOTAL_BYTES
  for (const entry of manifest) {
    if (entry.uncompressedSize > PREFETCH_PART_BYTES || !/\.(xml|rels)$/.test(entry.name)) continue
    if ((budget -= entry.uncompressedSize) < 0) break
    prefetch.push(entry.name)
  }
  const projections = new Map<string, SheetRows>()
  const source: StreamingEntrySource = {
    prepareRows: async (rowsBySheet) => {
      if (![...byName.values()].some((entry) => entry.uncompressedSize > MAX_ENTRY_BYTES)) return
      const paths = await worksheetPaths(source)
      for (const [sheet, rows] of rowsBySheet) {
        const path = paths.get(sheet)
        if (!path || (byName.get(path)?.uncompressedSize ?? 0) <= MAX_ENTRY_BYTES) continue
        const parts = await client.readSheetRows(
          bytes,
          path,
          [...new Set(rows)].sort((a, b) => a - b),
        )
        projections.set(path, parts)
        cache.set(path, projectedXml(parts, path))
      }
    },
    finishPlan: (plan) => finishStreamingPlan(plan, projections),
    paths: async () => [...byName.keys()],
    has: async (name) => byName.has(name),
    canPatch: async (name) => (byName.get(name)?.uncompressedSize ?? 0) <= MAX_ENTRY_BYTES,
    containsText: async (name, needle) =>
      (await client.scanEntries(bytes, [name], needle)).includes(name),
    releaseText: (name) => {
      cache.delete(name)
    },
    readText: async (name) => {
      const cached = cache.get(name)
      if (cached !== undefined) return cached
      if (!byName.has(name)) throw new Error(`Workbook part ${name} is missing.`)
      if ((byName.get(name)?.uncompressedSize ?? 0) > MAX_ENTRY_BYTES)
        throw new Error(
          `${name} is too large to edit as a whole. Save cell edits separately or split the worksheet first.`,
        )
      const others = prefetch?.filter((other) => other !== name) ?? []
      prefetch = undefined
      const [entry, ...prefetched] = await client
        .readEntries(bytes, [name, ...others])
        .catch(() => client.readEntries(bytes, [name]))
      for (const part of prefetched) cache.set(part.name, decode(part))
      if (entry?.name !== name) throw new Error(`Workbook part ${name} could not be read.`)
      const content = decode(entry)
      cache.set(name, content)
      return content
    },
  }
  return source
}
export async function applyBrowserPlan(
  client: ArchiveClient,
  bytes: Uint8Array,
  plan: BrowserMutationPlan,
): Promise<Uint8Array> {
  const encoder = new TextEncoder()
  return client.saveArchive(bytes, {
    ...(plan.patches ? { patches: plan.patches } : {}),
    replacements: [...plan.replaced].map(([name, value]) => ({
      name,
      bytes: encoder.encode(value),
    })),
    additions: [...plan.added]
      .map(([name, value]) => ({ name, bytes: encoder.encode(value) }))
      .concat(
        [...plan.addedBinary].map(([name, value]) => ({ name, bytes: new Uint8Array(value) })),
      ),
    removals: [...plan.removedEntries],
  })
}
