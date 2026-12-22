// SPDX-License-Identifier: Apache-2.0
// The opened CSV or TSV's own text for the cells nobody changed (docs/spec/editors/
// spreadsheet.md, CSV and TSV Save). Loaded on the save that needs it.
import { isNumericCell, parseCsv } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { regionCsvFormats } from '@gladoffice/sheets-core/region-formats'
import { regionCsvCell } from './region-typing'

/**
 * The file's field at a row and column, when it opens as the number `value` under `format`
 * ('' for General): the cell there still holds it. Text needs no field, it is its own.
 */
export type CsvSourceField = (
  row: number,
  column: number,
  value: number,
  format: string,
) => string | undefined

export function csvSourceField(text: string, delimiter: string): CsvSourceField {
  const rows = parseCsv(text, delimiter)
  const formats = regionCsvFormats()
  return (row, column, value, format) => {
    const field = rows[row]?.[column]
    if (!field) return undefined
    const opened = regionCsvCell(field, false, formats) ?? {
      v: isNumericCell(field) ? Number(field) : field,
      s: null,
    }
    const pattern = (typeof opened.s === 'object' && opened.s?.n?.pattern) || ''
    return opened.v === value && pattern === format ? field : undefined
  }
}
