// SPDX-License-Identifier: Apache-2.0
// The patch of @univerjs/engine-formula: cells that share a formula (a fill, a paste) keep
// their own one when another of them goes (docs/spec/editors/spreadsheet.md).
import { FormulaDataModel, LexerTreeBuilder } from '@univerjs/engine-formula'
import { ObjectMatrix, type ICellData } from '@univerjs/core'
import { describe, expect, it } from 'vitest'

type Cells = Record<number, Record<number, ICellData | null>>

function sheet(cells: Cells) {
  const lexer = new LexerTreeBuilder()
  const matrix = new ObjectMatrix<ICellData | null>({})
  const worksheet = { getSheetId: () => 'sheet', getCellMatrix: () => matrix }
  const workbook = {
    getUnitId: () => 'book',
    getSheets: () => [worksheet],
    getSheetBySheetId: () => worksheet,
  }
  const model = new FormulaDataModel(
    { getUnit: () => workbook, getAllUnitsForType: () => [workbook] } as never,
    lexer,
  )
  // as UpdateFormulaController does: the formulas first, then the cells
  const set = (changed: Cells) => {
    const moved = model.updateFormulaData('book', 'sheet', changed as never) as Cells
    for (const change of [moved, changed])
      new ObjectMatrix(change).forValue((row, column, cell) => {
        const item = cell as (ICellData & { x?: number; y?: number }) | null
        const follows = item?.si && (item.x || item.y)
        matrix.setValue(row, column, item && { f: follows ? null : item.f, si: item.si })
      })
  }
  const formula = (row: number, column: number) => {
    const item = (model.getFormulaData().book!.sheet as Cells)[row]?.[column] as
      { f: string; x?: number; y?: number } | undefined
    return item && lexer.moveFormulaRefOffset(item.f, item.x ?? 0, item.y ?? 0)
  }
  set(cells)
  return { set, formula }
}

describe('cells that share a formula', () => {
  const filled = { 1: { 9: { f: '=C2', si: 'a' } }, 2: { 9: { si: 'a' } }, 3: { 9: { si: 'a' } } }
  const pasted = { 6: { 11: { si: 'a' } } }

  it('keep it when the filled cells are cleared and both steps are undone', () => {
    const { set, formula } = sheet(filled)
    set(pasted)
    expect(formula(6, 11)).toBe('=E7')
    set({ 1: { 9: null }, 2: { 9: null }, 3: { 9: null } })
    expect(formula(6, 11)).toBe('=E7')
    set(filled)
    set({ 6: { 11: null } })
    expect([1, 2, 3].map((row) => formula(row, 9))).toEqual(['=C2', '=C3', '=C4'])
  })

  it('keep it when one of them was pasted where its reference leaves the sheet', () => {
    const { set, formula } = sheet(filled)
    set({ 6: { 0: { si: 'a' } } })
    set({ 1: { 9: null }, 2: { 9: null }, 3: { 9: null } })
    expect(formula(6, 0)).toBe('=#REF!')
    set(filled)
    expect([1, 2, 3].map((row) => formula(row, 9))).toEqual(['=C2', '=C3', '=C4'])
    set({ 6: { 0: null } })
    expect([1, 2, 3].map((row) => formula(row, 9))).toEqual(['=C2', '=C3', '=C4'])
  })

  it('give the next one its own, past one whose reference left the sheet', () => {
    const { set, formula } = sheet(filled)
    set({ 0: { 0: { si: 'a' } } })
    set({ 1: { 9: null } })
    expect([formula(0, 0), formula(2, 9), formula(3, 9)]).toEqual(['=#REF!', '=C3', '=C4'])
  })

  it('keep it when the first of them is typed over, undone and typed over again', () => {
    const { set, formula } = sheet(filled)
    set(pasted)
    set({ 1: { 9: null } })
    set({ 1: { 9: { f: '=C2', si: 'a' } } })
    set({ 1: { 9: null } })
    expect([2, 3].map((row) => formula(row, 9))).toEqual(['=C3', '=C4'])
    expect(formula(6, 11)).toBe('=E7')
  })
})
