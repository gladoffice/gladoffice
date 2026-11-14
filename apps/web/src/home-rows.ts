// SPDX-License-Identifier: Apache-2.0
// Balanced create rows (docs/spec/shell.md, Home): the column count for n shown cards
// with room for at most m columns. CSS picks m with a container query; this gives c.

/** a create card's minimum width in px: the largest that fits six columns (and 12 px gaps)
 * in the 1258 px create section of a 1366 px window (owner, 2026-11-12) */
export const cardMinimum = 199

/** at most seven cards a row: eight to fourteen make two rows where they fit */
export const maxColumns = 7

/**
 * the owner's c = ceil(n / 2), at most seven, generalised to the room m (2026-11-14):
 * c = ceil(n / r) for the fewest rows r whose c fits k = min(m, 7)
 */
export function balancedColumns(n: number, m: number): number {
  const room = Math.min(m, maxColumns)
  if (n <= 1 || room <= 1) return 1
  return Math.ceil(n / Math.ceil(n / room))
}

/** cards per row, top to bottom: rows of c first, then rows of c - 1 */
export function balancedRows(n: number, m: number): number[] {
  const columns = balancedColumns(n, m)
  const rows = Math.ceil(n / columns)
  const full = n - rows * (columns - 1)
  return Array.from({ length: rows }, (_, row) => (row < full ? columns : columns - 1))
}

/** the cards that start a row after a shorter row: the grid would not wrap there by itself */
export function rowStarts(n: number, m: number): number[] {
  const rows = balancedRows(n, m)
  const starts: number[] = []
  let index = 0
  for (const [row, count] of rows.entries()) {
    index += count
    if (row < rows.length - 1 && count < rows[0]!) starts.push(index)
  }
  return starts
}

/** inline style for the create grid: `--columns-m` for every room m the stylesheet knows */
export function roomColumns(n: number): string {
  return Array.from(
    { length: maxColumns },
    (_, index) => `--columns-${index + 1}: ${balancedColumns(n, index + 1)}`,
  ).join('; ')
}

/** inline style for a create card: `--start-m: 1` for every room m where it starts a row */
export function cardStart(n: number, index: number): string {
  return Array.from({ length: maxColumns }, (_, room) => room + 1)
    .filter((m) => rowStarts(n, m).includes(index))
    .map((m) => `--start-${m}: 1`)
    .join('; ')
}
