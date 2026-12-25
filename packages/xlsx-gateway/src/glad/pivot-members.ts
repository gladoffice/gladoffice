// SPDX-License-Identifier: Apache-2.0
// Which member of a PivotTable field a cell belongs to, the same when it is made, refreshed and
// saved (docs/spec/editors/spreadsheet-screen.md, A new PivotTable).
type Cell = string | number | boolean | null | undefined

/** What a value goes by, the closest first. The last finds the member of a cell that has another
 *  number format now: "7.00" for 7. */
function names(value: Cell): string[] {
  const text = String(value ?? '')
  const bare = text.trim().toLowerCase()
  const number = bare === '' ? NaN : Number(bare)
  return [`=${text}`, `~${text.toLowerCase()}`, `?${Number.isFinite(number) ? number : bare}`]
}

export class PivotMembers {
  private readonly exact = new Map<Cell, number>()
  private readonly named = new Map<string, number>()
  private count = 0

  constructor(items: readonly Cell[]) {
    for (const item of items) this.add(item)
  }

  add(item: Cell): void {
    if (!this.exact.has(item)) this.exact.set(item, this.count)
    for (const name of names(item)) if (!this.named.has(name)) this.named.set(name, this.count)
    this.count += 1
  }

  indexOf(value: Cell): number | undefined {
    let index = this.exact.get(value)
    if (index !== undefined) return index
    for (const name of names(value)) index ??= this.named.get(name)
    if (index !== undefined) this.exact.set(value, index)
    return index
  }
}

export const memberNamed = (items: readonly string[], name: string): number =>
  items.findIndex((item) => item.toLowerCase() === name.toLowerCase())

/** The source with one spelling, the first, for the texts of a column that differ only in case,
 *  which Excel too takes for one member. */
export function oneSpelling<T extends Cell>(grid: readonly (readonly T[])[]): (readonly T[])[] {
  const first = new Map<string, T>()
  return grid.map((row, at) =>
    row.map((value, column) => {
      if (at === 0 || typeof value !== 'string') return value
      const key = `${column}:${value.toLowerCase()}`
      if (!first.has(key)) first.set(key, value)
      return first.get(key)!
    }),
  )
}
