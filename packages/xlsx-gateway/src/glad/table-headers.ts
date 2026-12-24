// SPDX-License-Identifier: Apache-2.0
// A table's header cell and its column's name are one text, or Excel repairs the file
// (docs/spec/editors/spreadsheet.md, Table headers).
import * as numfmt from 'numfmt'
import {
  readHeaderCellText,
  readSharedStrings,
  renameTableColumn,
  uniqueTableColumnName,
  writeHeaderCellText,
  type CellEdit,
  type EntrySource,
} from '../gateway/xlsx-gateway'
import { decodeXlsxEscapes, encodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { listTableColumns, parseTablePart } from '../gateway/xlsx-structure'
import { columnLabel } from '../domain/cell-address'
import { editFormulaLocations } from './formula-locations'
import { partsNamedBy, tablesOnSheet, worksheetPartPaths, type SavePackage } from './save-parts'
import { editDefinedNameBodies } from './xlsx-workbook-xml'

/** table name → old column name → new one; the keys in lower case */
export type ColumnRenames = ReadonlyMap<string, ReadonlyMap<string, string>>

const ITEM = String.raw`(?:'[\s\S]|[^[\]'])*`
// a string literal and a quoted sheet name are matched to be stepped over
const TOKENS = new RegExp(
  String.raw`"[^"]*"|'(?:[^']|'')*'|([\p{L}_\\][\p{L}\p{N}_.\\]*)?\[((?:'[\s\S]|[^[\]']|\[${ITEM}\])*)\]`,
  'gu',
)

/** The formula with `Table[Old]`, `Table[@Old]`, `Table[[#This Row],[Old]]`… naming the new columns. */
export function renameColumnsInFormula(formula: string, renames: ColumnRenames): string {
  return formula.replace(TOKENS, (match, table?: string, inside?: string, at?: number) => {
    const columns = table === undefined ? undefined : renames.get(table.toLowerCase())
    // after a '!' the name is another workbook's
    if (!columns || inside === undefined || formula[Number(at) - 1] === '!') return match
    // [#All], [#This Row]: no column
    const renamed = (item: string) =>
      item.startsWith('#') ? undefined : columns.get(item.replace(/'([\s\S])/g, '$1').toLowerCase())
    const escaped = (name: string) => name.replace(/[[\]#'@]/g, "'$&")
    if (inside.replace(/'[\s\S]/g, '').includes('[')) {
      const items = inside.replace(new RegExp(String.raw`\[(${ITEM})\]`, 'g'), (item, name) => {
        const next = renamed(name)
        return next === undefined ? item : `[${escaped(next)}]`
      })
      return `${table}[${items}]`
    }
    const row = inside.startsWith('@') ? '@' : ''
    const next = renamed(inside.slice(row.length))
    if (next === undefined) return match
    const plain = row ? /^[\p{L}\p{N}_]+$/u : /^[\p{L}\p{N}_ ]+$/u
    return `${table}[${row}${plain.test(next) ? next : `[${escaped(next)}]`}]`
  })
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
/// a column of the table keeps them instead.
/// Returns the edit for the workbook's defined names.
export async function syncTableHeaders(
  pkg: SavePackage,
  source: Pick<EntrySource, 'canPatch' | 'containsText'>,
  sheets: readonly WrittenCells[],
  touched: Set<string>,
): Promise<(workbookXml: string) => string> {
  const renames = new Map<string, Map<string, string>>()
  for (const { path, edits, fills, moved } of sheets) {
    for (const [part, tableName] of await tablesOnSheet(pkg, path)) {
      let tableXml = await pkg.readText(part)
      const { headerRows, startRow: row, startColumn } = parseTablePart(tableXml)
      if (headerRows === 0) continue
      const typed = edits.filter((edit) => edit.writeValue && edit.row === row)
      const filled = fills.filter((fill) => fill.startRow <= row && row <= fill.endRow)
      if (typed.length + filled.length === 0 && !moved) continue
      let sheetXml = await pkg.readText(path)
      const sharedStrings = await readSharedStrings(pkg)
      const columns = listTableColumns(tableXml).map(({ id, name }, index) => {
        const column = startColumn + index
        const written =
          moved ||
          typed.some((edit) => edit.column === column) ||
          filled.some((fill) => fill.startColumn <= column && column <= fill.endColumn)
        const cell = `${columnLabel(column)}${row + 1}`
        const header = written ? readHeaderCellText(sheetXml, cell, sharedStrings) : undefined
        const old = decodeXlsxEscapes(name)
        // a formula's result is not known here: the cell and the name stay
        const same =
          !header ||
          header.kind === 'opaque' ||
          (header.kind === 'text' && header.plain && header.text === old)
        return { id, column, cell, header, old, same, name: old }
      })
      const taken = new Set(columns.flatMap((c) => (c.same ? [c.old.toLowerCase()] : [])))
      for (const entry of columns) {
        const { header, column, cell } = entry
        if (entry.same || !header || header.kind === 'opaque') continue
        const shown = header.kind === 'text' ? header : { text: '', plain: false }
        let { text } = shown
        const pattern = typed.filter((edit) => edit.column === column).at(-1)?.style?.numberFormat
        if (pattern && !shown.plain && text !== '' && Number.isFinite(Number(text)))
          text = numfmt.format(pattern, Number(text), { throws: false })
        for (let n = 1; text === ''; n += 1) if (!taken.has(`column${n}`)) text = `Column${n}`
        entry.name = uniqueTableColumnName(text, taken, '')
        taken.add(entry.name.toLowerCase())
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
      const named = columns.filter(
        ({ old, name }) => name !== old && !(moved && taken.has(old.toLowerCase())),
      )
      if (named.length > 0)
        renames.set(
          tableName.toLowerCase(),
          new Map(named.map((entry) => [entry.old.toLowerCase(), entry.name])),
        )
    }
  }
  if (renames.size === 0) return (workbookXml) => workbookXml
  const paths = [...(await worksheetPartPaths(pkg)), ...sheets.map((sheet) => sheet.path)]
  for (const path of new Set([...paths, ...(await partsNamedBy(pkg, 'table'))])) {
    // of a large sheet the save holds only the rows it edits: the file itself is asked
    if (source.canPatch && !(await source.canPatch(path))) {
      for (const table of renames.keys())
        if (await source.containsText?.(path, `${table}[`))
          throw new Error(
            `${path} names a column of "${table}" but is too large to rewrite: renaming that header cannot be saved.`,
          )
      continue
    }
    const xml = await pkg.readText(path)
    if (!xml.includes('[')) continue
    const renamed = editFormulaLocations(xml, (text, kind) =>
      kind === 'location' ? text : renameColumnsInFormula(text, renames),
    )
    if (renamed === xml) continue
    pkg.write(path, renamed)
    touched.add(path)
  }
  return (workbookXml) =>
    editDefinedNameBodies(workbookXml, (formula) => renameColumnsInFormula(formula, renames))
}
