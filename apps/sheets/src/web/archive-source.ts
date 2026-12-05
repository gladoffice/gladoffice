// SPDX-License-Identifier: Apache-2.0
import { MAX_ENTRY_BYTES, type XlsxWorkerClient, type SheetRows } from '@gladoffice/xlsx-wasm'
import { FormulaResultsError } from '@gladoffice/xlsx-gateway/gateway/formula-results'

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
  | 'archiveManifest'
  | 'readEntries'
  | 'readSheetRows'
  | 'scanEntries'
  | 'arrayRanges'
  | 'saveArchive'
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
  /** the size past which a worksheet is read in rows; tests lower it */
  wholePartBytes = MAX_ENTRY_BYTES,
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
    prepareRows: async (rowsBySheet, values) => {
      if (![...byName.values()].some((entry) => entry.uncompressedSize > wholePartBytes)) return
      const paths = await worksheetPaths(source)
      for (const [sheet, rows] of rowsBySheet) {
        const path = paths.get(sheet)
        if (!path || (byName.get(path)?.uncompressedSize ?? 0) <= wholePartBytes) continue
        // Codex review 13: a value written into an array formula's range (its anchor or a
        // cell it fills) would leave the array's other results as literals, and only the whole
        // part shows where the ranges lie: such an edit on a large worksheet refuses
        const cells = values?.get(sheet)
        if (cells?.length) {
          const ranges = (await client.arrayRanges(bytes, path)).flatMap((ref) => {
            const area = rangeOf(ref)
            return area ? [area] : []
          })
          // the cells by row, each range looking only at the cells of its rows
          const sorted = [...cells].sort((x, y) => x.row - y.row)
          const firstAt = (row: number) => {
            let low = 0
            let high = sorted.length
            while (low < high) {
              const middle = (low + high) >> 1
              if (sorted[middle]!.row < row) low = middle + 1
              else high = middle
            }
            return low
          }
          let hit: { row: number; column: number } | undefined
          for (const area of ranges) {
            for (let i = firstAt(area.top); i < sorted.length && sorted[i]!.row <= area.bottom; i++)
              if (sorted[i]!.column >= area.left && sorted[i]!.column <= area.right) hit = sorted[i]
            if (hit) break
          }
          if (hit)
            throw new FormulaResultsError(
              path,
              `is too large to change a value inside an array formula safely (${sheet}, row ${hit.row + 1}); edit it in Excel or split the worksheet first`,
            )
        }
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
    canPatch: async (name) => (byName.get(name)?.uncompressedSize ?? 0) <= wholePartBytes,
    containsText: async (name, needle) =>
      (await client.scanEntries(bytes, [name], needle)).includes(name),
    releaseText: (name) => {
      cache.delete(name)
    },
    readText: async (name) => {
      const cached = cache.get(name)
      if (cached !== undefined) return cached
      if (!byName.has(name)) throw new Error(`Workbook part ${name} is missing.`)
      if ((byName.get(name)?.uncompressedSize ?? 0) > wholePartBytes)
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

/** "B2:C4" as 0-based rows and columns; undefined when it is no range. */
function rangeOf(ref: string) {
  const [from, to = from] = ref.split(':').map((cell) => {
    const match = /^\$?([A-Za-z]{1,3})\$?([0-9]+)$/.exec(cell.trim())
    if (!match) return undefined
    let column = 0
    for (const letter of match[1]!.toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64
    return { row: Number(match[2]) - 1, column: column - 1 }
  })
  if (!from || !to) return undefined
  return {
    top: Math.min(from.row, to.row),
    bottom: Math.max(from.row, to.row),
    left: Math.min(from.column, to.column),
    right: Math.max(from.column, to.column),
  }
}
