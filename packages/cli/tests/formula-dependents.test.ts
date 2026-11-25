// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { changedFormulas, type FormulaCell } from '../src/formats/formula-dependents'

const at = (sheetName: string, row: number, column: number, formula = '') => ({
  sheetName,
  row,
  column,
  formula,
})

it('changed formulas follow references across sheets and treat unresolvable ones as changed', () => {
  const formulas: FormulaCell[] = [
    at('S', 0, 1, 'X(5)'), // B1: no references
    at('S', 0, 2, 'X(A1:A3)'), // C1: range over the written A2
    at('S', 0, 3, "X('Other sheet'!B1)"), // D1: through another sheet
    at('Other', 0, 1, 'S!C1*2'), // the renamed sheet's B1
    at('S', 0, 4, 'X(Rate)'), // E1: a defined name
    at('S', 0, 5, 'X(INDIRECT("A9"))'), // F1: a computed reference
    at('S', 0, 6, 'X(H1)'), // G1 and H1: a cycle
    at('S', 0, 7, 'G1+1'),
    at('S', 0, 8, 'X("A2", Z9)'), // I1: A2 only inside a string
  ]
  const changed = changedFormulas(formulas, formulas, [at('S', 1, 0)], { Other: 'Other sheet' })
  expect([...changed].sort()).toEqual(
    ['S 0 2', 'S 0 3', 'S 0 4', 'S 0 5', 'S 0 6', 'S 0 7', 'Other 0 1'].sort(),
  )
})

it('changed formulas follow a reference chain as long as the sheet', () => {
  const chain = Array.from({ length: 50_000 }, (_, row) =>
    at('S', row, 1, row ? `B${row}+A${row + 1}` : 'A1'),
  )
  const last = chain[chain.length - 1]!
  expect(changedFormulas([last], chain, [at('S', 0, 0)], {}).size).toBe(1)
  expect(changedFormulas([last], chain, [at('S', 0, 5)], {}).size).toBe(0)
})

it('3D references are followed on every sheet', () => {
  const formulas: FormulaCell[] = [
    at('Summary', 0, 0, 'SUM(Jan:Feb!B2)'), // A1
    at('Summary', 0, 1, "SUM('Jan:Feb'!B3)"), // B1: the quoted form
    at('Summary', 0, 2, 'A1*2'), // C1: through a 3D formula
  ]
  const roots = formulas
  const changed = (written: FormulaCell) => [...changedFormulas(roots, formulas, [written], {})]
  expect(changed(at('Jan', 0, 0))).toEqual([])
  expect(changed(at('Feb', 1, 1)).sort()).toEqual(['Summary 0 0', 'Summary 0 2'])
  expect(changed(at('Jan', 2, 1))).toEqual(['Summary 0 1'])
})

it('references to another workbook are not cells of this one', () => {
  const formulas: FormulaCell[] = [
    at('S', 0, 0, "'[1]Price list'!B1"), // A1
    at('S', 0, 1, 'A1+1'), // B1
    at('S', 0, 2, 'IFERROR(VLOOKUP(2,[2]Rates!$A:$B,2,FALSE),C9)'), // C1: and a local cell
  ]
  expect([...changedFormulas(formulas, formulas, [at('S', 5, 5)], {})]).toEqual([])
  expect([...changedFormulas(formulas, formulas, [at('S', 8, 2)], {})]).toEqual(['S 0 2'])
})
