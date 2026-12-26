// SPDX-License-Identifier: Apache-2.0
import { withTableName } from '@gladoffice/xlsx-gateway/glad/table-references'
import type { WorkbookFile } from '../shared/desktop-api'

interface ReadCell {
  readonly row: number
  readonly column: number
  formula?: string | undefined
}

/** Excel shows a table's own column without the table's name and takes it from a file so:
 *  XlsxWriter writes every total as `SUBTOTAL(109,[Qty])`. The engine needs the name. */
export function nameOwnTable<Read extends { readonly cells: readonly ReadCell[] }>(
  read: Read,
  { sheets }: WorkbookFile,
  sheetId: string,
): Read {
  const tables = sheets.find(({ id }) => id === sheetId)?.tables ?? []
  if (tables.length === 0) return read
  for (const cell of read.cells) {
    if (!cell.formula?.includes('[')) continue
    const own = tables.find(
      ({ range }) =>
        cell.row >= range.startRow &&
        cell.row <= range.endRow &&
        cell.column >= range.startColumn &&
        cell.column <= range.endColumn,
    )
    if (own?.name) cell.formula = withTableName(cell.formula, own.name)
  }
  return read
}
