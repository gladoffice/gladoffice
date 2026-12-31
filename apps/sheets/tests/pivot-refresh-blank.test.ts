// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { refreshPivotTables } from '../src/renderer/pivot-actions'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

it('a refresh leaves a group without rows empty', async () => {
  const b = await liveWorkbook(
    new Uint8Array(
      readFileSync(join(import.meta.dirname, '../../../fixtures/sheets/29-pivot-table.xlsx')),
    ),
  )
  b.sheet('Data').getRange('D2').setValue(10_300)
  await b.settle()
  refreshPivotTables(
    {
      univerRef: { current: b.runtime },
      lazyWorkbookRef: { current: b.state() },
      setPendingEdits() {},
    } as never,
    b.at('Pivot').subUnitId,
  )
  await b.settle()
  expect(b.cell('Pivot', 'C5')).toBe('12,800')
  expect(b.cell('Pivot', 'B6')).toBeNull()
  const saved = strFromU8(unzipSync(await b.save())['xl/worksheets/sheet2.xml']!)
  expect(saved).not.toMatch(/<c r="B6"[^>]*><v>/)
})
