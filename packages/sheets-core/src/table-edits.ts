// SPDX-License-Identifier: Apache-2.0
/// Where a table row or column edit lands (docs/spec/sheets-agent.md, A file's own tables,
/// shapes and visuals): the editor's assistant and the CLI insert or delete whole sheet rows
/// and columns at the index placed here, and keep the table's new area.
import { parseRange, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import type {
  MoveRangeOperation,
  WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { holds } from '@gladoffice/xlsx-gateway/glad/move-references'
import { freeName } from './free-name'

export function tableMoveError(
  move: MoveRangeOperation,
  tablesOn: (
    sheet: string,
  ) => { name: string; area: RangeBounds | undefined; headers: number; totals: number }[],
  before: readonly WorkbookOperation[],
  names: string[],
) {
  if (!move.sourceSheetId || move.sourceSheetId === move.sheetId) return
  let tables = tablesOn(move.sourceSheetId)
  const from = parseRange(move.source)
  for (const op of before) {
    if (op.op === 'delete_table' && op.sheetId === move.sourceSheetId)
      tables = tables.filter((t) => t.name.toLowerCase() !== op.tableName.toLowerCase())
    if (op.op !== 'add_table') continue
    const name = op.name ?? freeName('Table', names)
    names.push(name)
    if (op.sheetId === move.sourceSheetId)
      tables.push({ name, area: parseRange(op.range), headers: 1, totals: 0 })
  }
  for (const { name, area, headers, totals } of tables) {
    if (!area || !areasOverlap(from, area)) continue
    const header = headers && from.startRow < area.startRow + headers
    const total = totals && from.endRow > area.endRow - totals
    if (header || total || holds(from, area))
      return `Moving these cells to another sheet would leave table "${name}" behind. Use copyRange to keep the original table.`
  }
}

/// A table's area with its header and totals rows (Excel's defaults: one header, no totals).
export interface TableArea extends RangeBounds {
  readonly headerRows?: number
  readonly totalsRows?: number
}

export interface TableEdit {
  /// 0-based sheet row or column to insert before, or the first one to delete
  readonly index: number
  readonly count: number
  /// the table's area after the edit
  readonly area: RangeBounds
  /// rows or columns inserted past the table's end: the sheet insert alone does not grow it
  readonly append: boolean
}

export class TableEditError extends Error {}

const areaOf = (table: TableArea): RangeBounds => ({
  startRow: table.startRow,
  endRow: table.endRow,
  startColumn: table.startColumn,
  endColumn: table.endColumn,
})

function dataRows(table: TableArea): { first: number; count: number } {
  const first = table.startRow + (table.headerRows ?? 1)
  return { first, count: table.endRow - (table.totalsRows ?? 0) - first + 1 }
}

/// The row whose formula a calculated column gets in rows added before sheet row `index`, numbered
/// as before they were added: the data row above them, else the one below. One further away may be
/// an exception.
export function calculatedSource(
  table: TableArea,
  index: number,
  hasFormula: (row: number) => boolean,
): number | undefined {
  const { first, count } = dataRows(table)
  return [index - 1, index].find((row) => row >= first && row < first + count && hasFormula(row))
}

export function tableRowCopies(area: RangeBounds, source: number, at: number, count: number) {
  const row = (r: number) => ({ ...areaOf(area), startRow: r, endRow: r })
  const from = row(source < at ? source : source + count)
  return Array.from({ length: count }, (_, i) => ({ from, to: row(at + i), transpose: false }))
}

/// addTableRow: `row` is 1-based in the data area; omitted, after the last data row.
export function tableRowsInsert(
  table: TableArea,
  row: number | undefined,
  count: number,
): TableEdit {
  const data = dataRows(table)
  const at = row ?? data.count + 1
  if (at < 1 || at > data.count + 1) {
    throw new TableEditError(`row ${at} is outside the table's ${data.count} data rows`)
  }
  const index = data.first + at - 1
  return {
    index,
    count,
    area: { ...areaOf(table), endRow: table.endRow + count },
    append: index > table.endRow,
  }
}

/// deleteTableRow: `row` is 1-based in the data area; the table keeps one data row.
export function tableRowsDelete(table: TableArea, row: number, count: number): TableEdit {
  const data = dataRows(table)
  if (row < 1 || row + count - 1 > data.count) {
    throw new TableEditError(
      `rows ${row}-${row + count - 1} are outside the table's ${data.count} data rows`,
    )
  }
  if (count >= data.count) throw new TableEditError('a table keeps at least one data row')
  return {
    index: data.first + row - 1,
    count,
    area: { ...areaOf(table), endRow: table.endRow - count },
    append: false,
  }
}

/// addTableColumn: `column` is 1-based in the table; omitted, after the last column.
export function tableColumnsInsert(
  table: TableArea,
  column: number | undefined,
  count: number,
): TableEdit {
  const width = table.endColumn - table.startColumn + 1
  const at = column ?? width + 1
  if (at < 1 || at > width + 1) {
    throw new TableEditError(`column ${at} is outside the table's ${width} columns`)
  }
  const index = table.startColumn + at - 1
  return {
    index,
    count,
    area: { ...areaOf(table), endColumn: table.endColumn + count },
    append: index > table.endColumn,
  }
}

/// deleteTableColumn: `column` is 1-based in the table; the table keeps one column.
export function tableColumnsDelete(table: TableArea, column: number, count: number): TableEdit {
  const width = table.endColumn - table.startColumn + 1
  if (column < 1 || column + count - 1 > width) {
    throw new TableEditError(
      `columns ${column}-${column + count - 1} are outside the table's ${width} columns`,
    )
  }
  if (count >= width) throw new TableEditError('a table keeps at least one column')
  return {
    index: table.startColumn + column - 1,
    count,
    area: { ...areaOf(table), endColumn: table.endColumn - count },
    append: false,
  }
}

/// The header names of `count` new columns: `name`, then `name2`, `name3`…
export function newColumnNames(name: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => (i === 0 ? name : `${name}${i + 1}`))
}
