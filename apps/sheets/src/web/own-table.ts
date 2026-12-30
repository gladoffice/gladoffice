// SPDX-License-Identifier: Apache-2.0
import { nameOwnTable } from '@gladoffice/xlsx-gateway/glad/table-references'
import type { WorkbookFile } from '../shared/desktop-api'

interface ReadCell {
  readonly row: number
  readonly column: number
  formula?: string | undefined
}

export function nameOwnTables<Read extends { readonly cells: readonly ReadCell[] }>(
  read: Read,
  { sheets }: WorkbookFile,
  sheetId: string,
): Read {
  const tables = sheets.find(({ id }) => id === sheetId)?.tables ?? []
  if (tables.length === 0) return read
  for (const cell of read.cells) {
    const named = nameOwnTable(cell, tables)
    if (named) cell.formula = named
  }
  return read
}
