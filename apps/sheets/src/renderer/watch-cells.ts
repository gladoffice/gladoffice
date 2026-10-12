// SPDX-License-Identifier: Apache-2.0
// The Watch Window's cells, apart from its panel so the panel can load on first use.

/// One watched cell, addressed by stable ids so sheet renames survive.
export interface WatchCell {
  readonly sheetId: string
  readonly row: number
  readonly column: number
}

export interface WatchRowValue {
  readonly sheetName: string
  readonly value: string
  readonly formula: string
}

export function watchKey(cell: WatchCell): string {
  return `${cell.sheetId}:${cell.row}:${cell.column}`
}
