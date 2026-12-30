// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Formats a formula takes over: the save writes the number
// format that Univer's calculation gives a formula from the cells it reads.
import { ICommandService, LifecycleService, LifecycleStages } from '@univerjs/core'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { afterEach, expect, it, vi } from 'vitest'
import { calculationEnded } from '../src/renderer/calc-options'
import { toSaveEdits } from '../src/renderer/edit-journal'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const MONEY = '"$"#,##0.00'
let dispose = () => {}
afterEach(() => dispose())

/** A1:A3 hold money and D1 a formula over it, as loaded from a file; the engine calculates. */
async function open() {
  const f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsNumfmtPlugin))
  dispose = f.dispose
  const injector = f.runtime.univer.__getInjector()
  const cells = f.sheet().getSheet().getCellMatrix()
  for (const row of [0, 1, 2])
    cells.setValue(row, 0, { v: 12.5 + row, t: 2, s: { n: { pattern: MONEY } } })
  injector.get(LifecycleService).stage = LifecycleStages.Steady
  await settle()
  /** the edit and the end of the calculation after it */
  const calculated = async (edit: () => unknown) => {
    const ended = new Promise<void>((resolve) => {
      const listener = injector.get(ICommandService).onCommandExecuted((command) => {
        if (!calculationEnded(command)) return
        listener.dispose()
        resolve()
      })
    })
    await edit()
    await ended
    await settle()
  }
  await calculated(() => f.sheet('total').getRange('B1').setFormula('=1+1'))
  const shown = (at: string) => f.sheet().getRange(at).getDisplayValue()
  const saved = (at: string) => {
    const range = f.sheet().getRange(at)
    return toSaveEdits(f.state.editJournal).find(
      (edit) =>
        edit.sheetId === 'data' && edit.row === range.getRow() && edit.column === range.getColumn(),
    )
  }
  const type = (at: string, formula: string) =>
    calculated(() => f.sheet().getRange(at).setFormula(formula))
  const undo = () => f.runtime.univerAPI.undo()
  const redo = () => f.runtime.univerAPI.redo()
  return { ...f, cells, calculated, shown, saved, type, undo, redo }
}

it('a formula typed, filled or pasted is saved in the format it shows', async () => {
  const f = await open()
  await f.type('B1', '=A1')
  expect(f.shown('B1')).toBe('$12.50')
  expect(f.saved('B1')).toMatchObject({ formula: '=A1', style: { numberFormat: MONEY } })
  // a fill and a paste write the mutation itself, the cells sharing one formula
  await f.calculated(() =>
    f.runtime.univerAPI.executeCommand('sheet.mutation.set-range-values', {
      unitId: f.workbook.getId(),
      subUnitId: 'data',
      cellValue: { 1: { 2: { f: '=A2', si: 'x' } }, 2: { 2: { si: 'x' } } },
    }),
  )
  expect(f.shown('C3')).toBe('$14.50')
  expect(['C2', 'C3'].map((at) => f.saved(at)?.style?.numberFormat)).toEqual([MONEY, MONEY])
})

it('Undo takes the format away, Redo brings it again', async () => {
  const f = await open()
  // bold, so that Undo writes a style back
  f.sheet().getRange('B1').setValue(7).setFontWeight('bold')
  await settle()
  for (const enter of [() => f.type('B1', '=A1'), () => f.calculated(f.redo)]) {
    await enter()
    expect(f.shown('B1')).toBe('$12.50')
    expect(f.saved('B1')?.style?.numberFormat).toBe(MONEY)
    await f.undo()
    await settle()
    expect(f.shown('B1')).toBe('7')
    expect(f.saved('B1')).toMatchObject({ value: 7, style: { bold: true } })
    expect(f.saved('B1')?.style?.numberFormat).toBeUndefined()
  }
})

it('a format somebody chose is never replaced', async () => {
  const f = await open()
  f.sheet().getRange('B1').setNumberFormat('0.0')
  await f.type('B1', '=A1')
  expect([f.shown('B1'), f.saved('B1')?.style?.numberFormat]).toEqual(['12.5', '0.0'])
  // the column's
  f.sheet()
    .getSheet()
    .getColumnManager()
    .setColumnStyle(2, { n: { pattern: '0.000' } })
  await f.type('C1', '=A1')
  expect(f.shown('C1')).toMatch(/^12\.5/)
  expect(f.saved('C1')?.style?.numberFormat).toBe('0.000')
  // chosen after the formula, through a later calculation
  await f.type('E1', '=A1')
  for (const [chosen, format, text] of [
    ['0%', '0%', '1300%'],
    ['', 'General', '14'],
  ]) {
    f.sheet().getRange('E1').setNumberFormat(chosen!)
    await f.calculated(() =>
      f
        .sheet()
        .getRange('A1')
        .setValue(text === '14' ? 14 : 13),
    )
    expect([f.shown('E1'), f.saved('E1')?.style?.numberFormat]).toEqual([text, format])
  }
})

it('Undo of a formula leaves the General chosen before it', async () => {
  const f = await open()
  f.cells.setValue(0, 1, { v: 0.5, t: 2, s: { bl: 1, n: { pattern: '0%' } } })
  f.sheet().getRange('B1').setNumberFormat('')
  await f.type('B1', '=A1')
  await f.undo()
  await settle()
  expect([f.shown('B1'), f.saved('B1')?.style?.numberFormat]).toEqual(['0.5', 'General'])
})

it('Clear Formats lasts through a calculation, and Undo of it brings the format back', async () => {
  const f = await open()
  await f.type('B1', '=A1')
  f.select('B1')
  await f.run('clear-formats')
  await f.calculated(() => f.sheet().getRange('A1').setValue(3))
  expect([f.shown('B1'), f.saved('B1')?.style?.numberFormat]).toEqual(['3', 'General'])
  await f.calculated(f.undo)
  await f.undo()
  await settle()
  expect([f.shown('B1'), f.saved('B1')?.style?.numberFormat]).toEqual(['$12.50', MONEY])
  // cleared whole, the cell is as good as new
  await f.run('clear-all')
  await f.type('B1', '=A2')
  expect([f.shown('B1'), f.saved('B1')?.style?.numberFormat]).toEqual(['$13.50', MONEY])
})

it.each([
  ['Clear Formats', 'sheet.command.clear-selection-format', {}, '3'],
  [
    'a style of the grid itself',
    'sheet.command.set-style',
    { style: { type: 'bl', value: 1 } },
    '$3.00',
  ],
])('a formula goes on calculating after Redo of %s', async (_name, id, params, shown) => {
  const f = await open()
  await f.type('B1', '=A1')
  f.select('B1')
  await f.runtime.univerAPI.executeCommand(id, params)
  await f.calculated(f.undo)
  await f.redo()
  await settle()
  f.sheet().getRange('A1').setValue(3)
  // Redo may calculate too, before this value
  await vi.waitFor(() => expect(f.shown('B1')).toBe(shown), { timeout: 3000 })
  expect(f.saved('B1')?.formula).toBe('=A1')
})

it("a file's own formula nobody edited stays as it is", async () => {
  const f = await open()
  f.cells.setValue(0, 3, { f: '=A1', v: 12.5, t: 2 })
  await f.calculated(() => f.sheet().getRange('A1').setValue(13))
  expect(f.saved('D1')).toBeUndefined()
})
