// SPDX-License-Identifier: Apache-2.0
// The opened CSV or TSV's own text for the cells nobody changed (docs/spec/editors/
// spreadsheet.md, CSV and TSV Save). Loaded on the save that needs it.
import { CellValueType, type ICellData } from '@univerjs/core'
import { isNumericCell, parseCsv } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { regionCsvFormats } from '@gladoffice/sheets-core/region-formats'
import type { CellMove } from './edit-journal'
import { regionCsvCell } from './region-typing'
import { constantCell } from './univer-sync/cell-text'
import { positionBefore } from './view-transform'

/** The field of the file that a cell opened from, when the cell is still the one it opens as. */
export type CsvSourceField = (
  row: number,
  column: number,
  cell: ICellData,
  /** the cell's number format, '' for General */
  format: string,
) => string | undefined

/** The row and column a cell opened at; undefined for one inserted since. */
function openedAt(
  moves: readonly CellMove[],
  row: number,
  column: number,
): [row: number, column: number] | undefined {
  for (let step = moves.length - 1; step >= 0; step--) {
    const move = moves[step]!
    if (move.kind === 'sort') {
      if (column >= move.range.startColumn && column <= move.range.endColumn)
        row = move.from[row - move.range.startRow] ?? row
      continue
    }
    const onColumns = move.kind === 'insert-cols' || move.kind === 'remove-cols'
    const before = positionBefore(move, onColumns ? column : row)
    if (before === null) return undefined
    if (onColumns) column = before
    else row = before
  }
  return [row, column]
}

/**
 * `moves`, what moved in the sheet since it opened (asked for each cell, as a line may be
 * inserted while a save reads), only chooses the field to compare with: a
 * field is written for a cell it opens as, so even a wrong one never writes another value.
 */
export function csvSourceField(
  text: string,
  delimiter: string,
  moves: () => readonly CellMove[] | undefined = () => undefined,
): CsvSourceField {
  const rows = parseCsv(text, delimiter, true)
  const formats = regionCsvFormats()
  return (row, column, cell, format) => {
    // an undo can fill inserted lines with the file's cells again
    const [fileRow, fileColumn] = openedAt(moves() ?? [], row, column) ?? [row, column]
    const own = rows[fileRow]?.[fileColumn]
    if (!own) return undefined
    const field = own.replace(/\r\n?/g, '\n')
    const read = regionCsvCell(field, false, formats)
    // an opened CSV has no wrapped cells
    const opened = constantCell(read?.v ?? (isNumericCell(field) ? Number(field) : field), false)
    const pattern = (typeof read?.s === 'object' && read.s?.n?.pattern) || ''
    const untouched =
      cell.v === opened.v &&
      // the grid types a bare number
      cell.t === (opened.t ?? CellValueType.NUMBER) &&
      !cell.p &&
      !cell.f &&
      format === pattern
    return untouched ? own : undefined
  }
}
