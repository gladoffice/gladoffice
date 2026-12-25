// SPDX-License-Identifier: Apache-2.0
// Shared formulas among cells that move by themselves (docs/spec/editors/spreadsheet.md, Moved cells).
import { materializeSharedFormulaGroups } from '../gateway/xlsx-structure'
import { cellMover, moveFormula, offsetSharedFormula, type Move } from './move-references'

/** The worksheet with each shared formula written out whose cells part ways, by place or text. */
export function withTornGroupsWritten(xml: string, sheet: string, move: Move): string {
  const go = cellMover(sheet, move)
  return materializeSharedFormulaGroups(
    xml,
    ({ anchor, formula, followers }) =>
      [anchor, ...followers].some(({ row, column }) => {
        const to = go(row, column)
        if (to?.row !== row || to.column !== column || to.sheet !== sheet) return true
        const text = offsetSharedFormula(formula, row - anchor.row, column - anchor.column)
        return text !== null && moveFormula(text, sheet, move) !== text
      }),
    ({ row, column }) => go(row, column) === null,
    'cached-value',
  )
}
