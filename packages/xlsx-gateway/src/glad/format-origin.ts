// SPDX-License-Identifier: Apache-2.0
// The formula of a conditional format is written for one cell: in a file for `ownCell`, in the
// grid (Univer) for the first cell of the topmost range, the leftmost of those. The rule says
// which in `origin`, so that other ranges, or a file, change the formula with them.
import { columnLabel } from '../domain/cell-address'
import { offsetInRule, ownCell, type Area } from './move-references'

/** What Univer calls the `rule` of a rule. */
interface Content {
  readonly subType?: unknown
  readonly value?: unknown
  readonly origin?: Area
}
interface Format {
  readonly ranges: readonly Area[]
  readonly rule: object
}

const inOrder = (ranges: readonly Area[]) =>
  [...ranges].sort((a, b) => a.startRow - b.startRow || a.startColumn - b.startColumn)

/** The cell the grid counts from. */
export const gridCell = (ranges: readonly Area[]): Area => ownCell('validation', inOrder(ranges))

function writtenFor<T extends object>(cell: Area, content: T, origin: Area): T {
  const { subType, value } = content as Content
  if (subType !== 'formula' || typeof value !== 'string') return content
  const rows = cell.startRow - origin.startRow
  const columns = cell.startColumn - origin.startColumn
  return { ...content, value: offsetInRule(value, rows, columns), origin: cell }
}

/** The rule as the grid counts it. One made anew with the formula of `old`, as the dialog does
 *  when only the ranges change, has it for the cell `old` had it for. */
export function formatInGrid<R extends Format>(rule: R, old?: Format | null): R {
  const content = rule.rule as Content
  const was = old?.rule as Content | undefined
  const cell = gridCell(rule.ranges)
  const origin = content.origin ?? (was?.value === content.value ? was?.origin : undefined) ?? cell
  return { ...rule, ranges: inOrder(rule.ranges), rule: writtenFor(cell, content, origin) }
}

/** The cell the file's formulas are written for, and the rule with its formula for that one. */
export function formatInFile(ranges: readonly Area[], rule: Record<string, unknown> = {}) {
  const own = ownCell('format', ranges)
  return {
    own,
    cell: columnLabel(own.startColumn) + String(own.startRow + 1),
    rule: writtenFor(own, rule, (rule as Content).origin ?? gridCell(ranges)),
  }
}
