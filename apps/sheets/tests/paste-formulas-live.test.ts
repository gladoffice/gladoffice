// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Pasted formulas (docs/spec/editors/spreadsheet.md): through Univer's own clipboard, the journal
// and a save that is opened again. All three faults were found by a long session (docs/testing/long-sessions.md).
import { afterEach, expect, it } from 'vitest'
import { START_MUTATION } from '../src/renderer/calc-options'
import { formatBook, paste } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

const SHEET = 'Sheet1'
const book = async () =>
  liveWorkbook(await formatBook({ A1: 1, B1: 2, C1: 4, A2: 8, B2: 16, C2: 32 }, ''))

it('Undo of a paste over a formatted formula takes away every format the paste brought', async () => {
  const live = await book()
  const sheet = live.sheet(SHEET)
  const [from, to] = [sheet.getRange('E1'), sheet.getRange('E5')]
  from.setValue({
    f: '=A1+B1',
    s: { ul: { s: 1 }, bl: 1, bd: { t: { s: 1, cl: { rgb: '#000000' } } } },
  })
  to.setValue({
    f: '=A1*2',
    s: { it: 1, n: { pattern: '0.00' }, bd: { b: { s: 1, cl: { rgb: '#000000' } } } },
  })
  await live.settle(300)
  const before = to.getCellStyleData()
  await paste(live, SHEET, 'E1', 'E5')
  await live.settle(300)
  expect(to.getCellStyleData()).toMatchObject({ ul: { s: 1 }, bl: 1 })
  await live.runtime.univerAPI.undo()
  await live.settle(300)
  expect(to.getCellStyleData()).toEqual(before)
  expect(live.cell(SHEET, 'E5')).toBe('=A1*2 → 2.00')
})

it('a result that comes after its formula moved or was typed over is written nowhere', async () => {
  const live = await book()
  const sheet = live.sheet(SHEET)
  sheet.getRange('E3:E4').setValues([[{ f: '=A1+B1' }], [{ f: '=A2+B2' }]])
  await live.settle(300)
  const { univerAPI } = live.runtime
  let calculates = 0
  const started = univerAPI.addEvent(univerAPI.Event.CommandExecuted, ({ id }) => {
    if (id !== START_MUTATION || calculates++) return
    sheet.insertRowsBefore(2, 1)
    sheet.getRange('E4').setValue({ v: 'typed', f: null })
  })
  sheet.getRange('A1:A2').setValues([[10], [20]])
  await live.settle(300)
  started.dispose()
  expect(calculates).toBeGreaterThan(1)
  const shown = ['E3', 'E4', 'E5'].map((cell) => live.cell(SHEET, cell))
  expect(shown).toEqual([null, 'typed', '=A2+B2 → 36'])
})

it('formulas pasted over the cells they were copied from stay formulas, in the file too', async () => {
  const live = await book()
  live.sheet(SHEET).getRange('E1').setValue({ f: '=A1+B1' })
  await live.settle(300)
  // the pasted cells share their formula by an id, and F1 alone holds its text
  await paste(live, SHEET, 'E1', 'F1:F2')
  await live.settle(300)
  const shown = () => ['E1', 'E2', 'F1', 'F2'].map((cell) => live.cell(SHEET, cell))
  const before = shown()
  expect(before).toEqual(['=A1+B1 → 3', null, '=B1+C1 → 6', '=B2+C2 → 48'])
  await paste(live, SHEET, 'F1:G2', 'E1')
  await live.settle(300)
  const pasted = ['=A1+B1 → 3', '=A2+B2 → 24', null, null]
  expect(shown()).toEqual(pasted)
  await live.runtime.univerAPI.undo()
  await live.settle(300)
  expect(shown()).toEqual(before)
  await live.runtime.univerAPI.redo()
  await live.settle(300)
  expect(shown()).toEqual(pasted)
  const again = await liveWorkbook(await live.save())
  expect(['E1', 'E2', 'F1', 'F2'].map((cell) => again.cell(SHEET, cell))).toEqual(pasted)
})
