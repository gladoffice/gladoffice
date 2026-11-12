// SPDX-License-Identifier: Apache-2.0
// Balanced create rows (docs/spec/shell.md, Home): the column count for n shown cards
// with room for at most m columns. CSS picks m with a container query; this gives c.

/** the widest room the stylesheet asks about: every create card in one row */
export const maxRoom = 14

/** the fewest rows r >= ceil(n / m) whose c = ceil(n / r) leaves a last row of c - 1 or more */
export function balancedColumns(n: number, m: number): number {
  if (n <= 1 || m <= 1) return 1
  for (let rows = Math.ceil(n / m); ; rows++) {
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
    { length: maxRoom },
    (_, index) => `--columns-${index + 1}: ${balancedColumns(n, index + 1)}`,
  ).join('; ')
}
