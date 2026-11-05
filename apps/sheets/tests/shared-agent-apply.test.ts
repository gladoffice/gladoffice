// SPDX-License-Identifier: Apache-2.0
// How an AI plan lands (docs/spec/sheets-agent.md, Edits and undo): alignment maps to the
// grid's own values and a plan that fails part-way leaves the workbook as it was.
import { afterEach, expect, it, vi } from 'vitest'
import { FRange } from '@univerjs/sheets/facade'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = () => {
  const result = workbookFixture()
  fixtures.push(result)
  return result
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
  vi.restoreAllMocks()
})
const run = (operations: Record<string, unknown>[]) => ({ summary: 'Edit', operations })
// Univer's HorizontalAlign: LEFT 1, CENTER 2, RIGHT 3
const RIGHT = 3

it('format_range aligns right and a null alignment clears it', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  const aligned = value(
    await f.execute(
      run([
        { op: 'format_range', sheetId: 'data', range: 'A1', format: { horizontalAlign: 'right' } },
      ]),
    ),
  )
  expect(aligned.isError).not.toBe(true)
  expect(sheet.getRange('A1').getCellStyleData()?.ht).toBe(RIGHT)
  const cleared = value(
    await f.execute(
      run([
        { op: 'format_range', sheetId: 'data', range: 'A1', format: { horizontalAlign: null } },
      ]),
    ),
  )
  expect(cleared.isError).not.toBe(true)
  expect(sheet.getRange('A1').getCellStyleData()?.ht ?? null).toBeNull()
})

it('a plan that fails part-way leaves the workbook unchanged and says so', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  vi.spyOn(FRange.prototype, 'setFontWeight').mockImplementation(() => {
    throw new Error('Simulated grid failure')
  })
  const result = value(
    await f.execute(
      run([
        { op: 'set_cell', sheetId: 'data', address: 'B1', value: 'written' },
        { op: 'format_range', sheetId: 'data', range: 'A1', format: { bold: true } },
      ]),
    ),
  )
  expect(result.isError).toBe(true)
  expect(result.output).toContain('Simulated grid failure')
  expect(result.output).toContain('the workbook is UNCHANGED')
  expect(result.mutated).toBe(false)
  expect(sheet.getRange('B1').getValue() ?? null).toBeNull()
  expect(f.state.editJournal.cells.get('data')?.get('0:1')?.value ?? null).toBeNull()
  await f.end()
  expect(await f.undo()).toBe('gone')
})

it('a run continued under the same id undoes all its edits in one step', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  await f.begin()
  value(await f.execute(run([{ op: 'set_cell', sheetId: 'data', address: 'B1', value: 'one' }])))
  await f.end()
  // Continue: the dock sends the next turn under the same run id
  await f.begin()
  value(await f.execute(run([{ op: 'set_cell', sheetId: 'data', address: 'B2', value: 'two' }])))
  await f.end()
  expect(await f.undo()).toBe('undone')
  expect(sheet.getRange('B1').getValue() ?? null).toBeNull()
  expect(sheet.getRange('B2').getValue() ?? null).toBeNull()
})
