// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Rows and columns in a worksheet over 64 MiB
import { MAX_ENTRY_BYTES } from '@gladoffice/xlsx-wasm'
import { afterEach, expect, it } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import { madeWorkbook } from './helpers/edit-workbook'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

it('a paste that adds rows, merges cells or moves cut ones is refused on a large worksheet', async () => {
  const live = await liveWorkbook(madeWorkbook())
  Object.assign(live.state().file.sheets[0]!, { sourceXmlBytes: MAX_ENTRY_BYTES + 1 })
  const sheet = live.sheet('Data')
  const rows = sheet.getMaxRows()
  const paste = (html: string) => live.clipboard.legacyPaste!(`<table>${html}</table>`, '')
  const refusedOnce = () => {
    expect(live.messages.splice(0)).toEqual([t('appSheetTooLargeForLines')])
    expect(live.state().editJournal.structuralOps.size).toBe(0)
    expect(live.edits()).toEqual([])
  }
  live.messages.length = 0

  sheet.getRange(rows - 1, 0).activate()
  await paste('<tr><td>1</td></tr><tr><td>2</td></tr>')
  refusedOnce()
  expect(sheet.getMaxRows()).toBe(rows)

  sheet.getRange('F1').activate()
  await paste('<tr><td colspan="2">1</td></tr>')
  refusedOnce()
  expect(sheet.getMergedRanges()).toEqual([])

  // cut on the large sheet, pasted on a small one
  sheet.getRange('A1').activate()
  await live.clipboard.cut!()
  const cache = live.clipboard.copyContentCache!() as { getLastCopyId(): string }
  live.sheet('Other').activate()
  live.sheet('Other').getRange('F1').activate()
  await live.clipboard.pasteByCopyId!(cache.getLastCopyId())
  refusedOnce()
  expect(live.cell('Data', 'A1')).toBe(10)

  sheet.activate()
  sheet.getRange('F1').activate()
  await paste('<tr><td>1</td></tr><tr><td>2</td></tr>')
  expect(live.messages).toEqual([])
  expect(live.cell('Data', 'F2')).toBe(2)
}, 60_000)
