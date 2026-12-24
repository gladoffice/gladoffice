// SPDX-License-Identifier: Apache-2.0
/**
 * The keys of a multi-key sort (docs/spec/sheets-agent.md, Editor operations): sortRange's
 * `byColumn` and `order`, then its `thenBy` keys, as the Sort dialog's "Sort by" and "Then
 * by" levels. Shared by the gateway's planner, the editor's range-level executor and the
 * CLI's sort with formulas, so all of them check and order alike.
 */
import { columnIndex, parseRange } from '../domain/cell-address'

/** Excel's sort levels: byColumn and at most 63 more */
export const MAX_THEN_BY = 63

export interface SortKey {
  readonly column: string
  readonly ascending: boolean
}

/** A key as an offset from the sorted block's first column (computeSortedRowOrder). */
export interface SortKeyOffset {
  readonly offset: number
  readonly ascending: boolean
}

interface SortKeyFields {
  readonly byColumn: string
  readonly order: 'asc' | 'desc'
  readonly thenBy?:
    readonly { readonly column: string; readonly order: 'asc' | 'desc' }[] | undefined
}

/** The op's keys, first to last. */
export function sortKeys(op: SortKeyFields): SortKey[] {
  return [
    { column: op.byColumn, ascending: op.order === 'asc' },
    ...(op.thenBy ?? []).map((key) => ({ column: key.column, ascending: key.order === 'asc' })),
  ]
}

/** Why the keys cannot sort `range`, or null: each inside it, none twice. */
export function sortKeyError(keys: readonly SortKey[], range: string): string | null {
  const bounds = parseRange(range)
  const seen = new Set<number>()
  for (const key of keys) {
    const at = columnIndex(key.column)
    if (at < bounds.startColumn || at > bounds.endColumn)
      return `Sort column ${key.column} is outside the range ${range}.`
    if (seen.has(at)) return `Sort column ${key.column} is a key twice.`
    seen.add(at)
  }
  return null
}

/** The keys as offsets from `startColumn`, the sorted block's first column. */
export function sortKeyOffsets(keys: readonly SortKey[], startColumn: number): SortKeyOffset[] {
  return keys.map((key) => ({
    offset: columnIndex(key.column) - startColumn,
    ascending: key.ascending,
  }))
}

/** "B ascending, then C descending" */
export function sortKeysLabel(keys: readonly SortKey[]): string {
  return keys
    .map((key) => `${key.column} ${key.ascending ? 'ascending' : 'descending'}`)
    .join(', then ')
}
