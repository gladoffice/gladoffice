// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, An open cell edit: Univer answers true before a validation
// rule that reads a cell or a formula has its result, and takes a refused value back later.
import { SheetInterceptorService, VALIDATE_CELL } from '@univerjs/sheets'
import { afterEach, expect, it } from 'vitest'
import { setManualCalculation } from '../src/renderer/calc-options'
import { commitActiveCellEditor } from '../src/renderer/cell-entry'
import { disposeGrids, openedCsv } from './helpers/live-grid'

afterEach(disposeGrids)

/** A cell being edited, whose rule gives `answer`; validated as Univer's own controller does. */
async function edited(answer: () => Promise<boolean>) {
  const { runtime, sheet } = await openedCsv('5\r\n')
  const service = runtime.univer.__getInjector().get(SheetInterceptorService)
  service.writeCellInterceptor.intercept(VALIDATE_CELL, {
    handler: async (last, _cell, next) => {
      await last
      return next(Promise.resolve(await answer()))!
    },
  })
  let editing = true
  const editor = {
    isCellEditing: () => editing,
    endEditingAsync: async () => {
      editing = false
      void service.onValidateCell(sheet.getWorkbook(), sheet.getSheet(), 0, 0)
      await new Promise((resolve) => setTimeout(resolve, 0))
      return true
    },
  }
  return { runtime, editor, commit: () => commitActiveCellEditor(editor, runtime) }
}
/** Its time starts when the value is validated, not while the workbook still opens. */
const late = (allowed: boolean) => () =>
  new Promise<boolean>((resolve) => setTimeout(() => resolve(allowed), 50))

it('a value its rule refuses late is not entered', async () => {
  expect(await (await edited(late(false))).commit()).toBe(false)
  expect(await (await edited(late(true))).commit()).toBe(true)
  // refused before the edit has ended, as by a rule of numbers alone
  expect(await (await edited(async () => false)).commit()).toBe(false)
})

it('a value entered with Enter and refused late stops a save at once after it, not a later one', async () => {
  const { editor, commit } = await edited(late(false))
  await editor.endEditingAsync()
  expect(await commit()).toBe(false)
  expect(await commit()).toBe(true)
})

it('in Manual calculation a rule that gets no result holds nothing up', async () => {
  const { runtime, commit } = await edited(() => new Promise(() => {}))
  setManualCalculation(runtime, true)
  expect(await commit()).toBe(true)
})
