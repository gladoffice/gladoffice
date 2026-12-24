// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/sheets-agent.md, Data validation: a file's rule whose limit is a cell or a formula
// refuses what Excel refuses, by the engine's own result.
import { DataValidationStatus } from '@univerjs/core'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import {
  SheetsDataValidationValidatorService,
  UniverSheetsDataValidationPlugin,
} from '@univerjs/sheets-data-validation'
import { afterEach, expect, it, vi } from 'vitest'
import { toUniverDvRule } from '../src/renderer/univer-sync'
import { disposeGrids, openedCsv } from './helpers/live-grid'

afterEach(disposeGrids)

/** Whether each value of column A is allowed by a file's rule over that column. */
async function allowed(text: string, ruleType: string, formulas: string[]) {
  const { runtime, sheet } = await openedCsv(text, { calculates: true })
  const { univer, univerAPI } = runtime
  univer.registerPlugin(UniverDataValidationPlugin)
  univer.registerPlugin(UniverSheetsDataValidationPlugin)
  // a plugin added to an open workbook starts a moment later
  const validator = await vi.waitFor(() =>
    univer.__getInjector().get(SheetsDataValidationValidatorService),
  )
  const endRow = text.trim().split('\n').length - 1
  const rule = toUniverDvRule(
    {
      ranges: [{ startRow: 0, endRow, startColumn: 0, endColumn: 0 }],
      ruleType,
      formulas,
      allowBlank: true,
      suppressDropdown: false,
      showInputMessage: false,
      showErrorMessage: true,
    },
    'file-dv',
  )!
  const subUnitId = sheet.getSheetId()
  univerAPI.syncExecuteCommand('data-validation.mutation.addRule', {
    unitId: 'book',
    subUnitId,
    rule,
  })
  const checked = Array.from({ length: endRow + 1 }, (_, row) =>
    validator.validatorCell('book', subUnitId, row, 0),
  )
  return (await Promise.all(checked)).map((status) => status === DataValidationStatus.VALID)
}

it('a limit in a cell refuses a value past it', async () => {
  expect(await allowed('5,,10\n99,,\n', 'whole', ['1', '$C$1'])).toEqual([true, false])
})

it('a limit cell that is blank allows any value, as Excel does with Ignore blank', async () => {
  expect(await allowed('5,,\n99,,\n', 'whole', ['1', '$C$1'])).toEqual([true, true])
})
