// SPDX-License-Identifier: Apache-2.0
// A table's header cell and its column's name are one text, or Excel repairs the file
// (docs/spec/editors/spreadsheet.md, Table headers).
import { tagAttributes } from '@gladoffice/ooxml-repair/opc'
import * as numfmt from 'numfmt'
import {
  readHeaderCellText,
  readSharedStrings,
  renameTableColumn,
  writeHeaderCellText,
  type CellEdit,
  type EntrySource,
} from '../gateway/xlsx-gateway'
import { takeColumnName } from './excel-limits'
import { decodeXlsxEscapes, encodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { listTableColumns, parseTablePart } from '../gateway/xlsx-structure'
import { columnLabel, parseAddress, type RangeBounds } from '../domain/cell-address'
import { cellTagBefore, editFormulaLocations } from './formula-locations'
import { partsNamedBy, tablesOnSheet, worksheetPartPaths, type SavePackage } from './save-parts'
import {
  asItem,
  editItems,
  editTableReferences,
  itemName,
  ownTableName,
  tableRequest,
} from './table-references'
import { editDefinedNameBodies } from './xlsx-workbook-xml'

/** table name → old column name → new one, null when it is deleted; the keys in lower case */
export type ColumnRenames = ReadonlyMap<string, ReadonlyMap<string, string | null>>

/** The formula with `Table[Old]`, `Table[@Old]`, `Table[[#This Row],[Old]]`… naming the new columns,
 *  and `#REF!` for a reference to a deleted one, as Excel writes it: it repairs a file whose formula
 *  names a column that is not there. */
export function renameColumnsInFormula(formula: string, renames: ColumnRenames, own = ''): string {
  const rename = (table: string, asked: string) => {
    const columns = renames.get((table || own).toLowerCase())
    if (!columns) return undefined
    if (tableRequest(asked).columns.some((column) => columns.get(column) === null)) return '#REF!'
    // [#All], [#This Row]: no column
    const renamed = (item: string) =>
      item.startsWith('#') ? undefined : (columns.get(itemName(item).toLowerCase()) ?? undefined)
    const items = editItems(asked, (item) => {
      const next = renamed(item)
      return next === undefined ? item : asItem(next)
    })
    if (items !== undefined) return `${table}[${items}]`
    const row = asked.startsWith('@') ? '@' : ''
    const next = renamed(asked.slice(row.length))
    if (next === undefined) return undefined
    const plain = row ? /^[\p{L}\p{N}_]+$/u : /^[\p{L}\p{N}_ ]+$/u
    return `${table}[${row}${plain.test(next) ? next : `[${asItem(next)}]`}]`
  }
  return editTableReferences(formula, rename, own !== '')
}

/** What a save wrote on one sheet; `moved` when cells moved by themselves there. */
export interface WrittenCells {
  readonly path: string
  readonly edits: readonly CellEdit[]
  readonly fills: readonly {
    startRow: number
    endRow: number
    startColumn: number
    endColumn: number
  }[]
  readonly moved: boolean
}

/// Names every table column by its header cell where the save wrote one: as text,
/// unique and never empty, as Excel does. A column named anew keeps its formulas, as when two
/// headers were typed the other way round; where a block moved, a name that still stands over
/// a column of the table keeps them instead. What names a deleted column reads #REF!.
/// Returns the edit for the workbook's defined names.
export async function syncTableHeaders(
  pkg: SavePackage,
  source: Pick<EntrySource, 'has' | 'readText' | 'canPatch' | 'containsText'>,
  sheets: readonly WrittenCells[],
  touched: Set<string>,
  made: ReadonlySet<string> = new Set(),
): Promise<(workbookXml: string) => string> {
  const renames = new Map<string, Map<string, string | null>>()
  const tableNames = new Map<string, string>()
  type Table = { name: string; range: RangeBounds }
  const bySheet = new Map<string, Table[]>()
  const namesIn = (xml: string) =>
    listTableColumns(xml).map(({ name }) => decodeXlsxEscapes(name).toLowerCase())
  const columnsOfOrigin = async (left: readonly string[]) => {
    for (const part of await partsNamedBy(pkg, 'table')) {
      const names = (await source.has(part)) ? namesIn(await source.readText(part)) : []
      if (names.length > left.length && left.every((name) => names.includes(name))) return names
    }
    return []
  }
  for (const { path, edits, fills, moved } of sheets) {
    const tables: Table[] = []
    bySheet.set(path, tables)
    for (const [part, tableName] of await tablesOnSheet(pkg, path)) {
      let tableXml = await pkg.readText(part)
      const left = namesIn(tableXml)
      // laid by this save, its cells may have moved in the one before (save-actions.ts, two phases)
      const added = !(await source.has(part))
      // a copied sheet's table had all columns of the one it was copied from
      const before = added ? await columnsOfOrigin(left) : namesIn(await source.readText(part))
      const deleted = before.filter((name) => !left.includes(name))
      if (deleted.length > 0)
        renames.set(tableName.toLowerCase(), new Map(deleted.map((name) => [name, null])))
      const range = parseTablePart(tableXml)
      tableNames.set(part, tableName)
      tables.push({ name: tableName, range })
      const { headerRows, startRow: row, startColumn } = range
      if (headerRows === 0) continue
      const typed = edits.filter((edit) => edit.writeValue && edit.row === row)
      const filled = fills.filter((fill) => fill.startRow <= row && row <= fill.endRow)
      if (typed.length + filled.length === 0 && !moved && !added) continue
      let sheetXml = await pkg.readText(path)
      const sharedStrings = await readSharedStrings(pkg)
      const columns = listTableColumns(tableXml).map(({ id, name }, index) => {
        const column = startColumn + index
        const written =
          moved ||
          typed.some((edit) => edit.column === column) ||
          filled.some((fill) => fill.startColumn <= column && column <= fill.endColumn)
        const cell = `${columnLabel(column)}${row + 1}`
        const header =
          written || added ? readHeaderCellText(sheetXml, cell, sharedStrings) : undefined
        const old = decodeXlsxEscapes(name)
        // a formula's result is not known here: the cell and the name stay, and so does a number
        // nobody typed, whose format is not known either
        const same =
          !header ||
          header.kind === 'opaque' ||
          (header.kind === 'text' && (header.plain ? header.text === old : !written))
        return { id, column, cell, header, old, same, written, name: old }
      })
      const dragged = moved || columns.some(({ same, written }) => !same && !written)
      const taken = new Set(columns.flatMap((c) => (c.same ? [c.old.toLowerCase()] : [])))
      for (const entry of columns) {
        const { header, column, cell } = entry
        if (entry.same || !header || header.kind === 'opaque') continue
        const shown = header.kind === 'text' ? header : { text: '', plain: false }
        let { text } = shown
        const pattern = typed.filter((edit) => edit.column === column).at(-1)?.style?.numberFormat
        if (pattern && !shown.plain && text !== '' && Number.isFinite(Number(text)))
          text = numfmt.format(pattern, Number(text), { throws: false })
        entry.name = takeColumnName(text, taken)
        if (!shown.plain || entry.name !== shown.text)
          sheetXml = writeHeaderCellText(sheetXml, cell, entry.name)
        if (entry.name === entry.old) continue
        // an attribute cannot hold a line break
        const attribute = encodeXlsxEscapes(entry.name)
          .replaceAll('\n', () => '_x000a_')
          .replaceAll('\t', () => '_x0009_')
        tableXml = renameTableColumn(tableXml, entry.id, attribute)
      }
      if (columns.every((entry) => entry.same)) continue
      pkg.write(path, sheetXml)
      pkg.write(part, tableXml)
      touched.add(path).add(part)
      // no formula of the file names a table made since: what a header is called now goes first,
      // as on the screen (sheets: table-references.ts, forEngine)
      const nowFirst = dragged || made.has(tableName.toLowerCase())
      const named = columns.filter(
        ({ old, name }) => name !== old && !(nowFirst && taken.has(old.toLowerCase())),
      )
      const entries = [
        ...deleted
          // typed over another column: the formulas mean that one now
          .filter((name) => !columns.some((column) => column.name.toLowerCase() === name))
          .map((name) => [name, null] as const),
        ...named.map((entry) => [entry.old.toLowerCase(), entry.name] as const),
      ]
      renames.delete(tableName.toLowerCase())
      if (entries.length > 0) renames.set(tableName.toLowerCase(), new Map(entries))
    }
  }
  if (renames.size === 0) return (workbookXml) => workbookXml
  const paths = [...(await worksheetPartPaths(pkg)), ...sheets.map((sheet) => sheet.path)]
  for (const path of new Set([...paths, ...(await partsNamedBy(pkg, 'table'))])) {
    // of a large sheet the save holds only the rows it edits: the file itself is asked
    if (source.canPatch && !(await source.canPatch(path))) {
      for (const [table, columns] of renames) {
        // the name of a deleted column stays there: it says as little as #REF! would
        const renamed = [...columns.values()].some((name) => name !== null)
        if (renamed && (await source.containsText?.(path, `${table}[`)))
          throw new Error(
            `${path} names a column of "${table}" but is too large to rewrite: renaming that header cannot be saved.`,
          )
      }
      continue
    }
    const xml = await pkg.readText(path)
    if (!xml.includes('[')) continue
    const tables = bySheet.get(path)
    const renamed = editFormulaLocations(xml, (text, kind, start) => {
      if (kind === 'location' || !text.includes('[')) return text
      let own = tableNames.get(path)
      if (tables?.length && start !== undefined) {
        const tag = cellTagBefore(xml, start)
        const ref = tag && tagAttributes(tag).get('r')
        if (ref) own = ownTableName(parseAddress(ref), tables)
      }
      return renameColumnsInFormula(text, renames, own)
    })
    if (renamed === xml) continue
    pkg.write(path, renamed)
    touched.add(path)
  }
  return (workbookXml) =>
    editDefinedNameBodies(workbookXml, (formula) => renameColumnsInFormula(formula, renames))
}
