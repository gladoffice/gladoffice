// SPDX-License-Identifier: Apache-2.0
// Table references written as the cells they stand for: .xls has none, and LibreOffice writes
// #N/A for each (docs/spec/editors/spreadsheet.md, Through the office converter).
import { tagAttributes } from '@gladoffice/ooxml-repair/opc'
import JSZip from 'jszip'
import { parseAddress } from '../domain/cell-address'
import { decodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { listTableColumns, parseTablePart } from '../gateway/xlsx-structure'
import { editFormulaLocations } from './formula-locations'
import { areaText } from './move-references'
import { savedPartText, tablesOnSheet, type WorkbookReader } from './save-parts'
import { formatSheetQualifier } from './sheet-references'
import {
  editTableReferences,
  ownTableName,
  tableArea,
  tableRequest,
  withBrackets,
  withTableName,
} from './table-references'
import { workbookParts } from './workbook-parts'
import { editDefinedNameBodies } from './xlsx-workbook-xml'

/** The workbook with `$A$2:$A$9` for `Items[Cost]` and `$A4` for `Items[[#This Row],[Cost]]`; the
 *  same bytes when nothing names a table. */
export async function tablesAsCells(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes)
  const pkg: WorkbookReader = {
    paths: async () => Object.keys(zip.files),
    readText: async (path: string) =>
      savedPartText(await zip.file(path)!.async('string'), path, false),
  }
  const { sheets, workbook } = await workbookParts(pkg, { read: true })
  const tables = new Map<string, Awaited<ReturnType<typeof tableOf>>>()
  const tableOf = async (part: string, sheet: string) => {
    const xml = await pkg.readText(part)
    const { headerRows: headers, totalsRows: totals, ...area } = parseTablePart(xml)
    const columns = listTableColumns(xml).map(({ name }) => decodeXlsxEscapes(name).toLowerCase())
    return { sheet, area, headers, totals, columns }
  }
  for (const [sheet, path] of sheets)
    for (const [part, name] of await tablesOnSheet(pkg, path))
      tables.set(name.toLowerCase(), await tableOf(part, sheet))
  if (tables.size === 0) return bytes

  const isTable = (name: string) => tables.has(name.toLowerCase())
  const asCells = (formula: string, sheet?: string, row?: number) =>
    editTableReferences(withBrackets(formula, isTable), (name, asked) => {
      const table = tables.get(name.toLowerCase())
      if (!table) return undefined
      const { parts, columns } = tableRequest(asked)
      const { area, headers, totals } = table
      const at = columns.map((column) => area.startColumn + table.columns.indexOf(column))
      if (at.some((column) => column < area.startColumn)) return '#REF!'
      const ofRow = parts.includes('#this row')
      if (ofRow && row === undefined) return undefined
      const cells = tableArea(table, ofRow ? [] : parts, at)
      if (cells === undefined) return undefined
      if (cells === null) return '#REF!'
      if (ofRow) {
        if (row! < area.startRow + headers || row! > area.endRow - totals) return '#VALUE!'
        Object.assign(cells, { startRow: row, endRow: row })
      }
      // the row stays relative, as a shared formula's other cells read their own
      const text = areaText(cells).replace(ofRow ? /[A-Z]+/g : /[A-Z]+|\d+/g, '$$$&')
      return sheet === table.sheet ? text : `${formatSheetQualifier(table.sheet)}!${text}`
    })

  let changed = false
  const write = (path: string, was: string, now: string) => {
    if (now === was) return
    changed = true
    zip.file(path, now)
  }
  for (const [sheet, path] of sheets) {
    const xml = await pkg.readText(path)
    const own = [...tables].flatMap(([name, table]) =>
      table.sheet === sheet ? [{ name, range: table.area }] : [],
    )
    const edited = editFormulaLocations(xml, (text, kind, start) => {
      if (kind === 'location') return text
      // a worksheet cell's formula is its first child (CT_Cell)
      const tag = start === undefined ? '' : xml.slice(xml.lastIndexOf('<', start - 1), start)
      const ref = /^<(?:[\w.-]+:)?c\s/.test(tag) && tagAttributes(tag).get('r')
      const cell = ref ? parseAddress(ref) : undefined
      const name = cell && ownTableName(cell, own)
      return asCells(name ? withTableName(text, name) : text, sheet, cell?.row)
    })
    write(path, xml, edited)
  }
  const xml = await pkg.readText(workbook)
  write(
    workbook,
    xml,
    editDefinedNameBodies(xml, (formula) => asCells(formula)),
  )
  return changed ? zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) : bytes
}
