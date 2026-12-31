// SPDX-License-Identifier: Apache-2.0
// Which member of a PivotTable field a cell belongs to, the same when it is made, refreshed and
// saved (docs/spec/editors/spreadsheet-screen.md, A new PivotTable).
import { compareText } from './text-order'

type Cell = string | number | boolean | null | undefined

/** What a value goes by, the closest first. The last finds the member of a cell that has another
 *  number format now, "7.00" for 7, and takes "007" and "East " along. */
function names(value: Cell): string[] {
  const text = String(value ?? '')
  const bare = text.trim().toLowerCase()
  const number = Number(bare)
  const exact = [`=${text}`, `~${text.toLowerCase()}`]
  return bare === '' ? exact : [...exact, `?${Number.isFinite(number) ? number : bare}`]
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

/** The members of a field of a new PivotTable in Excel's order: numbers, texts, TRUE and FALSE, blank. */
export function memberOrder(values: readonly Cell[]): string[] {
  const rank = (value: Cell) =>
    value === null || value === undefined || value === ''
      ? 3
      : ['number', 'string', 'boolean'].indexOf(typeof value)
  const members = new Map(values.map((value) => [String(value ?? ''), value]))
  return [...members]
    .sort(
      ([a, value], [b, other]) =>
        rank(value) - rank(other) ||
        (typeof value === 'number' ? value - Number(other) : compareText(a, b)),
    )
    .map(([label]) => label)
}

/** The rows with one spelling, the first, for what differs only in case in one of the `fields`,
 *  which Excel too takes for one member. */
export function oneSpelling<T extends Cell>(
  rows: readonly (readonly T[])[],
  fields: readonly number[],
): (readonly T[])[] {
  const first = fields.map(() => new Map<string, T>())
  return rows.map((row) => {
    const next = [...row]
    fields.forEach((field, at) => {
      const value = row[field]
      if (typeof value !== 'string' && typeof value !== 'boolean') return
      const key = String(value).toLowerCase()
      if (!first[at]!.has(key)) first[at]!.set(key, value)
      next[field] = first[at]!.get(key)!
    })
    return next
  })
}
