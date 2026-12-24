// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, An open cell edit: Univer answers true before a validation
// rule that reads a cell or a formula has its result, and takes a refused value back later.
import { SheetInterceptorService, VALIDATE_CELL } from '@univerjs/sheets'
import { afterEach, expect, it } from 'vitest'
import { setManualCalculation } from '../src/renderer/calc-options'
import { commitActiveCellEditor } from '../src/renderer/univer-state'
import { disposeGrids, openedCsv } from './helpers/live-grid'

afterEach(disposeGrids)

/** A cell being edited, whose rule gives `answer`; validated as Univer's own controller does. */
async function edited(answer: Promise<boolean>) {
  const { runtime, sheet } = await openedCsv('5\r\n')
  const service = runtime.univer.__getInjector().get(SheetInterceptorService)
  service.writeCellInterceptor.intercept(VALIDATE_CELL, {
    handler: async (last, _cell, next) => {
      await last
      return next(Promise.resolve(await answer))!
    },
  })
  const editor = {
    isCellEditing: () => true,
    endEditingAsync: async () => {
      void service.onValidateCell(sheet.getWorkbook(), sheet.getSheet(), 0, 0)
      await new Promise((resolve) => setTimeout(resolve, 0))
      return true
    },
  }
  return { runtime, commit: () => commitActiveCellEditor(editor, runtime) }
}
const late = (allowed: boolean) =>
  new Promise<boolean>((resolve) => setTimeout(() => resolve(allowed), 50))

it('a value its rule refuses late is not entered', async () => {
  expect(await (await edited(late(false))).commit()).toBe(false)
  expect(await (await edited(late(true))).commit()).toBe(true)
})

it('in Manual calculation a rule that gets no result holds nothing up', async () => {
  const { runtime, commit } = await edited(new Promise(() => {}))
  setManualCalculation(runtime, true)
  expect(await commit()).toBe(true)
})
