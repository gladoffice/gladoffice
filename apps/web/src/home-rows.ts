// SPDX-License-Identifier: Apache-2.0
// Balanced create rows (docs/spec/shell.md, Home): the column count for n shown cards
// with room for at most m columns. CSS picks m with a container query; this gives c.

/** a create card's minimum width in px: the largest that fits six columns (and 12 px gaps)
 * in the 1258 px create section of a 1366 px window (owner, 2026-11-12) */
export const cardMinimum = 199

/** at most seven cards a row: eight to fourteen make two rows where they fit */
export const maxColumns = 7

/** the fewest rows r >= ceil(n / k), k = min(m, 7), whose c = ceil(n / r) leaves a last row of c - 1 or more */
export function balancedColumns(n: number, m: number): number {
  const room = Math.min(m, maxColumns)
  if (n <= 1 || room <= 1) return 1
  for (let rows = Math.ceil(n / room); ; rows++) {
    const columns = Math.ceil(n / rows)
    if (n - (rows - 1) * columns >= columns - 1) return columns
  }
}

/** cards per row, top to bottom */
export function balancedRows(n: number, m: number): number[] {
  const columns = balancedColumns(n, m)
  const rows = Array<number>(Math.ceil(n / columns)).fill(columns)
  rows[rows.length - 1] = n - (rows.length - 1) * columns
  return rows
}

/** inline style for the create grid: `--columns-m` for every room m the stylesheet knows */
export function roomColumns(n: number): string {
  return Array.from(
    { length: maxColumns },
    (_, index) => `--columns-${index + 1}: ${balancedColumns(n, index + 1)}`,
  ).join('; ')
}
