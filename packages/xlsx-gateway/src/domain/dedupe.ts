// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Remove Duplicates over a value matrix: keeps the first
/// occurrence of each row, compares text case-insensitively, and leaves an
/// optional header row in place. `keyColumns` (0-based offsets into each row)
/// limits the comparison to those columns, as Excel's column checklist does;
/// whole rows are kept or removed either way.

export type DedupeValue = string | number | boolean | null

export function dedupeRows(
  rows: ReadonlyArray<ReadonlyArray<DedupeValue>>,
  hasHeader: boolean,
  keyColumns?: readonly number[],
): { rows: DedupeValue[][]; removed: number; kept: number[] } {
  const kept: number[] = []
  const seen = new Set<string>()
  let removed = 0
  for (const [index, row] of rows.entries()) {
    if (hasHeader && index === 0) {
      kept.push(index)
      continue
    }
    const compared = keyColumns ? keyColumns.map((column) => row[column] ?? null) : row
    const key = JSON.stringify(
      compared.map((value) => (typeof value === 'string' ? value.toLowerCase() : value)),
    )
    if (seen.has(key)) {
      removed += 1
      continue
    }
    seen.add(key)
    kept.push(index)
  }
  return { rows: kept.map((index) => [...rows[index]!]), removed, kept }
}
