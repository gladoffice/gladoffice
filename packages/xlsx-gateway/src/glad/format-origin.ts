// SPDX-License-Identifier: Apache-2.0
// A conditional format's formulas are written for one cell: in a file for `ownCell`, in the grid
// (Univer) for the first cell of the topmost range, the leftmost of those.
import { columnLabel } from '../domain/cell-address'
import { offsetInRule, ownCell, type Area } from './move-references'

const gridCell = (ranges: readonly Area[]): Area =>
  [...ranges].sort((a, b) => a.startRow - b.startRow || a.startColumn - b.startColumn)[0]!

const rewritten = (formula: string, from: Area, to: Area) =>
  offsetInRule(formula, to.startRow - from.startRow, to.startColumn - from.startColumn)

const label = ({ startRow, startColumn }: Area) => columnLabel(startColumn) + String(startRow + 1)

/** The grid's cell and the file's formulas written for it. */
export function formatInGrid(ranges: readonly Area[], formulas: readonly string[]) {
  const [own, cell] = [ownCell('format', ranges), gridCell(ranges)]
  return { cell: label(cell), formulas: formulas.map((text) => rewritten(text, own, cell)) }
}

/** The file's cell and the grid's rule with its formula written for it. */
export function formatInFile(ranges: readonly Area[], rule: Record<string, unknown>) {
  const own = ownCell('format', ranges)
  const { subType, value } = rule
  const counts = subType === 'formula' && typeof value === 'string'
  return {
    cell: label(own),
    rule: counts ? { ...rule, value: rewritten(value, gridCell(ranges), own) } : rule,
  }
}
