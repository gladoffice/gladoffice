// SPDX-License-Identifier: Apache-2.0
// Which member of a PivotTable field a cell belongs to, the same when it is made, refreshed and
// saved (docs/spec/editors/spreadsheet-screen.md, A new PivotTable).
type Cell = string | number | boolean | null | undefined

function names(value: Cell): string[] {
  const text = String(value ?? '')
  return [`=${text}`, `~${text.toLowerCase()}`]
}

export class PivotMembers {
  private readonly exact = new Map<Cell, number>()
  private readonly named = new Map<string, number>()
  private count = 0

  constructor(items: readonly Cell[]) {
    for (const item of items) this.add(item)
  }

  // The cache writer reads raw worksheet numbers without their display format.
  static forRecords(items: readonly string[]) {
    const members = new PivotMembers(items)
    items.forEach((text, index) => {
      const n = Number(text)
      if (text.trim() && Number.isFinite(n) && !members.exact.has(String(n)))
        members.exact.set(String(n), index)
    })
    return members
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
