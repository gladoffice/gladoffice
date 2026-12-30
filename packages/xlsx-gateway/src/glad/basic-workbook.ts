// SPDX-License-Identifier: Apache-2.0
// Reading a workbook's cells, not to save it: its parts are taken as they are.
import JSZip from 'jszip'
import type { WorksheetState } from '../domain/workbook.types'
import {
  canonicalEntryName,
  isMissingPartError,
  parseWorksheetCells,
  readSharedStrings,
  XLSX_ZIP_LIMITS,
  type EntrySource,
  type ImportedXlsx,
} from '../gateway/xlsx-gateway'
import { normalizeOoxmlPartPrefix } from '../gateway/xlsx-namespace'
import { inferWorksheetAddresses, materializeSharedFormulaGroups } from '../gateway/xlsx-structure'
import { checkedEntryBytes } from './entry-bytes'
import { workbookParts } from './workbook-parts'

export async function readWorkbook(stored: EntrySource): Promise<ImportedXlsx> {
  const source: EntrySource = {
    ...stored,
    readText: async (path) => normalizeOoxmlPartPrefix(await stored.readText(path)),
  }
  const sharedStrings = await readSharedStrings(source)
  const sheets: WorksheetState[] = []
  const sheetNamesById: Record<string, string> = {}
  // the resolver's sheet list, never a pattern of its own (Codex reviews 13 and 14)
  const parts = await workbookParts(source, { read: true })
  for (const name of parts.names) {
    const number = parts.sheetIds.get(name)
    const path = parts.sheets.get(name)
    if (!name || !number || path === undefined) continue
    let xml: string
    try {
      xml = await source.readText(path)
    } catch (error) {
      // a missing part drops only its sheet
      if (isMissingPartError(error)) continue
      throw error
    }
    const id = `sheet-${number}`
    // only the first cell of a shared formula has its text: the others would read as values
    const written = materializeSharedFormulaGroups(
      inferWorksheetAddresses(xml),
      () => true,
      () => false,
      'cached-value',
    )
    sheets.push({ id, name, cells: parseWorksheetCells(written, sharedStrings) })
    sheetNamesById[id] = name
  }
  if (sheets.length === 0) throw new Error('Workbook contains no readable worksheets.')
  return { snapshot: { revision: 0, sheets }, sheetNamesById }
}

// as JSZip's text reader decodes (a byte order mark kept)
const UTF8 = new TextDecoder('utf-8', { ignoreBOM: true })

/** The parts of a workbook for a reader that opens only a few: only those are inflated, and each
 *  one's checksum is looked at then (Codex reviews 15 and 16). */
export async function lazyEntrySource(buffer: Buffer): Promise<EntrySource> {
  const zip = await JSZip.loadAsync(buffer)
  const stored = Object.entries(zip.files)
  if (stored.length > XLSX_ZIP_LIMITS.maxParts)
    throw new Error('Workbook contains too many ZIP entries.')
  const entries = new Map<string, () => Promise<Uint8Array>>()
  const renamed: [string, string][] = []
  for (const [path, file] of stored) {
    const name = canonicalEntryName(path)
    if (name === null) throw new Error('Workbook contains an unsafe ZIP path.')
    if (file.dir) continue
    if (name === path) entries.set(path, () => checkedEntryBytes(file, path))
    else if (name) renamed.push([path, name])
  }
  for (const [path, name] of renamed) {
    if (entries.has(name)) continue
    const bytes = await checkedEntryBytes(zip.files[path]!, path)
    entries.set(name, async () => bytes)
  }
  return {
    paths: async () => [...entries.keys()],
    has: async (path) => entries.has(path),
    readText: async (path) =>
      UTF8.decode(await (entries.get(path)?.() ?? checkedEntryBytes(null, path))),
  }
}
