// SPDX-License-Identifier: Apache-2.0
// A PivotTable over a whole table names the table, as Excel writes it, so that the table's new rows
// are in its source (docs/spec/editors/spreadsheet-screen.md, A new PivotTable).
import { setAttribute, spliceSpans } from '@gladoffice/ooxml-repair/opc'
import type { EntrySource, SheetStructuralOps } from '../gateway/xlsx-gateway'
import { parseTablePart } from '../gateway/xlsx-structure'
import { areaText } from './move-references'
import { sheetSource } from './pivot-cache-source'
import { tableSource } from './pivot-fields'
import {
  partsNamedBy,
  savedParts,
  tablesOnSheet,
  type SavePackage,
  type WorkbookReader,
} from './save-parts'
import { pivotSourceAfter } from './sheet-positions'

interface Table {
  readonly name: string
  readonly sheet: string
  readonly sheetPath: string
  readonly ref: string
}

/** The tables that can be a source, by part, each with the area it is then. */
async function tableSources(reader: WorkbookReader): Promise<Map<string, Table>> {
  const found = new Map<string, Table>()
  for (const [sheet, sheetPath] of (await savedParts(reader)).sheets)
    for (const [part, name] of await tablesOnSheet(reader, sheetPath)) {
      const { headerRows, totalsRows, ...area } = parseTablePart(await reader.readText(part))
      const source = tableSource(area, headerRows, totalsRows)
      if (source) found.set(part, { name, sheet, sheetPath, ref: areaText(source) })
    }
  return found
}

const same = (one = '', other = '') => one.toLowerCase() === other.toLowerCase()

/** The part of the table a cache reads: the one it names, or the one its cells are. */
function tableOf(cacheXml: string, tables: ReadonlyMap<string, Table>): string | undefined {
  const source = sheetSource(cacheXml)?.attributes
  if (!source) return undefined
  const [name, sheet, ref] = ['name', 'sheet', 'ref'].map((key) => source.get(key))
  return [...tables].find(([, table]) =>
    ref
      ? same(table.sheet, sheet) && same(table.ref, ref.replaceAll('$', ''))
      : same(table.name, name),
  )?.[0]
}

/**
 * The last word on the sources, when every table and every cache is what it stays. The table of a
 * cache of the file is the one it read before this save, by its part: names and places are free for
 * another table once it is renamed, moved or made a range. A source that is an area keeps it while it
 * is still that of its table; one whose table is gone gets the area.
 */
export async function settlePivotSources(
  pkg: SavePackage & { removedPaths(): readonly string[] },
  before: EntrySource,
  structuralOps: readonly SheetStructuralOps[],
  touched: Set<string>,
): Promise<void> {
  if (touched.size === 0) return
  const caches = await partsNamedBy(pkg, 'pivotCacheDefinition')
  if (caches.size === 0) return
  // the opened file has no `strict` of its own: a save that writes no values must not refuse it here
  const was = await tableSources({ ...before, strict: pkg.strict !== false })
  const now = await tableSources(pkg)
  const { sheets } = await savedParts(pkg)
  const removed = new Set(pkg.removedPaths())
  for (const path of caches) {
    const xml = await pkg.readText(path)
    const source = sheetSource(xml)
    if (!source) continue
    const old = (await before.has(path)) ? await before.readText(path) : undefined
    const part = old === undefined ? tableOf(xml, now) : tableOf(old, was)
    if (part === undefined) continue
    const named = !source.attributes.get('ref')
    const table = removed.has(part) ? undefined : now.get(part)
    let change: Record<string, string | undefined>
    if (table) {
      const wasArea = old !== undefined && sheetSource(old)!.attributes.get('ref')
      if (wasArea && !named && tableOf(xml, now) === part) continue
      change = { ref: undefined, sheet: undefined, name: table.name }
    } else {
      if (!named || !removed.has(part)) continue
      const { sheetPath, ref } = was.get(part)!
      // the sheet may have a new name too
      const sheet = [...sheets].find(([, at]) => at === sheetPath)?.[0]
      if (sheet === undefined) continue
      const ops = structuralOps.flatMap((one) => (same(one.sheetName, sheet) ? one.ops : []))
      change = { name: undefined, ref: pivotSourceAfter(ref, ops), sheet }
    }
    const { start, contentStart: end } = source
    const open = xml.slice(start, end)
    const text = Object.entries(change).reduce((tag, one) => setAttribute(tag, ...one), open)
    if (text === open) continue
    pkg.write(path, spliceSpans(xml, [{ start, end, text }]))
    touched.add(path)
  }
}
