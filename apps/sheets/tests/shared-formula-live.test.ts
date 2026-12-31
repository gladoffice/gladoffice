// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The patch of @univerjs/engine-formula: a reference that left the sheet
// (docs/spec/editors/spreadsheet.md, Formula results the corpus checks).
import { afterEach, expect, it } from 'vitest'
import { formatBook, paste } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

it('a filled formula pasted where its reference leaves the sheet is #REF!', async () => {
  const live = await liveWorkbook(await formatBook({ I1: 1 }, ''))
  const sheet = live.sheet('Sheet1')
  sheet.getRange('D4').setValue({ f: '=K3+L4', si: 'filled' })
  sheet.getRange('D5').setValue({ si: 'filled' })
  await live.settle(300)
  await paste(live, 'Sheet1', 'D4', 'A1')
  await live.settle(300)
  expect(live.cell('Sheet1', 'A1')).toBe('=#REF!+I1 → #REF!')
  expect(live.cell('Sheet1', 'D5')).toBe('=K4+L5 → 0')
  // a name nobody defined that reads as a cell past the last column
  sheet.getRange('E4').setValue({ f: '=YTD2025+1', si: 'name' })
  sheet.getRange('E5').setValue({ si: 'name' })
  await live.settle(300)
  expect(live.cell('Sheet1', 'E4')).toBe('=YTD2025+1 → #NAME?')
  expect(live.cell('Sheet1', 'E5')).toMatch(/ → #NAME\?$/)
})
