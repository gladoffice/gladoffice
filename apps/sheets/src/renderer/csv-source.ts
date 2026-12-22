// SPDX-License-Identifier: Apache-2.0
// The opened CSV or TSV's own text for the cells nobody changed (docs/spec/editors/
// spreadsheet.md, CSV and TSV Save). Loaded on the save that needs it.
import { isNumericCell, parseCsv } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { regionCsvFormats } from '@gladoffice/sheets-core/region-formats'
import { regionCsvCell } from './region-typing'

/** The file's field at a row and column while its cell still holds `value`, what it opened as. */
export type CsvSourceField = (row: number, column: number, value: unknown) => string | undefined

export function csvSourceField(text: string, delimiter: string): CsvSourceField {
  const rows = parseCsv(text, delimiter)
  const formats = regionCsvFormats()
  return (row, column, value) => {
    const field = rows[row]?.[column] ?? ''
    const opened =
      regionCsvCell(field, false, formats)?.v ?? (isNumericCell(field) ? Number(field) : field)
    return opened === value ? field : undefined
  }
}
