// SPDX-License-Identifier: Apache-2.0
/**
 * Data › Remove Duplicates on the grid, shared by the ribbon and the AI op: keeps the
 * first occurrence of each row (text compared case-insensitively, optionally on some
 * columns only), moves the kept rows up and clears the rows left over. Values move with
 * their raw type (a date stays a date serial); formats stay where they are, and a formula
 * in a moved row lands as its computed value. Only rows that change are rewritten, so
 * formulas in rows that stay put survive.
 */
import { CellValueType, type ICellData } from '@univerjs/core'
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { dedupeRows, type DedupeValue } from '@gladoffice/xlsx-gateway/domain/dedupe'
import type { UniverWorksheet } from './univer-state'

/** A cell's comparable value: booleans as booleans, rich text as its text. */
function cellValue(cell: ICellData | null | undefined): DedupeValue {
  if (!cell) return null
  if (cell.t === CellValueType.BOOLEAN && typeof cell.v === 'number') return cell.v !== 0
  if (cell.v !== undefined && cell.v !== null) return cell.v as DedupeValue
  const stream = cell.p?.body?.dataStream
  return typeof stream === 'string' ? stream.replace(/\r\n$/, '').replace(/\r/g, '\n') : null
}

/**
 * Removes duplicate rows of `bounds` in place and returns how many went. `keyColumns`
 * are 0-based sheet columns inside the range.
 */
export function removeDuplicateRows(
  worksheet: UniverWorksheet,
  bounds: RangeBounds,
  hasHeader: boolean,
  keyColumns?: readonly number[],
): number {
  const height = bounds.endRow - bounds.startRow + 1
  const width = bounds.endColumn - bounds.startColumn + 1
  const cells = worksheet
    .getRange(bounds.startRow, bounds.startColumn, height, width)
    .getCellDatas() as (ICellData | null)[][]
  const values = cells.map((row) => Array.from({ length: width }, (_, i) => cellValue(row[i])))
  const { kept, removed } = dedupeRows(
    values,
    hasHeader,
    keyColumns?.map((column) => column - bounds.startColumn),
  )
  if (removed === 0) return 0
  for (let offset = 0; offset < height; offset += 1) {
    const source = kept[offset]
    if (source === offset) continue
    const row =
      source === undefined
        ? // null clears the cell (the facade type omits it, the runtime
          // treats it as a full delete — same as Clear All).
          Array.from({ length: width }, () => null)
        : Array.from({ length: width }, (_, column) => {
            const cell = cells[source]?.[column]
            const v = cellValue(cell)
            return {
              v,
              ...(cell?.t != null && cell.v !== undefined && cell.v !== null ? { t: cell.t } : {}),
              ...(cell?.p && (cell.v === undefined || cell.v === null)
                ? { p: cell.p }
                : { p: null }),
              f: null,
              si: null,
            }
          })
    worksheet
      .getRange(bounds.startRow + offset, bounds.startColumn, 1, width)
      .setValues([row] as unknown as ICellData[][])
  }
  return removed
}
