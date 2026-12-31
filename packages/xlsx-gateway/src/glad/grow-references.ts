// SPDX-License-Identifier: Apache-2.0
// References to a whole column of a table whose data got rows at its end
// (docs/spec/editors/spreadsheet.md, Tables that grow).
import type { Address, Area, Move } from './move-references'

/** `area`: the data of the table before it grew; `rows`: what each growth added, in turn. */
export interface Growth {
  readonly kind: 'grow'
  readonly area: Area
  readonly headers: number
  readonly rows: readonly number[]
}

type GrowMove = Extract<Move, { kind: 'grow' }>

/** With only its first row pinned a range is a running total, which ends in the row of its cell. */
export function grownArea(area: Area, { single, marks }: Address, move: GrowMove): Area {
  const { area: data, headers, rows, pinned } = move
  const [first, last] = marks.row
  const isColumn =
    !single &&
    (pinned ? first === '$' && last === '$' : first !== '$' || last === '$') &&
    area.startColumn >= data.startColumn &&
    area.endColumn <= data.endColumn &&
    (area.startRow === data.startRow || area.startRow === data.startRow - headers)
  if (!isColumn) return area
  let { endRow } = area
  let end = data.endRow
  for (const count of rows) {
    if (endRow === end) endRow += count
    end += count
  }
  return { ...area, endRow }
}

const endOf = ({ area, rows }: Growth) => rows.reduce((end, count) => end + count, area.endRow)

/** The growth that takes `growth` back. */
export const shrinking = <T extends Growth>(growth: T): T => ({
  ...growth,
  area: { ...growth.area, endRow: endOf(growth) },
  rows: growth.rows.map((count) => -count).reverse(),
})

/** A table typed longer row by row grows once in the save, which reads the whole workbook for each
 *  operation. */
export function mergeGrowth<T extends { readonly sheetId: string; readonly kind: string }>(
  ops: readonly T[],
): T[] {
  const merged: T[] = []
  const growthOf = (op: T | undefined) =>
    op?.kind === 'grow' ? (op as unknown as Growth) : undefined
  for (const op of ops) {
    const [before, now] = [merged.at(-1), growthOf(op)]
    const last = growthOf(before)
    const goesOn =
      last &&
      now &&
      before!.sheetId === op.sheetId &&
      last.headers === now.headers &&
      (['startRow', 'startColumn', 'endColumn'] as const).every(
        (edge) => last.area[edge] === now.area[edge],
      ) &&
      endOf(last) === now.area.endRow
    if (goesOn) merged[merged.length - 1] = { ...before!, rows: [...last.rows, ...now.rows] }
    else merged.push(op)
  }
  return merged
}
