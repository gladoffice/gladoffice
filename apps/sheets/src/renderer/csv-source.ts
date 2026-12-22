// SPDX-License-Identifier: Apache-2.0
// The opened CSV or TSV's own text for the cells nobody changed (docs/spec/editors/
// spreadsheet.md, CSV and TSV Save). Loaded on the save that needs it.
import { CellValueType, type ICellData } from '@univerjs/core'
import { isNumericCell, parseCsv } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { regionCsvFormats } from '@gladoffice/sheets-core/region-formats'
import { regionCsvCell } from './region-typing'
import { constantCell } from './univer-sync/cell-text'

/** The file's field at a row and column, when the cell there is still the one it opens as. */
export type CsvSourceField = (
  row: number,
  column: number,
  cell: ICellData,
  /** the cell's number format, '' for General */
  format: string,
) => string | undefined

const streamOf = (cell: ICellData) => cell.p?.body?.dataStream

export function csvSourceField(text: string, delimiter: string): CsvSourceField {
  const rows = parseCsv(text, delimiter, true)
  const formats = regionCsvFormats()
  return (row, column, cell, format) => {
    const own = rows[row]?.[column]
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
      streamOf(cell) === streamOf(opened) &&
      !cell.f &&
      format === pattern
    return untouched ? own : undefined
  }
}
